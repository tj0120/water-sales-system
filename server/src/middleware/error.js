import { ApiError } from '../lib/http.js';

export function notFoundHandler(req, res, next) {
  next(new ApiError(404, `接口不存在: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let status = err instanceof ApiError ? err.status : 500;
  let code = err instanceof ApiError ? err.code : 'INTERNAL_ERROR';
  let message = err instanceof ApiError ? err.message : '服务器内部错误';
  if (err?.type === 'entity.parse.failed') {
    status = 400;
    code = 'BAD_REQUEST';
    message = '请求体不是合法 JSON';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = '请求内容过大';
  }
  if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
  }
  if (Number.isInteger(err?.retryAfterSeconds)) {
    res.setHeader('Retry-After', String(err.retryAfterSeconds));
  }
  res.status(status).json({
    success: false,
    error: {
      code,
      message: err instanceof ApiError ? message : status >= 500 ? '服务器内部错误' : message,
    },
  });
}
