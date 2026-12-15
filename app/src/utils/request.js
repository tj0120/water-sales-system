/**
 * 统一请求封装：负责 baseURL、令牌注入、错误统一提示。
 * H5 走 vite 代理；App/小程序需配置完整地址。
 */

// 非 H5 端通过 app/.env 的 VITE_API_BASE 指定正式 HTTPS 域名，未配时回退本地开发地址
const ENV_BASE_URL = (import.meta.env && import.meta.env.VITE_API_BASE) || '';
const BASE_URL = (() => {
  // #ifdef H5
  return ENV_BASE_URL || '';
  // #endif
  // #ifndef H5
  return ENV_BASE_URL || 'http://localhost:3100';
  // #endif
})();

const TOKEN_KEY = 'water_token';
const USER_KEY = 'water_user';

export function getToken() {
  try {
    return uni.getStorageSync(TOKEN_KEY) || '';
  } catch (e) {
    return '';
  }
}

export function setToken(token) {
  try {
    uni.setStorageSync(TOKEN_KEY, token || '');
  } catch (e) {
    /* 存储失败不影响主流程 */
  }
}

export function getCachedUser() {
  try {
    return uni.getStorageSync(USER_KEY) || null;
  } catch (e) {
    return null;
  }
}

export function setCachedUser(user) {
  try {
    uni.setStorageSync(USER_KEY, user || null);
  } catch (e) {
    /* ignore */
  }
}

export function clearAuth() {
  try {
    uni.removeStorageSync(TOKEN_KEY);
    uni.removeStorageSync(USER_KEY);
  } catch (e) {
    /* ignore */
  }
}

