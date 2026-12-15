<template>
  <view class="w-page detail" v-if="order">
    <!-- 状态条 -->
    <view class="status-bar" :style="{ background: statusBg }">
      <view class="status-bar__text">{{ order.statusText }}</view>
      <view class="status-bar__desc">{{ statusDesc }}</view>
    </view>

    <!-- 配送信息 -->
    <view class="w-card">
      <view class="card-title">配送信息</view>
      <view class="row">
        <text class="row__label">收货人</text>
        <text class="row__value">{{ order.receiver }} {{ order.receiverPhone }}</text>
      </view>
      <view class="row">
        <text class="row__label">地址</text>
        <text class="row__value row__value--wrap">{{ order.addressText }}</text>
      </view>
      <view v-if="order.remark" class="row">
        <text class="row__label">备注</text>
        <text class="row__value row__value--wrap">{{ order.remark }}</text>
      </view>
    </view>

    <!-- 商品 -->
    <view class="w-card">
      <view class="card-title">商品信息</view>
      <view v-for="(item, idx) in order.items" :key="idx" class="line">
        <image class="line__img" :src="resolveImage(item.coverImage)" mode="aspectFill" @tap="goProduct(item.productId)" />
        <view class="line__body">
          <view class="line__name w-ellipsis-2">{{ item.name }}</view>
          <view class="line__spec">{{ item.spec }}</view>
        </view>
        <view class="line__right">
          <text class="line__price">{{ formatMoney(item.price) }}</text>
          <text class="line__qty">×{{ item.quantity }}</text>
        </view>
      </view>

      <view class="money">
        <view class="money__row">
          <text>商品金额</text>
          <text>{{ formatMoney(order.totalAmount) }}</text>
        </view>
        <view class="money__row">
          <text>配送费</text>
          <text>{{ order.shippingFee === 0 ? '免配送费' : formatMoney(order.shippingFee) }}</text>
        </view>
        <view class="money__row money__row--total">
          <text>实付金额</text>
          <text class="money__total">{{ formatMoney(order.payAmount) }}</text>
        </view>
      </view>
    </view>

    <!-- 订单信息 -->
    <view class="w-card">
      <view class="card-title">订单信息</view>
      <view class="row">
        <text class="row__label">订单编号</text>
        <text class="row__value">{{ order.orderNo }}</text>
      </view>
      <view class="row">
        <text class="row__label">下单时间</text>
        <text class="row__value">{{ formatDateTime(order.createdAt) }}</text>
      </view>
      <view v-if="order.paidAt" class="row">
        <text class="row__label">支付时间</text>
        <text class="row__value">{{ formatDateTime(order.paidAt) }}</text>
      </view>
      <view v-if="order.shippedAt" class="row">
        <text class="row__label">发货时间</text>
        <text class="row__value">{{ formatDateTime(order.shippedAt) }}</text>
      </view>
      <view v-if="order.orderType === 'subscription'" class="row">
        <text class="row__label">订单类型</text>
        <text class="row__value">订阅自动配送</text>
      </view>
      <view class="row">
        <text class="row__label">下单渠道</text>
        <text class="row__value">{{ channelText }}</text>
      </view>
    </view>

    <view class="notice">
      本系统为演示环境，支付为模拟流程，不会产生真实扣款。
    </view>

    <!-- 操作栏 -->
    <view class="bar">
      <button v-if="order.status === 'pending'" class="btn btn--ghost" @tap="cancel">取消订单</button>
      <button v-if="order.status === 'pending'" class="btn btn--primary" @tap="pay">
        {{ paying ? '支付中…' : `立即支付 ${formatMoney(order.payAmount)}` }}
      </button>
      <button v-if="order.status === 'shipped'" class="btn btn--primary" @tap="complete">确认收货</button>
      <button v-if="order.status === 'completed' || order.status === 'cancelled'" class="btn btn--ghost" @tap="goShopping">
        继续逛逛
      </button>
    </view>
  </view>

  <view v-else-if="!loading" class="w-empty">订单不存在</view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney, formatDateTime, STATUS_COLOR } from '@/utils/format.js';

const STATUS_BG = {
  pending: 'linear-gradient(135deg, #f59e0b, #d97706)',
  paid: 'linear-gradient(135deg, #0ea5e9, #0284c7)',
  shipped: 'linear-gradient(135deg, #8b5cf6, #6d28d9)',
  completed: 'linear-gradient(135deg, #10b981, #047857)',
  cancelled: 'linear-gradient(135deg, #94a3b8, #64748b)',
};

const STATUS_DESC = {
  pending: '请尽快完成支付，超时订单将自动关闭',
  paid: '商家正在备货，请耐心等待发货',
  shipped: '商品已发出，请注意查收',
  completed: '订单已完成，感谢您的购买',
  cancelled: '订单已取消，库存已返还',
};

