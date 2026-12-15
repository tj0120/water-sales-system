const BASE = '';

const TOKEN_KEY = 'admin_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** 统一请求：自动带令牌，401 时回登录页 */
export async function request(url, { method = 'GET', data, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = getToken();
    if (!token) {
      window.location.hash = '#/login';
      throw new ApiError('未登录', 'UNAUTHORIZED', 401);
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });

  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (res.status === 401) {
    setToken('');
    window.location.hash = '#/login';
    throw new ApiError('登录已过期，请重新登录', 'UNAUTHORIZED', 401);
  }

  if (!res.ok || !body?.success) {
    throw new ApiError(body?.error?.message || `请求失败(${res.status})`, body?.error?.code || 'ERROR', res.status);
  }
  return body.data;
}

export const adminApi = {
  login: (data) => request('/api/auth/login', { method: 'POST', data, auth: false }),
  me: () => request('/api/auth/me'),
  dashboard: () => request('/api/admin/dashboard'),

  products: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request(`/api/admin/products${qs ? `?${qs}` : ''}`);
  },
  createProduct: (data) => request('/api/admin/products', { method: 'POST', data }),
  updateProduct: (id, data) => request(`/api/admin/products/${id}`, { method: 'PUT', data }),
  adjustStock: (id, change) => request(`/api/admin/products/${id}/stock`, { method: 'POST', data: { change } }),
  deleteProduct: (id) => request(`/api/admin/products/${id}`, { method: 'DELETE' }),
  categories: () => request('/api/admin/categories'),

  orders: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request(`/api/admin/orders${qs ? `?${qs}` : ''}`);
  },
  shipOrder: (id) => request(`/api/admin/orders/${id}/ship`, { method: 'POST' }),
  approveRefund: (id) => request(`/api/admin/orders/${id}/refund/approve`, { method: 'POST' }),
  retryRefund: (id) => request(`/api/admin/orders/${id}/refund/retry`, { method: 'POST' }),
  rejectRefund: (id, reason) =>
    request(`/api/admin/orders/${id}/refund/reject`, { method: 'POST', data: { reason } }),
  expireOrders: () => request('/api/admin/orders/expire-now', { method: 'POST', data: {} }),

  subscriptions: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request(`/api/admin/subscriptions${qs ? `?${qs}` : ''}`);
  },
  users: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request(`/api/admin/users${qs ? `?${qs}` : ''}`);
  },
  setUserStatus: (id, status) => request(`/api/admin/users/${id}/status`, { method: 'POST', data: { status } }),
  setUserRole: (id, role) => request(`/api/admin/users/${id}/role`, { method: 'POST', data: { role } }),

  uploadImage: (dataUrl) => request('/api/admin/uploads/image', { method: 'POST', data: { dataUrl } }),
  auditLogs: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request(`/api/admin/audit-logs${qs ? `?${qs}` : ''}`);
  },

  runSubscriptions: () => request('/api/jobs/run-subscriptions', { method: 'POST' }),
};

/** 分转元 */
export function yuan(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}
