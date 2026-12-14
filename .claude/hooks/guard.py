"""PreToolUse guard for Claude Code.

Reads the hook payload (JSON) from stdin and answers with a permission decision when a tool call is risky:

  deny  - never reasonable without a human: reading or writing `.env` files (`.env.example` is fine), writing,
          moving or deleting anything inside `.pgdata/` (the local PostgreSQL cluster), a command aimed at a database
          whose name is not `seguimiento_entregas*`, staging secrets, force-pushing to a protected branch, `rm -rf`
          outside the project.
  ask   - legitimate but irreversible or outward-facing: dropping one of this project's databases, destructive SQL,
          force-with-lease pushes, `git add --force`, publishing a package, changing a repository's visibility.

Anything else passes silently (exit 0, no output). If the guard itself fails, it also passes: a bug in the guard must
never block normal work. Tests: `python -m unittest discover -s .claude/hooks/tests`.
"""
import json
import os
import re
import shlex
import sys

PROTECTED_BRANCHES = ('main', 'master', 'production', 'release')
SECRET_FILE = re.compile(r'(^|[\\/])(\.env(\.(?!example$|sample$|template$)[\w.-]+)?|[\w.-]*\.(pem|key|p12|pfx|keystore|jks)|'
                         r'id_(rsa|ed25519)|credentials(\.json)?|secrets?\.(json|ya?ml))$', re.I)
PGDATA = re.compile(r'(^|[\\/])\.pgdata([\\/]|$)')
# Same rule as assertDatabaseName in api/src/config.ts (ADR 0004).
PROJECT_DATABASE = re.compile(r'^seguimiento_entregas(_[a-z0-9]+)?$')

# Commands that read a file given as an argument.
READERS = {'cat', 'less', 'more', 'head', 'tail', 'type', 'bat', 'Get-Content', 'gc', 'Select-String', 'grep', 'rg'}
# Commands that create, change, move or delete the files given as arguments.
WRITERS = {'rm', 'rmdir', 'mv', 'cp', 'touch', 'tee', 'truncate', 'sed', 'chmod', 'del', 'erase', 'rd', 'move', 'copy',
           'Remove-Item', 'ri', 'Move-Item', 'Copy-Item', 'Set-Content', 'Add-Content', 'Out-File', 'New-Item',
           'Clear-Content', 'Rename-Item'}
DB_TOOLS = {'psql', 'pg_dump', 'pg_restore', 'createdb', 'dropdb', 'pg_dumpall', 'vacuumdb', 'reindexdb', 'clusterdb'}
# Options of each PostgreSQL tool that take a value which is not the database name (flags without a value are skipped).
_CONN = {'-h', '--host', '-p', '--port', '-U', '--username'}
DB_VALUE_OPTIONS = {
    'psql': _CONN | {'-c', '--command', '-f', '--file', '-o', '--output', '-v', '--set', '--variable', '-F',
                     '--field-separator', '-R', '--record-separator', '-P', '--pset', '-T', '--table-attr', '-L',
                     '--log-file'},
    'pg_dump': _CONN | {'-f', '--file', '-F', '--format', '-n', '--schema', '-N', '--exclude-schema', '-t', '--table',
                        '-T', '--exclude-table', '-j', '--jobs', '-Z', '--compress', '-E', '--encoding', '--role'},
    'pg_restore': _CONN | {'-f', '--file', '-F', '--format', '-n', '--schema', '-t', '--table', '-j', '--jobs',
                           '-I', '--index', '-P', '--function', '-T', '--trigger', '-L', '--use-list', '--role'},
    'createdb': _CONN | {'-O', '--owner', '-T', '--template', '-E', '--encoding', '-l', '--locale', '-D',
                         '--tablespace', '--lc-collate', '--lc-ctype', '--maintenance-db'},
    'dropdb': _CONN | {'--maintenance-db'},
}
DATABASE_URL = re.compile(r'postgres(?:ql)?://[^\s\'"/]*/([^\s\'"?/#]*)', re.I)
CONNECT_META = re.compile(r'\\c(?:onnect)?\s+([A-Za-z_][\w-]*)')
ASK_COMMANDS = [
    (re.compile(r'\b(npm|pnpm|yarn)\s+publish\b'), 'package publish'),
    (re.compile(r'\bdrop\s+(database|schema|table)\b|\btruncate\s+(table\s+)?\w', re.I), 'destructive SQL'),
    (re.compile(r'\bgh\s+repo\s+(delete|edit\b.*--visibility)'), 'repository visibility or deletion'),
]


def decide(decision, reason):
    print(json.dumps({'hookSpecificOutput': {'hookEventName': 'PreToolUse',
                                             'permissionDecision': decision,
                                             'permissionDecisionReason': reason}}))
    sys.exit(0)


def split(command):
    try:
        return shlex.split(command, posix=True)
    except ValueError:
        return command.split()


def segments(command):
    """Split a shell line on &&, ||, ; and | so each sub-command is checked on its own."""
    return [s.strip() for s in re.split(r'&&|\|\||;|\|', command) if s.strip()]


def inside(path, root):
    path, root = os.path.normcase(os.path.abspath(path)), os.path.normcase(os.path.abspath(root))
    return path == root or path.startswith(root + os.sep)


def norm(path):
    return path.replace('\\', '/')


def is_secret(path):
    return bool(SECRET_FILE.search(norm(path)))


def redirect_targets(part):
    """Files a segment writes with > or >> (bash and PowerShell)."""
    return [m.group(1) for m in re.finditer(r'\d?>>?\s*([^\s|;&]+)', part) if m.group(1) not in ('&1', '&2', '$null', '/dev/null')]


