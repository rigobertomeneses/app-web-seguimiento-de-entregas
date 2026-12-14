import type { ApiError, ErrorCode } from '@faro/contracts';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

const statusOf: Record<ErrorCode, number> = {
  bad_request: 400, unauthenticated: 401, invalid_credentials: 401, forbidden: 403, not_found: 404,
  tracking_not_found: 404, invalid_transition: 409, driver_not_available: 409, driver_off_shift: 409,
  delivery_code_locked: 409, validation_failed: 422, invalid_delivery_code: 422, rate_limited: 429,
  internal_error: 500, service_unavailable: 503,
};

/** One error shape for every route: { message, code, errors?, details? } (docs/api.md § Error codes). */
export class AppError extends Error {
  constructor(public code: ErrorCode, public details?: Record<string, unknown>, public errors?: Record<string, string[]>) {
    super(code);
  }
  get status(): number { return statusOf[this.code]; }
}

const messages: Record<'es' | 'en', Record<ErrorCode, string>> = {
  es: {
    bad_request: 'La solicitud no es válida.', unauthenticated: 'Iniciá sesión de nuevo.',
    invalid_credentials: 'El correo o la contraseña no son correctos.', forbidden: 'No tenés permiso para esta acción.',
    not_found: 'No existe.', tracking_not_found: 'El enlace no es válido o ya venció.',
    invalid_transition: 'El pedido no está en un estado que permita esta acción.',
    driver_not_available: 'El repartidor no está disponible.', driver_off_shift: 'Primero iniciá el turno.',
    delivery_code_locked: 'Se agotaron los intentos del código.', validation_failed: 'Revisá los datos.',
    invalid_delivery_code: 'El código no es correcto.', rate_limited: 'Demasiados intentos. Probá en un minuto.',
    internal_error: 'Ocurrió un error inesperado.', service_unavailable: 'El servicio no está disponible. Reintentá.',
  },
  en: {
    bad_request: 'The request is not valid.', unauthenticated: 'Please sign in again.',
    invalid_credentials: 'The email or the password is wrong.', forbidden: 'You are not allowed to do this.',
    not_found: 'Not found.', tracking_not_found: 'The link is not valid or has expired.',
    invalid_transition: 'The order is not in a state that allows this action.',
    driver_not_available: 'The driver is not available.', driver_off_shift: 'Start your shift first.',
    delivery_code_locked: 'No delivery code attempts left.', validation_failed: 'Check the data.',
    invalid_delivery_code: 'The code is wrong.', rate_limited: 'Too many attempts. Try again in a minute.',
    internal_error: 'Something went wrong.', service_unavailable: 'The service is not available. Retry.',
  },
};

export function lang(req: Pick<FastifyRequest, 'headers'>): 'es' | 'en' {
  return /^en\b/i.test(String(req.headers['accept-language'] ?? '')) ? 'en' : 'es';
}

export function toBody(err: AppError, l: 'es' | 'en'): ApiError {
  return {
    message: messages[l][err.code],
    code: err.code,
    ...(err.errors ? { errors: err.errors } : {}),
    ...(err.details ? { details: err.details } : {}),
  };
}

/** Parses with a Zod schema; a failure becomes 422 validation_failed with field → messages. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const errors: Record<string, string[]> = {};
  for (const issue of r.error.issues) {
    const key = issue.path.join('.') || '_';
    (errors[key] ??= []).push(issue.message);
  }
  throw new AppError('validation_failed', undefined, errors);
}

export function errorHandler(error: FastifyError | AppError, req: FastifyRequest, reply: FastifyReply) {
  const l = lang(req);
  if (error instanceof AppError) return reply.status(error.status).send(toBody(error, l));
  if ((error as FastifyError).statusCode === 429) return reply.status(429).send(toBody(new AppError('rate_limited'), l));
  if ((error as FastifyError).code === 'FST_ERR_CTP_INVALID_JSON_BODY' || (error as FastifyError).statusCode === 400) {
    return reply.status(400).send(toBody(new AppError('bad_request'), l));
  }
  const pgCode = (error as { code?: string }).code;
  if (pgCode === 'ECONNREFUSED' || pgCode === '57P01') return reply.status(503).send(toBody(new AppError('service_unavailable'), l));
  req.log.error({ err: error }, 'unhandled error');
  return reply.status(500).send(toBody(new AppError('internal_error'), l));
}
