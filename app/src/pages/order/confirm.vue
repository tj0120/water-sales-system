<template>
  <view class="w-page confirm">
    <!-- 地址 -->
    <view class="w-card addr" @tap="chooseAddress">
      <block v-if="address">
        <view class="addr__head">
          <text class="addr__receiver">{{ address.receiver }}</text>
          <text class="addr__phone">{{ address.phone }}</text>
          <text class="addr__tag">默认</text>
        </view>
        <view class="addr__text">{{ address.fullAddress }}</view>
      </block>
      <view v-else class="addr__empty">
        <text>+ 请选择收货地址</text>
      </view>
      <text class="addr__arrow">›</text>
    </view>

    <!-- 商品清单 -->
    <view class="w-card">
      <view class="block-title">商品清单</view>
      <view v-for="(item, idx) in items" :key="idx" class="line">
        <image class="line__img" :src="resolveImage(item.coverImage)" mode="aspectFill" />
        <view class="line__body">
          <view class="line__name w-ellipsis-2">{{ item.name }}</view>
          <view class="line__spec">{{ item.spec }}</view>
          <view class="line__foot">
            <text class="w-price">{{ formatMoney(item.price) }}</text>
            <text class="line__qty">×{{ item.quantity }}</text>
          </view>
        </view>
      </view>
    </view>

    <!-- 金额 -->
    <view class="w-card">
      <view class="money-row">
        <text>商品金额</text>
        <text>{{ formatMoney(totalAmount) }}</text>
      </view>
      <view class="money-row">
        <text>配送费</text>
        <text>{{ shippingFee === 0 ? '免配送费' : formatMoney(shippingFee) }}</text>
      </view>
      <view class="money-row money-row--total">
        <text>应付金额</text>
        <text class="money-total">{{ formatMoney(payAmount) }}</text>
      </view>
    </view>

    <!-- 备注 -->
    <view class="w-card">
      <view class="block-title">订单备注</view>
      <textarea
        v-model="remark"
        class="remark"
        placeholder="如需放门口、指定送达时间，可在此说明"
        maxlength="100"
      />
    </view>

    <view class="notice">
      功能水为普通食品，不能替代药物治疗；配送时效以下单页提示为准。
    </view>

    <!-- 提交栏 -->
    <view class="bar">
      <view class="bar__left">
        <text class="bar__label">应付</text>
        <text class="bar__amount">{{ formatMoney(payAmount) }}</text>
      </view>
      <view class="bar__btn" :class="{ 'bar__btn--disabled': submitting }" @tap="submit">
        {{ submitting ? '提交中…' : '提交订单' }}
      </view>
    </view>
  </view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney } from '@/utils/format.js';
import { refreshCartCount } from '@/store/index.js';