def check_git_push(args):
    if 'push' not in args:
        return
    rest = args[args.index('push') + 1:]
    force = any(a in ('-f', '--force') or a.startswith('--force=') or (a.startswith('+') and len(a) > 1) for a in rest)
    lease = any(a.startswith('--force-with-lease') for a in rest)
    targets = [a.lstrip('+').split(':')[-1] for a in rest if not a.startswith('-')][1:]
    protected = any(t in PROTECTED_BRANCHES for t in targets) or not targets
    if force and protected:
        decide('deny', 'Force-push to a protected branch rewrites shared history. Open a pull request instead.')
    if lease or force:
        decide('ask', 'Force-push rewrites remote history. Confirm the branch and that nobody else uses it.')


def check_git_add(args):
    if 'add' not in args:
        return
    rest = args[args.index('add') + 1:]
    files = [a for a in rest if not a.startswith('-')]
    if any(is_secret(f) for f in files):
        decide('deny', 'That file looks like a secret (.env, key or credentials). Keep it out of Git.')
    if any(PGDATA.search(norm(f)) for f in files):
        decide('deny', '.pgdata/ is the local PostgreSQL cluster. It never goes into Git.')
    if '-f' in rest or '--force' in rest:
        decide('ask', '`git add --force` stages a file that .gitignore excludes on purpose. Confirm it is not a secret.')


def check_rm(args, cwd):
    if not args or args[0] != 'rm':
        return
    flags = ''.join(a[1:] for a in args[1:] if a.startswith('-') and not a.startswith('--'))
    if 'r' not in flags.lower() and '--recursive' not in args:
        return
    for target in (a for a in args[1:] if not a.startswith('-')):
        expanded = os.path.expanduser(target)
        if target in ('/', '~', '*', '.', '..') or not inside(os.path.join(cwd, expanded), cwd):
            decide('deny', f'Recursive delete of "{target}" reaches outside the project.')


def check_files(part, args):
    """Secrets and the cluster folder, whatever tool touches them."""
    name = args[0] if args else ''
    operands = args[1:]
    written = redirect_targets(part)
    if name in READERS and any(is_secret(a) for a in operands):
        decide('deny', 'Reading a .env file prints credentials into the session log. Use .env.example for the shape.')
    if (name in WRITERS and any(is_secret(a) for a in operands)) or any(is_secret(t) for t in written):
        decide('deny', '.env files are written by `npm run db:init` or by hand, never by an agent.')
    if (name in WRITERS and any(PGDATA.search(norm(a)) for a in operands)) or any(PGDATA.search(norm(t)) for t in written):
        decide('deny', '.pgdata/ is the local PostgreSQL cluster. Manage it only with npm run db:init, db:start and db:stop.')


def database_names(part, args):
    """Database names a segment points at: URLs, -d/--dbname, positional names of the PostgreSQL tools, \\c."""
    names = [m.group(1) for m in DATABASE_URL.finditer(part)]
    names += [m.group(1) for m in CONNECT_META.finditer(part)]
    tool = os.path.basename(args[0]).lower().removesuffix('.exe') if args else ''
    if tool in DB_TOOLS:
        value_options = DB_VALUE_OPTIONS.get(tool, _CONN)
        rest = args[1:]
        i = 0
        positional = []
        while i < len(rest):
            a = rest[i]
            if a in ('-d', '--dbname') and i + 1 < len(rest):
                if '://' not in rest[i + 1]:
                    names.append(rest[i + 1])
                i += 2
                continue
            if a.startswith('--dbname='):
                if '://' not in a:
                    names.append(a.split('=', 1)[1])
            elif a in value_options:
                i += 1
            elif not a.startswith('-') and '://' not in a and '=' not in a:
                positional.append(a)
            i += 1
        if positional:
            names.append(positional[0])
    return names


def check_databases(part, args):
    for name in database_names(part, args):
        if not PROJECT_DATABASE.match(name):
            decide('deny', f'Database "{name or "(none)"}" is not one of this project\'s (seguimiento_entregas*). '
                           'The server may host other projects: leave it alone.')
    if args and os.path.basename(args[0]).lower().removesuffix('.exe') == 'dropdb':
        decide('ask', 'Dropping a database is irreversible. Confirm it is a seguimiento_entregas* database you mean to lose.')


def check_bash(command, cwd):
    for part in segments(command):
        args = split(part)
        if not args:
            continue
        # `VAR=value cmd` and `$env:VAR = ...`: look at the command after the assignments.
        while args and re.match(r'^[A-Za-z_][\w]*=', args[0]):
            args = args[1:]
        if args and args[0] == 'git':
            check_git_push(args)
            check_git_add(args)
        check_rm(args, cwd)
        check_files(part, args)
        check_databases(part, args)
    for pattern, label in ASK_COMMANDS:
        if pattern.search(command):
            decide('ask', f'This looks like a {label}. It is irreversible or outward-facing: confirm before running.')


def main():
    payload = json.load(sys.stdin)
    tool = payload.get('tool_name', '')
    data = payload.get('tool_input', {}) or {}
    cwd = payload.get('cwd') or os.getcwd()
    if tool in ('Bash', 'PowerShell'):
        check_bash(data.get('command', ''), cwd)
    elif tool in ('Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'):
        path = norm(data.get('file_path', '') or data.get('notebook_path', ''))
        if is_secret(path):
            decide('deny', 'Secrets files stay out of the conversation. Use .env.example for the shape.')
        if tool != 'Read' and PGDATA.search(path):
            decide('deny', '.pgdata/ is the local PostgreSQL cluster. Never edit its files by hand.')


if __name__ == '__main__':
    try:
        main()
    except SystemExit:
        raise
    except Exception:  # fail open: a broken guard never blocks work
        sys.exit(0)
