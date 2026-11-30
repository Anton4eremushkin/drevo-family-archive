export class AppError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (entity = 'Запись') =>
  new AppError(404, 'NOT_FOUND', `${entity} не найдена`);

export const validationError = (message, details = {}) =>
  new AppError(400, 'VALIDATION_ERROR', message, details);

export const conflictError = (message, details = {}) =>
  new AppError(409, 'CONFLICT', message, details);

export const unauthorized = (message = 'Войдите в аккаунт, чтобы продолжить') =>
  new AppError(401, 'UNAUTHORIZED', message);
