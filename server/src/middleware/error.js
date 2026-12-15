import { ApiError } from '../lib/http.js';

export function notFoundHandler(req, res, next) {
  next(new ApiError(404, `接口不存在: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const status = err instanceof ApiError ? err.status : 500;
  const code = err instanceof ApiError ? err.code : 'INTERNAL_ERROR';
  if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
  }
  res.status(status).json({
    success: false,
    error: {
      code,
      message: status >= 500 ? '服务器内部错误' : err.message,
    },
  });
}