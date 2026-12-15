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

/** 微信登录（小程序/公众号）：真实项目需先 wx.login 拿 code 换 openid */
export async function wechatLogin() {
  return new Promise((resolve, reject) => {
    // #ifdef MP-WEIXIN
    uni.login({
      provider: 'weixin',
      success: async (res) => {
        try {
          // 演示环境用 code 作为 openid 占位；生产必须由后端调用微信接口换取
          const data = await api.wechatLogin({
            openid: `wx_${res.code}`,
            channel: 'miniprogram',
            nickname: '微信用户',
          });
          applyLogin(data);
          resolve(data);
        } catch (err) {
          reject(err);
        }
      },
      fail: reject,
    });
    return;
    // #endif
    // #ifndef MP-WEIXIN
    reject(new Error('当前端不支持微信一键登录'));
    // #endif
  });
}

export { getChannel };
export default store;