/** 绝对化图片地址，兼容后端返回的 /static/xxx 相对路径 */
export function resolveImage(url) {
  if (!url) return '/static/placeholder.svg';
  if (/^(https?:)?\/\//.test(url) || url.startsWith('data:')) return url;
  return `${BASE_URL}${url}`;
}

/** 当前端类型：app | miniprogram | h5 */
export function getChannel() {
  // #ifdef APP-PLUS
  return 'app';
  // #endif
  // #ifdef MP-WEIXIN
  return 'miniprogram';
  // #endif
  // #ifdef H5
  return 'h5';
  // #endif
  return 'h5';
}

let redirecting = false;

/** 未登录时统一跳转登录页，避免多请求并发重复跳转 */
function handleUnauthorized() {
  if (redirecting) return;
  redirecting = true;
  clearAuth();
  uni.showToast({ title: '请先登录', icon: 'none' });
  setTimeout(() => {
    uni.navigateTo({
      url: '/pages/user/login',
      complete: () => {
        redirecting = false;
      },
    });
  }, 300);
}

export function request(options) {
  const { url, method = 'GET', data, auth = false, silent = false } = options;
  return new Promise((resolve, reject) => {
    const header = { 'Content-Type': 'application/json' };
    if (auth) {
      const token = getToken();
      if (!token) {
        handleUnauthorized();
        reject(new Error('未登录'));
        return;
      }
      header.Authorization = `Bearer ${token}`;
    }

    uni.request({
      url: `${BASE_URL}${url}`,
      method,
      data,
      header,
      timeout: 15000,
      success: (res) => {
        const body = res.data;
        if (res.statusCode === 401 && auth) {
          handleUnauthorized();
          reject(new Error(body?.error?.message || '登录已过期'));
          return;
        }
        if (res.statusCode >= 200 && res.statusCode < 300 && body?.success) {
          resolve(body.data);
          return;
        }
        const message = body?.error?.message || `请求失败(${res.statusCode})`;
        if (!silent) uni.showToast({ title: message, icon: 'none' });
        const error = new Error(message);
        error.code = body?.error?.code || 'REQUEST_FAILED';
        error.status = res.statusCode;
        reject(error);
      },
      fail: (err) => {
        if (!silent) uni.showToast({ title: '网络异常，请检查后重试', icon: 'none' });
        reject(new Error(err?.errMsg || '网络异常'));
      },
    });
  });
}

export const api = {
  health: () => request({ url: '/api/health', silent: true }),

  // 商品
  getHome: () => request({ url: '/api/home' }),
  getCategories: () => request({ url: '/api/categories' }),
  getProducts: (params = {}) => request({ url: '/api/products', data: params }),
  getProduct: (id) => request({ url: `/api/products/${id}` }),

  // 认证
  login: (data) => request({ url: '/api/auth/login', method: 'POST', data }),
  register: (data) => request({ url: '/api/auth/register', method: 'POST', data }),
  sendCode: (data) => request({ url: '/api/auth/send-code', method: 'POST', data }),
  loginByCode: (data) => request({ url: '/api/auth/login-code', method: 'POST', data }),
  resetPassword: (data) => request({ url: '/api/auth/reset-password', method: 'POST', data }),
  wechatLogin: (data) => request({ url: '/api/auth/wechat', method: 'POST', data }),
  bindWechat: (data) => request({ url: '/api/auth/wechat/bind', method: 'POST', data, auth: true }),
  getMe: () => request({ url: '/api/auth/me', auth: true }),
  updateMe: (data) => request({ url: '/api/auth/me', method: 'PATCH', data, auth: true }),

  // 购物车
  getCart: () => request({ url: '/api/cart', auth: true }),
  addToCart: (data) => request({ url: '/api/cart', method: 'POST', data, auth: true }),
  updateCartItem: (id, quantity) =>
    request({ url: `/api/cart/${id}`, method: 'PUT', data: { quantity }, auth: true }),
  removeCartItem: (id) => request({ url: `/api/cart/${id}`, method: 'DELETE', auth: true }),
  clearCart: () => request({ url: '/api/cart', method: 'DELETE', auth: true }),

  // 地址
  getAddresses: () => request({ url: '/api/addresses', auth: true }),
  createAddress: (data) => request({ url: '/api/addresses', method: 'POST', data, auth: true }),
  updateAddress: (id, data) =>
    request({ url: `/api/addresses/${id}`, method: 'PUT', data, auth: true }),
  setDefaultAddress: (id) =>
    request({ url: `/api/addresses/${id}/default`, method: 'POST', auth: true }),
  deleteAddress: (id) => request({ url: `/api/addresses/${id}`, method: 'DELETE', auth: true }),

  // 订单
  getOrderPreview: () => request({ url: '/api/orders/preview', auth: true }),
  previewOrder: (data = {}) =>
    request({ url: '/api/orders/preview', method: 'POST', data, auth: true }),
  createOrder: (data) => request({ url: '/api/orders', method: 'POST', data, auth: true }),
  getOrders: (params = {}) => request({ url: '/api/orders', data: params, auth: true }),
  getOrder: (id) => request({ url: `/api/orders/${id}`, auth: true }),
  payOrder: (id) => request({ url: `/api/orders/${id}/pay`, method: 'POST', auth: true }),
  createPayment: (id, data = {}) =>
    request({ url: `/api/orders/${id}/payment`, method: 'POST', data, auth: true }),
  requestRefund: (id, reason) =>
    request({ url: `/api/orders/${id}/refund`, method: 'POST', data: { reason }, auth: true }),
  withdrawRefund: (id) =>
    request({ url: `/api/orders/${id}/refund/withdraw`, method: 'POST', auth: true }),
  cancelOrder: (id, reason) =>
    request({ url: `/api/orders/${id}/cancel`, method: 'POST', data: { reason }, auth: true }),
  completeOrder: (id) =>
    request({ url: `/api/orders/${id}/complete`, method: 'POST', auth: true }),

  // 订阅
  getPlans: () => request({ url: '/api/subscriptions/plans' }),
  getSubscriptions: () => request({ url: '/api/subscriptions', auth: true }),
  createSubscription: (data) =>
    request({ url: '/api/subscriptions', method: 'POST', data, auth: true }),
  pauseSubscription: (id) =>
    request({ url: `/api/subscriptions/${id}/pause`, method: 'POST', auth: true }),
  resumeSubscription: (id) =>
    request({ url: `/api/subscriptions/${id}/resume`, method: 'POST', auth: true }),
  cancelSubscription: (id) =>
    request({ url: `/api/subscriptions/${id}/cancel`, method: 'POST', auth: true }),
  deliverNow: (id) =>
    request({ url: `/api/subscriptions/${id}/deliver-now`, method: 'POST', auth: true }),
};

export default api;
export { BASE_URL };
