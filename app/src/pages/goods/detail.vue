<template>
  <view class="w-page detail" v-if="product">
    <!-- 主图 -->
    <swiper class="gallery" circular indicator-dots indicator-active-color="#0284c7">
      <swiper-item v-for="(img, idx) in gallery" :key="idx">
        <image class="gallery__img" :src="resolveImage(img)" mode="aspectFill" />
      </swiper-item>
    </swiper>

    <!-- 价格与标题 -->
    <view class="w-card main">
      <view class="main__price-row">
        <text class="main__price">{{ formatMoney(product.price) }}</text>
        <text v-if="product.originPrice > product.price" class="main__origin">
          {{ formatMoney(product.originPrice) }}
        </text>
        <text class="main__spec">{{ product.spec }}</text>
      </view>
      <view class="main__name">{{ product.name }}</view>
      <view class="main__sub">{{ product.subtitle }}</view>
      <view class="main__tags">
        <text v-for="t in product.tags" :key="t" class="w-tag">{{ t }}</text>
      </view>
      <view class="main__meta">
        <text>库存 {{ product.stock }} 件</text>
        <text v-if="product.subscribable" class="main__sub-link" @tap="goSubscribe">支持定期配送 ›</text>
      </view>
    </view>

    <!-- 订阅卖点 -->
    <view v-if="product.subscribable" class="w-card sub-card" @tap="goSubscribe">
      <view class="sub-card__head">
        <text class="sub-card__title">订阅更省心</text>
        <text class="sub-card__badge">推荐</text>
      </view>
      <view class="sub-card__body">
        <view class="sub-card__item">
          <text class="sub-card__icon">🔁</text>
          <text class="sub-card__text">按周/月自动配送</text>
        </view>
        <view class="sub-card__item">
          <text class="sub-card__icon">⏸</text>
          <text class="sub-card__text">随时暂停或取消</text>
        </view>
        <view class="sub-card__item">
          <text class="sub-card__icon">🚚</text>
          <text class="sub-card__text">免运费优先发货</text>
        </view>
      </view>
    </view>

    <!-- 数量选择 -->
    <view class="w-card">
      <view class="w-between">
        <text class="label">购买数量</text>
        <view class="stepper">
          <text class="stepper__btn" :class="{ 'stepper__btn--off': quantity <= 1 }" @tap="changeQty(-1)">−</text>
          <text class="stepper__value">{{ quantity }}</text>
          <text class="stepper__btn" :class="{ 'stepper__btn--off': quantity >= product.stock }" @tap="changeQty(1)">+</text>
        </view>
      </view>
    </view>

    <!-- 商品详情 -->
    <view class="w-card">
      <view class="label">商品说明</view>
      <view class="desc">{{ product.description }}</view>
      <view class="desc-note">
        温馨提示：本商品为普通食品，不具有疾病预防或治疗功能，请结合均衡饮食合理饮用。
      </view>
    </view>

    <!-- 底部操作栏 -->
    <view class="bar">
      <view class="bar__icon" @tap="goCart">
        <text class="bar__icon-glyph">🛒</text>
        <text class="bar__icon-text">购物车</text>
        <view v-if="cartCount > 0" class="bar__badge">{{ cartCount > 99 ? '99+' : cartCount }}</view>
      </view>
      <view
        class="bar__btn bar__btn--ghost"
        :class="{ 'w-btn--disabled': !canBuy }"
        @tap="addToCart"
      >
        加入购物车
      </view>
      <view class="bar__btn bar__btn--primary" :class="{ 'w-btn--disabled': !canBuy }" @tap="buyNow">
        立即购买
      </view>
    </view>
  </view>

  <view v-else-if="!loading" class="w-empty">商品不存在或已下架</view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney } from '@/utils/format.js';
import store, { ensureLogin, refreshCartCount } from '@/store/index.js';

