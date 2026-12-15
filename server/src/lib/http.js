/** 统一错误类型：抛出后由错误中间件转成标准 JSON 响应 */
export class ApiError extends Error {
  constructor(status, message, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (msg, code) => new ApiError(400, msg, code || 'BAD_REQUEST');
export const unauthorized = (msg = '请先登录') => new ApiError(401, msg, 'UNAUTHORIZED');
export const forbidden = (msg = '无权访问') => new ApiError(403, msg, 'FORBIDDEN');
export const notFound = (msg = '资源不存在') => new ApiError(404, msg, 'NOT_FOUND');
export const conflict = (msg, code) => new ApiError(409, msg, code || 'CONFLICT');

/** 成功响应包装，保持前端解析结构统一 */
export function ok(res, data, extra = {}) {
  return res.json({ success: true, data, ...extra });
}

/** 异步路由包装，把 reject 转给错误中间件，避免每个 handle 都写 try/catch */
export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

/** 分页参数解析，带上下限保护 */
export function parsePaging(query, defaultSize = 20, maxSize = 100) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, Number.parseInt(query.pageSize, 10) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** 金额：分 -> 元字符串，仅用于展示 */
export function toYuan(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}

/** 校验并归一化手机号 */
export function normalizePhone(input) {
  const phone = String(input || '').replace(/\s|-/g, '');
  if (!/^1[3-9]\d{9}$/.test(phone)) return null;
  return phone;
}

/** 生成订单号：W + 年月日时分秒 + 4位随机 */
export function generateOrderNo(prefix = 'W') {
  const d = new Date();
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const stamp =
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const rand = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  return `${prefix}${stamp}${rand}`;
}

/** 安全解析 JSON 字段，坏数据返回兜底值而不是抛错 */
export function parseJson(text, fallback) {
  if (text === null || text === undefined || text === '') return fallback;
  if (typeof text !== 'string') return text;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}