const CHANNEL_TEXT = { app: '手机 App', miniprogram: '微信小程序', h5: '公众号/手机网页', web: '网页端' };

export default {
  data() {
    return {
      id: null,
      order: null,
      loading: true,
      paying: false,
      autoPay: false,
    };
  },
  computed: {
    statusBg() {
      return STATUS_BG[this.order?.status] || STATUS_BG.cancelled;
    },
    statusDesc() {
      return STATUS_DESC[this.order?.status] || '';
    },
    channelText() {
      return CHANNEL_TEXT[this.order?.channel] || this.order?.channel || '-';
    },
  },
  onLoad(options) {
    this.id = Number(options.id);
    this.autoPay = options.pay === '1';
    this.load().then(() => {
      if (this.autoPay) this.pay();
    });
  },
  methods: {
    resolveImage,
    formatMoney,
    formatDateTime,
    async load() {
      try {
        this.order = await api.getOrder(this.id);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    async pay() {
      if (this.paying || this.order?.status !== 'pending') return;
      this.paying = true;
      uni.showLoading({ title: '支付处理中' });
      try {
        await api.payOrder(this.id);
        uni.hideLoading();
        uni.showToast({ title: '支付成功', icon: 'success' });
        await this.load();
        setTimeout(() => {
          uni.redirectTo({ url: '/pages/order/list?status=paid' });
        }, 900);
      } catch (e) {
        uni.hideLoading();
      } finally {
        this.paying = false;
      }
    },
    cancel() {
      uni.showModal({
        title: '取消订单',
        content: '取消后库存将自动返还，确定取消吗？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.cancelOrder(this.id, '用户主动取消');
            uni.showToast({ title: '已取消', icon: 'success' });
            this.load();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    complete() {
      uni.showModal({
        title: '确认收货',
        content: '确认已收到商品？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.completeOrder(this.id);
            uni.showToast({ title: '已完成', icon: 'success' });
            this.load();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    goProduct(id) {
      uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
    },
    goShopping() {
      uni.switchTab({ url: '/pages/goods/list' });
    },
  },
};
</script>

<style scoped>
.detail {
  padding-bottom: 170rpx;
}

.status-bar {
  padding: 44rpx 32rpx 52rpx;
}

.status-bar__text {
  font-size: 42rpx;
  font-weight: 800;
  color: #ffffff;
}

.status-bar__desc {
  margin-top: 10rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.86);
}

.card-title {
  font-size: 28rpx;
  font-weight: 700;
  color: #334155;
  margin-bottom: 16rpx;
}

.row {
  display: flex;
  padding: 10rpx 0;
  font-size: 26rpx;
}

.row__label {
  width: 150rpx;
  color: #8a94a6;
  flex-shrink: 0;
}

.row__value {
  flex: 1;
  color: #0f172a;
}

.row__value--wrap {
  line-height: 1.6;
}

.line {
  display: flex;
  align-items: center;
  padding: 14rpx 0;
}

.line__img {
  width: 128rpx;
  height: 128rpx;
  border-radius: 14rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.line__body {
  flex: 1;
  margin-left: 18rpx;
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

.line__right {
  text-align: right;
}

.line__price {
  display: block;
  font-size: 26rpx;
  font-weight: 600;
  color: #334155;
}

.line__qty {
  font-size: 22rpx;
  color: #94a3b8;
}

.money {
  margin-top: 16rpx;
  padding-top: 18rpx;
  border-top: 1rpx solid #f1f5f9;
}

.money__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10rpx 0;
  font-size: 26rpx;
  color: #475569;
}

.money__row--total {
  margin-top: 6rpx;
  font-weight: 700;
  color: #0f172a;
}

.money__total {
  font-size: 34rpx;
  color: #ef4444;
}

.notice {
  margin: 6rpx 32rpx 0;
  font-size: 22rpx;
  color: #b0b8c4;
}

.bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: flex-end;
  padding: 18rpx 24rpx calc(18rpx + env(safe-area-inset-bottom));
  background: #ffffff;
  box-shadow: 0 -6rpx 24rpx rgba(15, 23, 42, 0.07);
}

.btn {
  padding: 0 44rpx;
  height: 80rpx;
  line-height: 78rpx;
  border-radius: 40rpx;
  font-size: 28rpx;
  font-weight: 600;
  background: #ffffff;
}

.btn::after {
  border: none;
}

.btn--ghost {
  color: #64748b;
  border: 1rpx solid #e2e8f0;
}

.btn--primary {
  margin-left: 20rpx;
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}
</style>