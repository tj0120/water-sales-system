<template>
  <view class="w-page orders">
    <!-- 状态标签 -->
    <scroll-view scroll-x class="tabs">
      <view
        v-for="t in tabs"
        :key="t.value"
        class="tab"
        :class="{ 'tab--active': status === t.value }"
        @tap="switchStatus(t.value)"
      >
        {{ t.label }}
      </view>
    </scroll-view>

    <view v-if="list.length" class="list">
      <view v-for="order in list" :key="order.id" class="w-card order" @tap="goDetail(order.id)">
        <view class="order__head">
          <view class="order__left">
            <text class="order__no">{{ order.orderNo }}</text>
            <text v-if="order.orderType === 'subscription'" class="order__type">订阅配送</text>
          </view>
          <text class="order__status" :style="{ color: statusColor(order.status) }">
            {{ order.statusText }}
          </text>
        </view>

        <view class="order__items">
          <view v-for="(item, idx) in order.items" :key="idx" class="order__item">
            <image class="order__img" :src="resolveImage(item.coverImage)" mode="aspectFill" />
            <view class="order__item-body">
              <view class="order__name w-ellipsis-2">{{ item.name }}</view>
              <view class="order__meta">
                <text class="order__spec">{{ item.spec }}</text>
                <text class="order__qty">×{{ item.quantity }}</text>
              </view>
            </view>
            <text class="order__price">{{ formatMoney(item.price) }}</text>
          </view>
        </view>

        <view class="order__foot">
          <text class="order__time">{{ timeAgo(order.createdAt) }}</text>
          <view class="order__amount">
            <text class="order__amount-label">实付</text>
            <text class="order__amount-value">{{ formatMoney(order.payAmount) }}</text>
          </view>
        </view>

        <view class="order__actions" @tap.stop>
          <button
            v-if="order.status === 'pending'"
            class="act act--ghost"
            @tap="cancel(order)"
          >
            取消订单
          </button>
          <button v-if="order.status === 'pending'" class="act act--primary" @tap="goPay(order)">
            去支付
          </button>
          <button v-if="order.status === 'shipped'" class="act act--primary" @tap="confirmReceive(order)">
            确认收货
          </button>
          <button v-if="order.status === 'completed'" class="act act--ghost" @tap="buyAgain(order)">
            再来一单
          </button>
        </view>
      </view>

      <view class="load-more" @tap="loadMore">
        {{ hasMore ? '加载更多' : '没有更多了' }}
      </view>
    </view>

    <view v-else-if="!loading" class="w-empty">
      <view>还没有订单</view>
      <view class="empty-btn" @tap="goShopping">去逛逛</view>
    </view>
  </view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney, timeAgo, STATUS_COLOR } from '@/utils/format.js';