export default {
  data() {
    return {
      id: null,
      product: null,
      quantity: 1,
      loading: true,
    };
  },
  computed: {
    gallery() {
      if (!this.product) return [];
      const imgs = this.product.images?.length ? this.product.images : [this.product.coverImage];
      return imgs.filter(Boolean);
    },
    cartCount() {
      return store.cartCount;
    },
    canBuy() {
      return this.product && this.product.status === 'on' && this.product.stock > 0;
    },
  },
  onLoad(options) {
    this.id = Number(options.id);
    this.loadProduct();
    if (store.isLogin) refreshCartCount();
  },
  onShow() {
    if (store.isLogin) refreshCartCount();
  },
  methods: {
    resolveImage,
    formatMoney,
    async loadProduct() {
      try {
        this.product = await api.getProduct(this.id);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    changeQty(delta) {
      if (!this.product) return;
      const next = this.quantity + delta;
      if (next < 1) return;
      if (next > this.product.stock) {
        uni.showToast({ title: `最多可购买 ${this.product.stock} 件`, icon: 'none' });
        return;
      }
      this.quantity = next;
    },
    goCart() {
      uni.switchTab({ url: '/pages/cart/cart' });
    },
    goSubscribe() {
      uni.navigateTo({ url: `/pages/subscription/plans?productId=${this.id}` });
    },
    async addToCart() {
      if (!this.canBuy) {
        uni.showToast({ title: '商品暂不可购买', icon: 'none' });
        return;
      }
      if (!ensureLogin()) return;
      try {
        const data = await api.addToCart({ productId: this.id, quantity: this.quantity });
        store.cartCount = data.totalQuantity || 0;
        uni.showToast({ title: '已加入购物车', icon: 'success' });
      } catch (e) {
        /* 已提示 */
      }
    },
    async buyNow() {
      if (!this.canBuy) {
        uni.showToast({ title: '商品暂不可购买', icon: 'none' });
        return;
      }
      if (!ensureLogin()) return;
      // 直接购买：把商品信息暂存，结算页读取
      uni.setStorageSync('buy_now_item', {
        productId: this.id,
        quantity: this.quantity,
      });
      uni.navigateTo({ url: '/pages/order/confirm?mode=direct' });
    },
  },
};
</script>

<style scoped>
.detail {
  padding-bottom: 140rpx;
}

.gallery {
  height: 620rpx;
  background: #ffffff;
}

.gallery__img {
  width: 100%;
  height: 100%;
}

.main__price-row {
  display: flex;
  align-items: baseline;
}

.main__price {
  font-size: 52rpx;
  font-weight: 800;
  color: #ef4444;
}

.main__origin {
  margin-left: 14rpx;
  font-size: 26rpx;
  color: #b0b8c4;
  text-decoration: line-through;
}

.main__spec {
  margin-left: auto;
  font-size: 22rpx;
  color: #94a3b8;
}

.main__name {
  margin-top: 16rpx;
  font-size: 34rpx;
  font-weight: 700;
  line-height: 1.4;
}

.main__sub {
  margin-top: 10rpx;
  font-size: 26rpx;
  color: #64748b;
}

.main__tags {
  margin-top: 16rpx;
}

.main__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 20rpx;
  padding-top: 18rpx;
  border-top: 1rpx solid #f1f5f9;
  font-size: 24rpx;
  color: #94a3b8;
}

.main__sub-link {
  color: #0284c7;
  font-weight: 600;
}

.sub-card {
  background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%);
  border: 1rpx solid #bae6fd;
}

.sub-card__head {
  display: flex;
  align-items: center;
}

.sub-card__title {
  font-size: 30rpx;
  font-weight: 700;
  color: #075985;
}

.sub-card__badge {
  margin-left: 12rpx;
  padding: 2rpx 12rpx;
  border-radius: 6rpx;
  font-size: 20rpx;
  color: #ffffff;
  background: #0ea5e9;
}

.sub-card__body {
  display: flex;
  margin-top: 20rpx;
}

.sub-card__item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.sub-card__icon {
  font-size: 34rpx;
}

.sub-card__text {
  margin-top: 8rpx;
  font-size: 22rpx;
  color: #0369a1;
  text-align: center;
}

.label {
  font-size: 28rpx;
  font-weight: 600;
  color: #334155;
}

.stepper {
  display: flex;
  align-items: center;
}

.stepper__btn {
  width: 60rpx;
  height: 60rpx;
  line-height: 56rpx;
  text-align: center;
  border-radius: 12rpx;
  font-size: 34rpx;
  color: #0f172a;
  background: #f1f5f9;
}

.stepper__btn--off {
  color: #cbd5e1;
}

.stepper__value {
  width: 90rpx;
  text-align: center;
  font-size: 30rpx;
  font-weight: 600;
}

.desc {
  margin-top: 18rpx;
  font-size: 26rpx;
  line-height: 1.8;
  color: #475569;
}

.desc-note {
  margin-top: 24rpx;
  padding: 20rpx;
  border-radius: 14rpx;
  background: #fff7ed;
  font-size: 22rpx;
  line-height: 1.7;
  color: #c2410c;
}

.bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  padding: 16rpx 24rpx calc(16rpx + env(safe-area-inset-bottom));
  background: #ffffff;
  box-shadow: 0 -6rpx 24rpx rgba(15, 23, 42, 0.07);
}

.bar__icon {
  position: relative;
  width: 96rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.bar__icon-glyph {
  font-size: 34rpx;
}

.bar__icon-text {
  font-size: 18rpx;
  color: #64748b;
}

.bar__badge {
  position: absolute;
  top: -6rpx;
  right: 8rpx;
  min-width: 30rpx;
  height: 30rpx;
  padding: 0 8rpx;
  border-radius: 15rpx;
  font-size: 18rpx;
  line-height: 30rpx;
  text-align: center;
  color: #ffffff;
  background: #ef4444;
}

.bar__btn {
  flex: 1;
  height: 84rpx;
  line-height: 84rpx;
  text-align: center;
  border-radius: 42rpx;
  font-size: 28rpx;
  font-weight: 600;
}

.bar__btn--ghost {
  margin-left: 12rpx;
  color: #0284c7;
  background: #e0f2fe;
}

.bar__btn--primary {
  margin-left: 16rpx;
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}
</style>