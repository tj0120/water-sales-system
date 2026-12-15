<template>
  <view class="w-page reset">
    <view class="brand">
      <view class="brand__logo">🔑</view>
      <view class="brand__title">找回密码</view>
      <view class="brand__desc">通过手机短信验证码重设登录密码</view>
    </view>

    <view class="w-card">
      <view class="field">
        <text class="field__label">手机号</text>
        <input v-model="phone" class="field__input" type="number" maxlength="11" placeholder="请输入注册手机号" />
      </view>
      <view class="field">
        <text class="field__label">验证码</text>
        <input v-model="code" class="field__input" type="number" maxlength="6" placeholder="6 位验证码" />
        <text class="send-code" :class="{ 'send-code--disabled': countdown > 0 || sending }" @tap="sendCode">
          {{ sending ? '发送中…' : countdown > 0 ? `${countdown}s` : '获取验证码' }}
        </text>
      </view>
      <view class="field">
        <text class="field__label">新密码</text>
        <input v-model="password" class="field__input" password placeholder="6-32 位新密码" />
      </view>
      <view class="field">
        <text class="field__label">确认密码</text>
        <input v-model="password2" class="field__input" password placeholder="请再次输入新密码" />
      </view>

      <view class="w-btn submit" :class="{ 'w-btn--disabled': submitting }" @tap="submit">
        {{ submitting ? '提交中…' : '重置密码' }}
      </view>
      <view class="links">
        <text class="link" @tap="goLogin">返回登录</text>
      </view>
    </view>

    <view class="agree">重置成功后，其他设备上的登录状态会自动失效。</view>
  </view>
</template>

<script>
import api from '@/utils/request.js';

export default {
  data() {
    return {
      phone: '',
      code: '',
      password: '',
      password2: '',
      countdown: 0,
      sending: false,
      submitting: false,
      _timer: null,
    };
  },
  methods: {
    async sendCode() {
      if (this.countdown > 0 || this.sending) return;
      if (!/^1[3-9]\d{9}$/.test(this.phone)) {
        uni.showToast({ title: '请输入有效的手机号', icon: 'none' });
        return;
      }
      this.sending = true;
      try {
        const result = await api.sendCode({ phone: this.phone, purpose: 'reset_password' });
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
    async submit() {
      if (this.submitting) return;
      if (!/^1[3-9]\d{9}$/.test(this.phone)) {
        uni.showToast({ title: '请输入有效的手机号', icon: 'none' });
        return;
      }
      if (!/^\d{6}$/.test(this.code)) {
        uni.showToast({ title: '请输入 6 位验证码', icon: 'none' });
        return;
      }
      if (this.password.length < 6 || this.password.length > 32) {
        uni.showToast({ title: '新密码长度需为 6-32 位', icon: 'none' });
        return;
      }
      if (this.password !== this.password2) {
        uni.showToast({ title: '两次输入的密码不一致', icon: 'none' });
        return;
      }
      this.submitting = true;
      try {
        await api.resetPassword({ phone: this.phone, code: this.code, newPassword: this.password });
        uni.showToast({ title: '密码已重置，请登录', icon: 'success' });
        setTimeout(() => this.goLogin(), 800);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.submitting = false;
      }
    },
    goLogin() {
      const pages = getCurrentPages();
      if (pages.length > 1) uni.navigateBack();
      else uni.redirectTo({ url: '/pages/user/login' });
    },
  },
  beforeUnmount() {
    clearInterval(this._timer);
  },
};
</script>

<style scoped>
.reset {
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
  width: 150rpx;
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
