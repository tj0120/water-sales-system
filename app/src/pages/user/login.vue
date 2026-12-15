<template>
  <view class="w-page login">
    <!-- 编辑昵称模式 -->
    <view v-if="editMode" class="w-card">
      <view class="block-title">修改昵称</view>
      <input v-model="nickname" class="input" placeholder="请输入新的昵称" maxlength="24" />
      <view class="w-btn submit" @tap="saveNickname">保存</view>
    </view>

    <block v-else>
      <view class="brand">
        <view class="brand__logo">💧</view>
        <view class="brand__name">清泉功能水</view>
        <view class="brand__slogan">登录后下单、订阅与查看订单</view>
      </view>

      <view class="w-card form">
        <view class="field">
          <text class="field__label">手机号</text>
          <input
            v-model="phone"
            class="field__input"
            type="number"
            maxlength="11"
            placeholder="请输入 11 位手机号"
          />
        </view>
        <view v-if="loginMode === 'password'" class="field">
          <text class="field__label">密码</text>
          <input
            v-model="password"
            class="field__input"
            :password="!showPassword"
            placeholder="请输入密码"
          />
          <text class="field__eye" @tap="showPassword = !showPassword">
            {{ showPassword ? '隐藏' : '显示' }}
          </text>
        </view>
        <view v-else class="field">
          <text class="field__label">验证码</text>
          <input v-model="code" class="field__input" type="number" maxlength="6" placeholder="6 位短信验证码" />
          <text class="send-code" :class="{ 'send-code--disabled': countdown > 0 || sending }" @tap="sendLoginCode">
            {{ sending ? '发送中…' : countdown > 0 ? `${countdown}s` : '获取验证码' }}
          </text>
        </view>

        <view class="w-btn submit" :class="{ 'w-btn--disabled': submitting }" @tap="doLogin">
          {{ submitting ? '登录中…' : '登录' }}
        </view>

        <view class="links">
          <text class="link" @tap="goRegister">注册新账号</text>
          <text class="link" @tap="goReset">忘记密码</text>
          <text class="link" @tap="toggleMode">{{ loginMode === 'password' ? '验证码登录' : '密码登录' }}</text>
          <text class="link link--muted" @tap="fillDemo">填入演示账号</text>
        </view>
      </view>

      <!-- 微信登录 -->
      <view class="wx-login">
        <!-- #ifdef MP-WEIXIN -->
        <view class="wx-btn" @tap="doWechatLogin">
          <text class="wx-btn__icon">💬</text>
          <text>微信一键登录</text>
        </view>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view class="wx-tip">在微信小程序端可使用微信一键登录</view>
        <!-- #endif -->
      </view>

      <view class="agree">
        登录即表示同意《用户服务协议》与《隐私政策》；本系统为演示环境。
      </view>
    </block>
  </view>
</template>

<script>
import api from '@/utils/request.js';
import store, { applyLogin, refreshCartCount, wechatLogin } from '@/store/index.js';

