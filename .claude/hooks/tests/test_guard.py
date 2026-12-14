import json
import os
import subprocess
import sys
import unittest

GUARD = os.path.join(os.path.dirname(__file__), '..', 'guard.py')


def run(tool, **tool_input):
    payload = json.dumps({'tool_name': tool, 'tool_input': tool_input, 'cwd': os.getcwd()})
    out = subprocess.run([sys.executable, GUARD], input=payload, capture_output=True, text=True, check=True).stdout
    return json.loads(out)['hookSpecificOutput']['permissionDecision'] if out.strip() else 'allow'


class EnvFiles(unittest.TestCase):
    def test_reading_env_is_denied(self):
        self.assertEqual(run('Read', file_path='api/.env'), 'deny')

    def test_reading_a_worker_env_is_denied(self):
        self.assertEqual(run('Read', file_path='api\\.env.w1'), 'deny')

    def test_writing_env_is_denied(self):
        self.assertEqual(run('Write', file_path='api/.env', content='JWT_SECRET=x'), 'deny')

    def test_env_example_is_allowed(self):
        self.assertEqual(run('Edit', file_path='api/.env.example', old_string='a', new_string='b'), 'allow')

    def test_cat_env_is_denied(self):
        self.assertEqual(run('Bash', command='cat api/.env'), 'deny')

    def test_redirect_into_env_is_denied(self):
        self.assertEqual(run('Bash', command='echo JWT_SECRET=x >> api/.env'), 'deny')

    def test_powershell_set_content_env_is_denied(self):
        self.assertEqual(run('PowerShell', command='Set-Content -Path api/.env -Value x'), 'deny')

    def test_staging_env_is_denied(self):
        self.assertEqual(run('Bash', command='git add api/.env'), 'deny')


class Cluster(unittest.TestCase):
    def test_writing_inside_pgdata_is_denied(self):
        self.assertEqual(run('Write', file_path='.pgdata/postgresql.conf', content='port = 5432'), 'deny')

    def test_deleting_pgdata_is_denied(self):
        self.assertEqual(run('Bash', command='rm -rf .pgdata'), 'deny')

    def test_powershell_remove_pgdata_is_denied(self):
        self.assertEqual(run('PowerShell', command='Remove-Item -Recurse -Force .pgdata'), 'deny')

    def test_db_scripts_are_allowed(self):
        self.assertEqual(run('Bash', command='npm run db:start && npm run db:status'), 'allow')


class Databases(unittest.TestCase):
    def test_project_database_is_allowed(self):
        self.assertEqual(run('Bash', command='psql -h localhost -p 5440 -U seguimiento_entregas -d seguimiento_entregas -c "select 1"'), 'allow')

    def test_worker_database_is_allowed(self):
        self.assertEqual(run('Bash', command='psql -h localhost -p 5440 -U seguimiento_entregas seguimiento_entregas_w2 -c "select 1"'), 'allow')

    def test_project_url_is_allowed(self):
        self.assertEqual(run('Bash', command='DATABASE_URL=postgres://u@localhost:5440/seguimiento_entregas_test npm run test -w api'), 'allow')

    def test_foreign_database_is_denied(self):
        self.assertEqual(run('Bash', command='psql -h localhost -p 5432 -U postgres -d other_app -c "select 1"'), 'deny')

    def test_foreign_positional_database_is_denied(self):
        self.assertEqual(run('Bash', command='pg_dump -h localhost -n public other_app'), 'deny')

    def test_foreign_url_is_denied(self):
        self.assertEqual(run('Bash', command='DATABASE_URL=postgres://u@localhost:5432/billing npm run migrate'), 'deny')

    def test_maintenance_database_is_denied(self):
        self.assertEqual(run('Bash', command='psql -U postgres postgres'), 'deny')

    def test_connect_meta_command_to_foreign_database_is_denied(self):
        self.assertEqual(run('Bash', command='psql -d seguimiento_entregas -c "\\c other_app"'), 'deny')

    def test_dropping_a_project_database_asks(self):
        self.assertEqual(run('Bash', command='dropdb -h localhost -p 5440 seguimiento_entregas_w3'), 'ask')

    def test_drop_table_asks(self):
        self.assertEqual(run('Bash', command='psql -d seguimiento_entregas -c "DROP TABLE orders"'), 'ask')


class Git(unittest.TestCase):
    def test_force_push_to_main_is_denied(self):
        self.assertEqual(run('Bash', command='git push --force origin main'), 'deny')

    def test_plain_push_passes_to_the_permission_settings(self):
        self.assertEqual(run('Bash', command='git push origin desarrollo'), 'allow')


if __name__ == '__main__':
    unittest.main()
