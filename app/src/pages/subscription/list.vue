<template>
  <view class="w-page sub-list">
    <view v-if="list.length" class="list">
      <view v-for="sub in list" :key="sub.id" class="w-card sub">
        <view class="sub__head">
          <view class="sub__cycle">{{ sub.cycleLabel }}配送</view>
          <text class="sub__status" :class="`sub__status--${sub.status}`">{{ statusText(sub.status) }}</text>
        </view>

        <view class="sub__body">
          <image class="sub__img" :src="resolveImage(sub.coverImage)" mode="aspectFill" @tap="goProduct(sub.productId)" />
          <view class="sub__info">
            <view class="sub__name w-ellipsis-2">{{ sub.productName }}</view>
            <view class="sub__spec">{{ sub.spec }}</view>
            <view class="sub__price">
              <text class="w-price">{{ formatMoney(sub.price) }}</text>
              <text class="sub__qty">× {{ sub.quantity }} / 次</text>
            </view>
          </view>
        </view>

        <view class="sub__meta">
          <view class="meta-row">
            <text class="meta-label">下次配送</text>
            <text class="meta-value">{{ sub.status === 'active' ? formatDate(sub.nextRunDate) : '—' }}</text>
          </view>
          <view class="meta-row">
            <text class="meta-label">累计配送</text>
            <text class="meta-value">{{ sub.deliveredCount }} 次</text>
          </view>
          <view class="meta-row meta-row--wrap">
            <text class="meta-label">配送至</text>
            <text class="meta-value meta-value--wrap">{{ sub.addressText }}</text>
          </view>
        </view>

        <view class="sub__actions">
          <block v-if="sub.status === 'active'">
            <button class="act act--ghost" @tap="pause(sub)">暂停</button>
            <button class="act act--ghost" @tap="deliverNow(sub)">立即送一期</button>
            <button class="act act--danger" @tap="cancel(sub)">取消订阅</button>
          </block>
          <block v-else-if="sub.status === 'paused'">
            <button class="act act--primary" @tap="resume(sub)">恢复订阅</button>
            <button class="act act--danger" @tap="cancel(sub)">取消订阅</button>
          </block>
          <block v-else>
            <button class="act act--ghost" @tap="goPlans">重新订阅</button>
          </block>
        </view>
      </view>
    </view>

    <view v-else-if="!loading" class="w-empty">
      <view>还没有订阅计划</view>
      <view class="empty-tip">订阅后每周/每月自动送水，冰箱不断水</view>
      <view class="empty-btn" @tap="goPlans">去开通订阅</view>
    </view>
  </view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney, formatDate } from '@/utils/format.js';

const SUB_STATUS = { active: '进行中', paused: '已暂停', cancelled: '已取消' };

export default {
  data() {
    return {
      list: [],
      loading: true,
    };
  },
  onShow() {
    this.load();
  },
  methods: {
    resolveImage,
    formatMoney,
    formatDate,
    statusText(status) {
      return SUB_STATUS[status] || status;
    },
    async load() {
      try {
        this.list = await api.getSubscriptions();
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    goProduct(id) {
      uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
    },
    goPlans() {
      uni.switchTab({ url: '/pages/subscription/plans' });
    },
    async pause(sub) {
      try {
        await api.pauseSubscription(sub.id);
        uni.showToast({ title: '已暂停', icon: 'success' });
        this.load();
      } catch (e) {
        /* 已提示 */
      }
    },
    async resume(sub) {
      try {
        await api.resumeSubscription(sub.id);
        uni.showToast({ title: '已恢复', icon: 'success' });
        this.load();
      } catch (e) {
        /* 已提示 */
      }
    },
    cancel(sub) {
      uni.showModal({
        title: '取消订阅',
        content: '取消后不再自动配送，确定取消吗？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.cancelSubscription(sub.id);
            uni.showToast({ title: '已取消', icon: 'success' });
            this.load();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    deliverNow(sub) {
      uni.showModal({
        title: '立即配送',
        content: '将立即生成本期订单并前往支付，确定继续？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            const order = await api.deliverNow(sub.id);
            uni.showToast({ title: '订单已生成', icon: 'success' });
            setTimeout(() => {
              uni.navigateTo({ url: `/pages/order/detail?id=${order.orderId}&pay=1` });
            }, 700);
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
  },
};
</script>

<style scoped>
.sub-list {
  padding-bottom: 40rpx;
}

.list {
  padding-top: 8rpx;
}

.sub__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 16rpx;
  border-bottom: 1rpx solid #f1f5f9;
}

.sub__cycle {
  font-size: 28rpx;
  font-weight: 700;
  color: #0f172a;
}

.sub__status {
  padding: 4rpx 16rpx;
  border-radius: 8rpx;
  font-size: 22rpx;
}

.sub__status--active {
  color: #047857;
  background: #ecfdf5;
}

.sub__status--paused {
  color: #b45309;
  background: #fffbeb;
}

.sub__status--cancelled {
  color: #64748b;
  background: #f1f5f9;
}

.sub__body {
  display: flex;
  padding: 18rpx 0;
}

.sub__img {
  width: 150rpx;
  height: 150rpx;
  border-radius: 14rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.sub__info {
  flex: 1;
  margin-left: 18rpx;
}

.sub__name {
  font-size: 28rpx;
  font-weight: 600;
  line-height: 1.4;
}

.sub__spec {
  margin-top: 6rpx;
  font-size: 22rpx;
  color: #94a3b8;
}

.sub__price {
  margin-top: 12rpx;
}

.sub__qty {
  margin-left: 12rpx;
  font-size: 22rpx;
  color: #64748b;
}

.sub__meta {
  padding: 16rpx;
  border-radius: 14rpx;
  background: #f8fafc;
}

.meta-row {
  display: flex;
  padding: 6rpx 0;
  font-size: 24rpx;
}

.meta-row--wrap {
  align-items: flex-start;
}

.meta-label {
  width: 140rpx;
  color: #8a94a6;
  flex-shrink: 0;
}

.meta-value {
  flex: 1;
  color: #334155;
}

.meta-value--wrap {
  line-height: 1.6;
}

.sub__actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 18rpx;
}

.act {
  margin-left: 14rpx;
  padding: 0 28rpx;
  height: 62rpx;
  line-height: 60rpx;
  border-radius: 31rpx;
  font-size: 24rpx;
  font-weight: 600;
  background: #ffffff;
}

.act::after {
  border: none;
}

.act--ghost {
  color: #475569;
  border: 1rpx solid #e2e8f0;
}

.act--primary {
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}

.act--danger {
  color: #ef4444;
  border: 1rpx solid #fecaca;
}

.empty-tip {
  margin-top: 12rpx;
  font-size: 24rpx;
  color: #b0b8c4;
}

.empty-btn {
  display: inline-block;
  margin-top: 30rpx;
  padding: 18rpx 56rpx;
  border-radius: 40rpx;
  font-size: 26rpx;
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}
</style>