<template>
  <view class="w-page cart">
    <view v-if="!store.isLogin" class="w-empty">
      <view>登录后查看购物车</view>
      <view class="login-btn" @tap="goLogin">去登录</view>
    </view>

    <block v-else>
      <view v-if="items.length" class="content">
        <!-- 免配送费提示 -->
        <view class="tip" :class="{ 'tip--ok': totalAmount >= threshold }">
          <text v-if="totalAmount >= threshold">已满 {{ formatMoney(threshold) }}，本单免配送费</text>
          <text v-else>
            再买 {{ formatMoney(threshold - totalAmount) }} 免配送费
          </text>
        </view>

        <view class="w-card item" v-for="item in items" :key="item.id">
          <image class="item__img" :src="resolveImage(item.coverImage)" mode="aspectFill" @tap="goDetail(item.productId)" />
          <view class="item__body">
            <view class="item__name w-ellipsis-2">{{ item.name }}</view>
            <view class="item__spec">{{ item.spec }}</view>
            <view v-if="item.offShelf" class="item__warn">该商品已下架，无法结算</view>
            <view v-else-if="!item.available" class="item__warn">库存不足，仅剩 {{ item.stock }} 件</view>
            <view class="item__foot">
              <text class="w-price item__price">{{ formatMoney(item.price) }}</text>
              <view class="stepper">
                <text class="stepper__btn" @tap="changeQty(item, -1)">−</text>
                <text class="stepper__value">{{ item.quantity }}</text>
                <text class="stepper__btn" @tap="changeQty(item, 1)">+</text>
              </view>
            </view>
          </view>
          <text class="item__del" @tap="removeItem(item)">×</text>
        </view>

        <view class="clear-row">
          <text class="clear-btn" @tap="clearAll">清空购物车</text>
        </view>
      </view>

      <view v-else-if="!loading" class="w-empty">
        <view>购物车还是空的</view>
        <view class="empty-btn" @tap="goShopping">去逛逛</view>
      </view>

      <!-- 结算栏 -->
      <view v-if="items.length" class="bar">
        <view class="bar__left">
          <text class="bar__label">合计</text>
          <text class="bar__total">{{ formatMoney(totalAmount) }}</text>
          <text class="bar__count">共 {{ totalQuantity }} 件</text>
        </view>
        <view
          class="bar__btn"
          :class="{ 'bar__btn--disabled': totalAmount <= 0 || invalidCount > 0 }"
          @tap="checkout"
        >
          去结算
        </view>
      </view>
    </block>
  </view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney } from '@/utils/format.js';
import store, { refreshCartCount } from '@/store/index.js';

export default {
  data() {
    return {
      items: [],
      totalAmount: 0,
      totalQuantity: 0,
      threshold: 7900,
      loading: true,
    };
  },
  computed: {
    store() {
      return store;
    },
    invalidCount() {
      return this.items.filter((i) => i.offShelf || !i.available).length;
    },
  },
  onShow() {
    this.load();
  },
  methods: {
    resolveImage,
    formatMoney,
    async load() {
      if (!store.isLogin) {
        this.loading = false;
        return;
      }
      this.loading = true;
      try {
        const data = await api.getCart();
        this.items = data.items || [];
        this.totalAmount = data.totalAmount || 0;
        this.totalQuantity = data.totalQuantity || 0;
        store.cartCount = data.totalQuantity || 0;
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    goLogin() {
      uni.navigateTo({ url: '/pages/user/login' });
    },
    goShopping() {
      uni.switchTab({ url: '/pages/goods/list' });
    },
    goDetail(id) {
      uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
    },
    async changeQty(item, delta) {
      const next = item.quantity + delta;
      if (next < 1) {
        this.removeItem(item);
        return;
      }
      if (next > item.stock) {
        uni.showToast({ title: `库存仅剩 ${item.stock} 件`, icon: 'none' });
        return;
      }
      try {
        const data = await api.updateCartItem(item.id, next);
        this.items = data.items;
        this.totalAmount = data.totalAmount;
        this.totalQuantity = data.totalQuantity;
        store.cartCount = data.totalQuantity;
      } catch (e) {
        /* 已提示 */
      }
    },
    removeItem(item) {
      uni.showModal({
        title: '提示',
        content: `确定从购物车移除「${item.name}」？`,
        success: async (res) => {
          if (!res.confirm) return;
          try {
            const data = await api.removeCartItem(item.id);
            this.items = data.items;
            this.totalAmount = data.totalAmount;
            this.totalQuantity = data.totalQuantity;
            store.cartCount = data.totalQuantity;
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    clearAll() {
      uni.showModal({
        title: '清空购物车',
        content: '确定要清空所有商品吗？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            const data = await api.clearCart();
            this.items = data.items;
            this.totalAmount = 0;
            this.totalQuantity = 0;
            store.cartCount = 0;
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    checkout() {
      if (this.invalidCount > 0) {
        uni.showToast({ title: '请先处理下架或库存不足的商品', icon: 'none' });
        return;
      }
      if (this.totalAmount <= 0) {
        uni.showToast({ title: '请先选择商品', icon: 'none' });
        return;
      }
      refreshCartCount();
      uni.navigateTo({ url: '/pages/order/confirm?mode=cart' });
    },
  },
};
</script>

<style scoped>
.cart {
  padding-bottom: 160rpx;
}

.content {
  padding-top: 8rpx;
}

.tip {
  margin: 20rpx 24rpx 0;
  padding: 18rpx 24rpx;
  border-radius: 16rpx;
  font-size: 24rpx;
  color: #b45309;
  background: #fffbeb;
}

.tip--ok {
  color: #047857;
  background: #ecfdf5;
}

.item {
  position: relative;
  display: flex;
  padding: 22rpx;
}

.item__img {
  width: 180rpx;
  height: 180rpx;
  border-radius: 16rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.item__body {
  flex: 1;
  margin-left: 20rpx;
  display: flex;
  flex-direction: column;
}

.item__name {
  font-size: 28rpx;
  font-weight: 600;
  line-height: 1.4;
  padding-right: 40rpx;
}

.item__spec {
  margin-top: 6rpx;
  font-size: 22rpx;
  color: #94a3b8;
}

.item__warn {
  margin-top: 8rpx;
  font-size: 22rpx;
  color: #ef4444;
}

.item__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
}

.item__price {
  font-size: 32rpx;
}

.item__del {
  position: absolute;
  top: 14rpx;
  right: 22rpx;
  font-size: 40rpx;
  color: #cbd5e1;
  line-height: 1;
}

.stepper {
  display: flex;
  align-items: center;
}

.stepper__btn {
  width: 56rpx;
  height: 56rpx;
  line-height: 52rpx;
  text-align: center;
  border-radius: 10rpx;
  font-size: 32rpx;
  color: #0f172a;
  background: #f1f5f9;
}

.stepper__value {
  width: 80rpx;
  text-align: center;
  font-size: 28rpx;
  font-weight: 600;
}

.clear-row {
  padding: 10rpx 24rpx 30rpx;
  text-align: right;
}

.clear-btn {
  font-size: 24rpx;
  color: #94a3b8;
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

.bar__total {
  margin-left: 10rpx;
  font-size: 40rpx;
  font-weight: 800;
  color: #ef4444;
}

.bar__count {
  margin-left: 12rpx;
  font-size: 22rpx;
  color: #94a3b8;
}

.bar__btn {
  width: 240rpx;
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

.login-btn,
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