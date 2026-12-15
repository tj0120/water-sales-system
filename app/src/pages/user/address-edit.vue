<template>
  <view class="w-page edit">
    <view class="w-card">
      <view class="field">
        <text class="field__label">收货人</text>
        <input v-model="form.receiver" class="field__input" placeholder="请填写收货人姓名" maxlength="20" />
      </view>
      <view class="field">
        <text class="field__label">手机号</text>
        <input
          v-model="form.phone"
          class="field__input"
          type="number"
          placeholder="请填写 11 位手机号"
          maxlength="11"
        />
      </view>
      <view class="field">
        <text class="field__label">省市区</text>
        <picker mode="region" :value="region" @change="onRegionChange">
          <view class="field__input field__picker">
            {{ regionText || '请选择省 / 市 / 区' }}
          </view>
        </picker>
      </view>
      <view class="field">
        <text class="field__label">详细地址</text>
        <input v-model="form.detail" class="field__input" placeholder="街道、门牌号、楼层房间号" maxlength="60" />
      </view>
      <view class="field field--switch">
        <text class="field__label">设为默认地址</text>
        <switch :checked="form.isDefault" color="#0ea5e9" @change="onDefaultChange" />
      </view>
    </view>

    <view class="bottom">
      <view class="w-btn" :class="{ 'w-btn--disabled': submitting }" @tap="save">
        {{ submitting ? '保存中…' : '保存地址' }}
      </view>
    </view>
  </view>
</template>

<script>
import api from '@/utils/request.js';

export default {
  data() {
    return {
      id: null,
      region: ['广东省', '深圳市', '南山区'],
      form: {
        receiver: '',
        phone: '',
        province: '',
        city: '',
        district: '',
        detail: '',
        isDefault: false,
      },
      submitting: false,
    };
  },
  computed: {
    regionText() {
      const { province, city, district } = this.form;
      if (!province) return '';
      return `${province} ${city} ${district}`;
    },
  },
  onLoad(options) {
    if (options.id) {
      this.id = Number(options.id);
      uni.setNavigationBarTitle({ title: '编辑地址' });
      this.load();
    } else {
      uni.setNavigationBarTitle({ title: '新增地址' });
    }
  },
  methods: {
    async load() {
      try {
        const list = await api.getAddresses();
        const addr = list.find((a) => a.id === this.id);
        if (addr) {
          this.form = {
            receiver: addr.receiver,
            phone: addr.phone,
            province: addr.province,
            city: addr.city,
            district: addr.district,
            detail: addr.detail,
            isDefault: addr.isDefault,
          };
          this.region = [addr.province, addr.city, addr.district];
        }
      } catch (e) {
        /* 已提示 */
      }
    },
    onRegionChange(e) {
      const [province, city, district] = e.detail.value;
      this.region = e.detail.value;
      this.form.province = province;
      this.form.city = city;
      this.form.district = district;
    },
    onDefaultChange(e) {
      this.form.isDefault = e.detail.value;
    },
    validate() {
      if (!this.form.receiver.trim()) return '请填写收货人';
      if (!/^1[3-9]\d{9}$/.test(this.form.phone)) return '请填写有效的手机号';
      if (!this.form.province) return '请选择省市区';
      if (this.form.detail.trim().length < 4) return '详细地址至少 4 个字';
      return null;
    },
    async save() {
      if (this.submitting) return;
      const error = this.validate();
      if (error) {
        uni.showToast({ title: error, icon: 'none' });
        return;
      }
      this.submitting = true;
      try {
        const payload = {
          receiver: this.form.receiver.trim(),
          phone: this.form.phone,
          province: this.form.province,
          city: this.form.city,
          district: this.form.district,
          detail: this.form.detail.trim(),
          isDefault: this.form.isDefault,
        };
        if (this.id) {
          await api.updateAddress(this.id, payload);
        } else {
          await api.createAddress(payload);
        }
        uni.showToast({ title: '已保存', icon: 'success' });
        setTimeout(() => uni.navigateBack(), 600);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.submitting = false;
      }
    },
  },
};
</script>

<style scoped>
.edit {
  padding-bottom: 180rpx;
}

.field {
  display: flex;
  align-items: center;
  padding: 24rpx 0;
  border-bottom: 1rpx solid #f1f5f9;
}

.field:last-child {
  border-bottom: none;
}

.field--switch {
  justify-content: space-between;
}

.field__label {
  width: 180rpx;
  font-size: 28rpx;
  color: #334155;
  flex-shrink: 0;
}

.field__input {
  flex: 1;
  font-size: 28rpx;
  color: #0f172a;
}

.field__picker {
  padding: 0;
}

.bottom {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 18rpx 32rpx calc(18rpx + env(safe-area-inset-bottom));
  background: #ffffff;
  box-shadow: 0 -6rpx 24rpx rgba(15, 23, 42, 0.06);
}
</style>