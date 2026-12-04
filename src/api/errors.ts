export type ApiErrorCode =
  | 'INVALID_LOGIN'
  | 'VALIDATION_ERROR'
  | 'USER_NOT_FOUND'
  | 'NOT_FOUND'
  | 'NOT_VERIFIED'
  | 'ANALYSIS_RUNNING'
  | 'TOO_MANY_REQUESTS'
  | 'PAYLOAD_TOO_LARGE'
  | 'GITHUB_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly details: unknown;

  constructor(statusCode: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type ErrorBody = {
  error: { code: ApiErrorCode; message: string; details?: unknown };
};

export function errorBody(code: ApiErrorCode, message: string, details?: unknown): ErrorBody {
  return { error: { code, message, ...(details === undefined ? {} : { details }) } };
}