export default {
  data() {
    return {
      mode: 'cart',
      items: [],
      totalAmount: 0,
      shippingFee: 0,
      payAmount: 0,
      address: null,
      remark: '',
      submitting: false,
      loading: true,
    };
  },
  onLoad(options) {
    this.mode = options.mode === 'direct' ? 'direct' : 'cart';
  },
  onShow() {
    // 从地址页返回时刷新选中地址
    this.load();
  },
  methods: {
    resolveImage,
    formatMoney,
    async load() {
      this.loading = true;
      try {
        if (this.mode === 'direct') {
          const cached = uni.getStorageSync('buy_now_item');
          if (!cached) {
            uni.showToast({ title: '商品信息已失效', icon: 'none' });
            setTimeout(() => uni.navigateBack(), 800);
            return;
          }
          const product = await api.getProduct(cached.productId);
          this.items = [
            {
              productId: product.id,
              name: product.name,
              spec: product.spec,
              coverImage: product.coverImage,
              price: product.price,
              quantity: cached.quantity,
            },
          ];
          this.totalAmount = product.price * cached.quantity;
          this.shippingFee = this.totalAmount >= 7900 ? 0 : 800;
          this.payAmount = this.totalAmount + this.shippingFee;
          const addresses = await api.getAddresses();
          this.address = addresses.find((a) => a.isDefault) || addresses[0] || null;
          this.pickedAddressId = this.address?.id || null;
        } else {
          const preview = await api.getOrderPreview();
          this.items = preview.items;
          this.totalAmount = preview.totalAmount;
          this.shippingFee = preview.shippingFee;
          this.payAmount = preview.payAmount;
          // 优先使用用户刚选的地址
          const pickedId = uni.getStorageSync('picked_address_id');
          const addresses = await api.getAddresses();
          this.address =
            addresses.find((a) => a.id === pickedId) ||
            (preview.defaultAddress
              ? addresses.find((a) => a.id === preview.defaultAddress.id)
              : null) ||
            addresses.find((a) => a.isDefault) ||
            addresses[0] ||
            null;
          this.pickedAddressId = this.address?.id || null;
        }
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    chooseAddress() {
      uni.navigateTo({ url: '/pages/user/address?picker=1' });
    },
    async submit() {
      if (this.submitting) return;
      if (!this.address) {
        uni.showToast({ title: '请先选择收货地址', icon: 'none' });
        return;
      }
      this.submitting = true;
      try {
        const payload = {
          addressId: this.address.id,
          remark: this.remark,
          channel: uni.getStorageSync('channel') || undefined,
        };
        if (this.mode === 'direct') {
          payload.items = this.items.map((i) => ({ productId: i.productId, quantity: i.quantity }));
        } else {
          payload.fromCart = true;
        }
        const order = await api.createOrder(payload);
        uni.removeStorageSync('buy_now_item');
        uni.removeStorageSync('picked_address_id');
        await refreshCartCount();
        // 进入支付页（此处用订单详情承载支付动作）
        uni.redirectTo({ url: `/pages/order/detail?id=${order.orderId}&pay=1` });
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
.confirm {
  padding-bottom: 160rpx;
}

.addr {
  position: relative;
  padding-right: 60rpx;
}

.addr__head {
  display: flex;
  align-items: center;
}

.addr__receiver {
  font-size: 32rpx;
  font-weight: 700;
}

.addr__phone {
  margin-left: 20rpx;
  font-size: 28rpx;
  color: #475569;
}

.addr__tag {
  margin-left: 14rpx;
  padding: 2rpx 12rpx;
  border-radius: 6rpx;
  font-size: 20rpx;
  color: #0284c7;
  background: #e0f2fe;
}

.addr__text {
  margin-top: 12rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #475569;
}

.addr__empty {
  padding: 24rpx 0;
  font-size: 28rpx;
  color: #0ea5e9;
}

.addr__arrow {
  position: absolute;
  right: 28rpx;
  top: 50%;
  transform: translateY(-50%);
  font-size: 40rpx;
  color: #cbd5e1;
}

.block-title {
  font-size: 28rpx;
  font-weight: 700;
  color: #334155;
  margin-bottom: 18rpx;
}

.line {
  display: flex;
  padding: 16rpx 0;
}

.line + .line {
  border-top: 1rpx solid #f1f5f9;
}

.line__img {
  width: 140rpx;
  height: 140rpx;
  border-radius: 14rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.line__body {
  flex: 1;
  margin-left: 18rpx;
  display: flex;
  flex-direction: column;
}

.line__name {
  font-size: 26rpx;
  font-weight: 600;
  line-height: 1.4;
}

.line__spec {
  margin-top: 6rpx;
  font-size: 22rpx;
  color: #94a3b8;
}

.line__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
}

.line__qty {
  font-size: 24rpx;
  color: #64748b;
}

.money-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 0;
  font-size: 26rpx;
  color: #475569;
}

.money-row--total {
  margin-top: 8rpx;
  padding-top: 20rpx;
  border-top: 1rpx solid #f1f5f9;
  font-weight: 700;
  color: #0f172a;
}

.money-total {
  font-size: 36rpx;
  color: #ef4444;
}

.remark {
  width: 100%;
  height: 130rpx;
  padding: 16rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  font-size: 26rpx;
  box-sizing: border-box;
}

.notice {
  margin: 10rpx 32rpx 0;
  font-size: 22rpx;
  line-height: 1.7;
  color: #b0b8c4;
}

.bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20rpx 24rpx calc(20rpx + env(safe-area-inset-bottom));
  background: #ffffff;
  box-shadow: 0 -6rpx 24rpx rgba(15, 23, 42, 0.07);
}

.bar__left {
  display: flex;
  align-items: baseline;
}

.bar__label {
  font-size: 24rpx;
  color: #64748b;
}

.bar__amount {
  margin-left: 10rpx;
  font-size: 40rpx;
  font-weight: 800;
  color: #ef4444;
}

.bar__btn {
  width: 260rpx;
  height: 80rpx;
  line-height: 80rpx;
  text-align: center;
  border-radius: 40rpx;
  font-size: 28rpx;
  font-weight: 600;
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}

.bar__btn--disabled {
  background: #cbd5e1;
}
</style>