export default {
  data() {
    return {
      status: 'all',
      tabs: [
        { value: 'all', label: '全部' },
        { value: 'pending', label: '待支付' },
        { value: 'paid', label: '待发货' },
        { value: 'shipped', label: '待收货' },
        { value: 'completed', label: '已完成' },
      ],
      list: [],
      page: 1,
      pageSize: 10,
      hasMore: false,
      loading: true,
    };
  },
  onLoad(options) {
    if (options.status) this.status = options.status;
    this.reload();
  },
  onShow() {
    if (!this.loading) this.reload();
  },
  onPullDownRefresh() {
    this.reload().finally(() => uni.stopPullDownRefresh());
  },
  methods: {
    resolveImage,
    formatMoney,
    timeAgo,
    statusColor(status) {
      return STATUS_COLOR[status] || '#64748b';
    },
    async fetch(append = false) {
      this.loading = true;
      try {
        const data = await api.getOrders({
          status: this.status,
          page: this.page,
          pageSize: this.pageSize,
        });
        this.list = append ? [...this.list, ...data.list] : data.list;
        this.hasMore = data.hasMore;
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    reload() {
      this.page = 1;
      return this.fetch(false);
    },
    loadMore() {
      if (!this.hasMore) return;
      this.page += 1;
      this.fetch(true);
    },
    switchStatus(value) {
      this.status = value;
      this.reload();
    },
    goDetail(id) {
      uni.navigateTo({ url: `/pages/order/detail?id=${id}` });
    },
    goPay(order) {
      uni.navigateTo({ url: `/pages/order/detail?id=${order.id}&pay=1` });
    },
    cancel(order) {
      uni.showModal({
        title: '取消订单',
        content: '确定取消这笔订单吗？库存将自动返还。',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.cancelOrder(order.id, '用户主动取消');
            uni.showToast({ title: '订单已取消', icon: 'success' });
            this.reload();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    confirmReceive(order) {
      uni.showModal({
        title: '确认收货',
        content: '确认已收到商品？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.completeOrder(order.id);
            uni.showToast({ title: '已确认收货', icon: 'success' });
            this.reload();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    buyAgain(order) {
      const id = order.items?.[0]?.productId;
      if (id) uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
    },
    goShopping() {
      uni.switchTab({ url: '/pages/goods/list' });
    },
  },
};
</script>

<style scoped>
.orders {
  padding-bottom: 40rpx;
}

.tabs {
  white-space: nowrap;
  padding: 16rpx 16rpx 12rpx;
  background: #ffffff;
}

.tab {
  display: inline-block;
  padding: 12rpx 28rpx;
  margin: 0 8rpx;
  border-radius: 30rpx;
  font-size: 26rpx;
  color: #475569;
  background: #f1f5f9;
}

.tab--active {
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
  font-weight: 600;
}

.list {
  padding-top: 8rpx;
}

.order__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 16rpx;
  border-bottom: 1rpx solid #f1f5f9;
}

.order__left {
  display: flex;
  align-items: center;
}

.order__no {
  font-size: 22rpx;
  color: #94a3b8;
}

.order__type {
  margin-left: 12rpx;
  padding: 2rpx 10rpx;
  border-radius: 6rpx;
  font-size: 18rpx;
  color: #7c3aed;
  background: #f3e8ff;
}

.order__status {
  font-size: 26rpx;
  font-weight: 700;
}

.order__items {
  padding: 12rpx 0;
}

.order__item {
  display: flex;
  align-items: center;
  padding: 10rpx 0;
}

.order__img {
  width: 120rpx;
  height: 120rpx;
  border-radius: 12rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.order__item-body {
  flex: 1;
  margin: 0 18rpx;
}

.order__name {
  font-size: 26rpx;
  font-weight: 600;
  line-height: 1.4;
}

.order__meta {
  display: flex;
  align-items: center;
  margin-top: 8rpx;
}

.order__spec {
  font-size: 20rpx;
  color: #94a3b8;
}

.order__qty {
  margin-left: 16rpx;
  font-size: 22rpx;
  color: #64748b;
}

.order__price {
  font-size: 26rpx;
  font-weight: 600;
  color: #334155;
}

.order__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 16rpx;
  border-top: 1rpx solid #f1f5f9;
}

.order__time {
  font-size: 22rpx;
  color: #94a3b8;
}

.order__amount {
  display: flex;
  align-items: baseline;
}

.order__amount-label {
  font-size: 22rpx;
  color: #64748b;
}

.order__amount-value {
  margin-left: 8rpx;
  font-size: 32rpx;
  font-weight: 800;
  color: #ef4444;
}

.order__actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 18rpx;
}

.act {
  margin-left: 16rpx;
  padding: 0 32rpx;
  height: 64rpx;
  line-height: 62rpx;
  border-radius: 32rpx;
  font-size: 24rpx;
  font-weight: 600;
  background: #ffffff;
}

.act::after {
  border: none;
}

.act--ghost {
  color: #64748b;
  border: 1rpx solid #e2e8f0;
}

.act--primary {
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}

.load-more {
  padding: 24rpx 0 40rpx;
  text-align: center;
  font-size: 24rpx;
  color: #94a3b8;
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