<template>
  <view class="w-page register">
    <view class="brand">
      <view class="brand__logo">💧</view>
      <view class="brand__title">注册新账号</view>
      <view class="brand__desc">注册后可下单、订阅定期配送</view>
    </view>

    <view class="w-card">
      <view class="field">
        <text class="field__label">手机号</text>
        <input v-model="phone" class="field__input" type="number" maxlength="11" placeholder="请输入手机号" />
      </view>
      <view class="field">
        <text class="field__label">验证码</text>
        <input v-model="code" class="field__input" type="number" maxlength="6" placeholder="6 位短信验证码" />
        <text class="send-code" :class="{ 'send-code--disabled': countdown > 0 || sending }" @tap="sendCode">
          {{ sending ? '发送中…' : countdown > 0 ? `${countdown}s` : '获取验证码' }}
        </text>
      </view>
      <view class="field">
        <text class="field__label">昵称</text>
        <input v-model="nickname" class="field__input" maxlength="24" placeholder="选填，默认自动生成" />
      </view>
      <view class="field">
        <text class="field__label">密码</text>
        <input v-model="password" class="field__input" password placeholder="6-32 位密码" />
      </view>
      <view class="field">
        <text class="field__label">确认密码</text>
        <input v-model="password2" class="field__input" password placeholder="请再次输入密码" />
      </view>

      <view class="w-btn submit" :class="{ 'w-btn--disabled': submitting }" @tap="doRegister">
        {{ submitting ? '注册中…' : '注册并登录' }}
      </view>

      <view class="links">
        <text class="link" @tap="goLogin">已有账号，去登录</text>
      </view>
    </view>

    <view class="agree">注册即表示同意《用户服务协议》与《隐私政策》；本系统为演示环境。</view>
  </view>
</template>

<script>
import api from '@/utils/request.js';
import { applyLogin } from '@/store/index.js';

export default {
  data() {
    return {
      phone: '',
      nickname: '',
      password: '',
      password2: '',
      submitting: false,
      code: '',
      countdown: 0,
      sending: false,
      _timer: null,
    };
  },
  methods: {
    validate() {
      if (!/^1[3-9]\d{9}$/.test(this.phone)) return '请输入有效的手机号';
      if (this.password.length < 6) return '密码至少 6 位';
      if (this.password !== this.password2) return '两次输入的密码不一致';
      return null;
    },
    async sendCode() {
      if (this.countdown > 0 || this.sending) return;
      if (!/^1[3-9]\d{9}$/.test(this.phone)) {
        uni.showToast({ title: '请输入有效的手机号', icon: 'none' });
        return;
      }
      this.sending = true;
      try {
        const result = await api.sendCode({ phone: this.phone, purpose: 'register' });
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
    async doRegister() {
      if (this.submitting) return;
      const error = this.validate();
      if (error) {
        uni.showToast({ title: error, icon: 'none' });
        return;
      }
      this.submitting = true;
      try {
        const data = await api.register({
          phone: this.phone,
          password: this.password,
          nickname: this.nickname.trim() || undefined,
          code: this.code.trim(),
          channel: uni.getStorageSync('channel') || 'h5',
        });
        applyLogin(data);
        uni.showToast({ title: '注册成功', icon: 'success' });
        setTimeout(() => {
          const pages = getCurrentPages();
          if (pages.length > 1) uni.navigateBack();
          else uni.switchTab({ url: '/pages/index/index' });
        }, 700);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.submitting = false;
      }
    },
    goLogin() {
      uni.navigateBack();
    },
  },
  beforeUnmount() {
    clearInterval(this._timer);
  },
};
</script>

<style scoped>
.register {
  padding-bottom: 60rpx;
}

.brand {
  padding: 60rpx 0 20rpx;
  text-align: center;
}

.brand__logo {
  font-size: 72rpx;
}

.brand__title {
  margin-top: 10rpx;
  font-size: 38rpx;
  font-weight: 800;
}

.brand__desc {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #8a94a6;
}

.field {
  display: flex;
  align-items: center;
  padding: 24rpx 0;
  border-bottom: 1rpx solid #f1f5f9;
}

.field__label {
  width: 160rpx;
  font-size: 28rpx;
  color: #334155;
  flex-shrink: 0;
}

.field__input {
  flex: 1;
  font-size: 28rpx;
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

.submit {
  margin-top: 40rpx;
}

.links {
  margin-top: 26rpx;
  text-align: center;
}

.link {
  font-size: 24rpx;
  color: #0284c7;
}

.agree {
  margin: 40rpx 56rpx 0;
  font-size: 20rpx;
  line-height: 1.8;
  color: #b0b8c4;
  text-align: center;
}
</style>