export default {
  data() {
    return {
      phone: '',
      password: '',
      showPassword: false,
      submitting: false,
      editMode: false,
      nickname: '',
      loginMode: 'password',
      code: '',
      countdown: 0,
      sending: false,
      _timer: null,
    };
  },
  onLoad(options) {
    if (options.edit === '1') {
      this.editMode = true;
      this.nickname = store.user?.nickname || '';
      uni.setNavigationBarTitle({ title: '修改昵称' });
    }
    // 记录端来源
    // #ifdef MP-WEIXIN
    uni.setStorageSync('channel', 'miniprogram');
    // #endif
    // #ifdef APP-PLUS
    uni.setStorageSync('channel', 'app');
    // #endif
    // #ifdef H5
    uni.setStorageSync('channel', 'h5');
    // #endif
  },
  methods: {
    validate() {
      if (!/^1[3-9]\d{9}$/.test(this.phone)) return '请输入有效的手机号';
      if (this.loginMode === 'password' && !this.password) return '请输入密码';
      if (this.loginMode === 'code' && !/^\d{6}$/.test(this.code)) return '请输入 6 位验证码';
      return null;
    },
    fillDemo() {
      this.loginMode = 'password';
      this.phone = '13900000000';
      this.password = '123456';
    },
    toggleMode() {
      this.loginMode = this.loginMode === 'password' ? 'code' : 'password';
      this.code = '';
    },
    async sendLoginCode() {
      if (this.countdown > 0 || this.sending) return;
      if (!/^1[3-9]\d{9}$/.test(this.phone)) {
        uni.showToast({ title: '请输入有效的手机号', icon: 'none' });
        return;
      }
      this.sending = true;
      try {
        const result = await api.sendCode({ phone: this.phone, purpose: 'login' });
        this.countdown = result.resendAfterSeconds || 60;
        if (result.debugCode) this.code = result.debugCode;
        uni.showToast({
          title: result.debugCode ? '开发模式验证码已自动填入' : '验证码已发送',
          icon: 'none',
        });
        clearInterval(this._timer);
        this._timer = setInterval(() => {
          this.countdown -= 1;
          if (this.countdown <= 0) clearInterval(this._timer);
        }, 1000);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.sending = false;
      }
    },
    async doLogin() {
      if (this.submitting) return;
      const error = this.validate();
      if (error) {
        uni.showToast({ title: error, icon: 'none' });
        return;
      }
      this.submitting = true;
      try {
        const data =
          this.loginMode === 'password'
            ? await api.login({ phone: this.phone, password: this.password })
            : await api.loginByCode({ phone: this.phone, code: this.code });
        applyLogin(data);
        uni.showToast({ title: '登录成功', icon: 'success' });
        setTimeout(() => {
          const pages = getCurrentPages();
          if (pages.length > 1) {
            uni.navigateBack();
          } else {
            uni.switchTab({ url: '/pages/user/user' });
          }
        }, 600);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.submitting = false;
      }
    },
    async doWechatLogin() {
      try {
        await wechatLogin();
        uni.showToast({ title: '登录成功', icon: 'success' });
        setTimeout(() => {
          const pages = getCurrentPages();
          if (pages.length > 1) uni.navigateBack();
          else uni.switchTab({ url: '/pages/user/user' });
        }, 600);
      } catch (e) {
        uni.showToast({ title: e.message || '微信登录失败', icon: 'none' });
      }
    },
    goRegister() {
      uni.navigateTo({ url: '/pages/user/register' });
    },
    goReset() {
      uni.navigateTo({ url: '/pages/user/reset-password' });
    },
    async saveNickname() {
      const name = this.nickname.trim();
      if (!name) {
        uni.showToast({ title: '昵称不能为空', icon: 'none' });
        return;
      }
      try {
        const user = await api.updateMe({ nickname: name });
        store.user = user;
        uni.setStorageSync('water_user', user);
        uni.showToast({ title: '已保存', icon: 'success' });
        setTimeout(() => uni.navigateBack(), 600);
      } catch (e) {
        /* 已提示 */
      }
    },
  },
  beforeUnmount() {
    clearInterval(this._timer);
  },
};
</script>

<style scoped>
.login {
  padding-bottom: 60rpx;
}

.brand {
  padding: 70rpx 0 30rpx;
  text-align: center;
}

.brand__logo {
  font-size: 80rpx;
}

.brand__name {
  margin-top: 12rpx;
  font-size: 40rpx;
  font-weight: 800;
  color: #0f172a;
}

.brand__slogan {
  margin-top: 10rpx;
  font-size: 24rpx;
  color: #8a94a6;
}

.form {
  margin-top: 28rpx;
}

.field {
  display: flex;
  align-items: center;
  padding: 24rpx 0;
  border-bottom: 1rpx solid #f1f5f9;
}

.field__label {
  width: 130rpx;
  font-size: 28rpx;
  color: #334155;
  flex-shrink: 0;
}

.field__input {
  flex: 1;
  font-size: 28rpx;
}

.field__eye {
  font-size: 24rpx;
  color: #0ea5e9;
  padding-left: 16rpx;
}

.submit {
  margin-top: 40rpx;
}

.links {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12rpx 0;
  margin-top: 26rpx;
}

.link {
  font-size: 24rpx;
  color: #0284c7;
}

.link--muted {
  color: #94a3b8;
}

.send-code {
  padding-left: 16rpx;
  font-size: 24rpx;
  color: #0284c7;
  white-space: nowrap;
  flex-shrink: 0;
}

.send-code--disabled {
  color: #94a3b8;
}

.wx-login {
  margin-top: 40rpx;
  text-align: center;
}

.wx-btn {
  display: inline-flex;
  align-items: center;
  padding: 20rpx 48rpx;
  border-radius: 44rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #07c160;
}

.wx-btn__icon {
  margin-right: 12rpx;
}

.wx-tip {
  font-size: 22rpx;
  color: #b0b8c4;
}

.agree {
  margin: 50rpx 56rpx 0;
  font-size: 20rpx;
  line-height: 1.8;
  color: #b0b8c4;
  text-align: center;
}

.block-title {
  font-size: 30rpx;
  font-weight: 700;
  margin-bottom: 24rpx;
}

.input {
  height: 88rpx;
  padding: 0 24rpx;
  border-radius: 16rpx;
  background: #f8fafc;
  font-size: 28rpx;
}
</style>
