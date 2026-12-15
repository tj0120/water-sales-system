import { reactive } from 'vue';
import api, { getToken, getCachedUser, setCachedUser, setToken, clearAuth, getChannel } from '@/utils/request.js';

/** 轻量全局状态：登录用户、购物车角标 */
export const store = reactive({
  user: getCachedUser(),
  cartCount: 0,
  ready: false,
  get isLogin() {
    return Boolean(this.user && getToken());
  },
});

/** 刷新用户信息（有 token 时调用）；失败静默，不打断页面 */
export async function refreshUser() {
  if (!getToken()) {
    store.user = null;
    setCachedUser(null);
    return null;
  }
  try {
    const user = await api.getMe();
    store.user = user;
    setCachedUser(user);
    return user;
  } catch (e) {
    store.user = null;
    setCachedUser(null);
    return null;
  }
}

/** 登录成功后写入状态 */
export function applyLogin({ token, user }) {
  setToken(token);
  setCachedUser(user);
  store.user = user;
  refreshCartCount();
}

export function logout() {
  clearAuth();
  store.user = null;
  store.cartCount = 0;
}

/** 刷新购物车数量角标 */
export async function refreshCartCount() {
  if (!getToken()) {
    store.cartCount = 0;
    return 0;
  }
  try {
    const data = await api.getCart();
    store.cartCount = data.totalQuantity || 0;
    return store.cartCount;
  } catch (e) {
    return store.cartCount;
  }
}

/** 需要登录的操作前调用；未登录时跳登录页并返回 false */
export function ensureLogin() {
  if (store.isLogin) return true;
  uni.navigateTo({ url: '/pages/user/login' });
  return false;
}

function getWechatLoginPayload() {
  return new Promise((resolve, reject) => {
    // #ifdef MP-WEIXIN
    uni.login({
      provider: 'weixin',
      success: (res) => {
        if (!res.code) {
          reject(new Error('未能获取微信登录凭证'));
          return;
        }
        // mockKey 只在后端 WX_LOGIN_MODE=mock 时用于稳定生成演示身份，真实模式会被忽略
        let mockKey = '';
        try {
          mockKey = uni.getStorageSync('water_wx_mock_key') || '';
          if (!mockKey) {
            mockKey = `mp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            uni.setStorageSync('water_wx_mock_key', mockKey);
          }
        } catch (e) {
          mockKey = '';
        }
        resolve({ code: res.code, mockKey, channel: 'miniprogram' });
      },
      fail: () => reject(new Error('微信登录已取消或失败')),
    });
    return;
    // #endif
    // #ifndef MP-WEIXIN
    reject(new Error('当前端不支持微信登录'));
    // #endif
  });
}

/** 微信登录（小程序）：先 uni.login 拿一次性 code，后端再换 openid */
export async function wechatLogin() {
  const payload = await getWechatLoginPayload();
  const data = await api.wechatLogin({ ...payload, nickname: '微信用户' });
  applyLogin(data);
  return data;
}

/** 已登录账号绑定当前微信，供小程序内使用微信支付时获取 openid */
export async function bindWechat() {
  const payload = await getWechatLoginPayload();
  return api.bindWechat(payload);
}

export { getChannel };
export default store;
