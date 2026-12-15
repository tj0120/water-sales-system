<template>
  <view class="w-page plans">
    <!-- 顶部说明 -->
    <view class="hero">
      <view class="hero__title">订阅送水到家</view>
      <view class="hero__desc">选好周期，自动送达。随时暂停，随时取消，不绑卡不充值。</view>
      <view class="hero__steps">
        <view class="step">
          <text class="step__num">1</text>
          <text class="step__text">选商品</text>
        </view>
        <view class="step__line"></view>
        <view class="step">
          <text class="step__num">2</text>
          <text class="step__text">定周期</text>
        </view>
        <view class="step__line"></view>
        <view class="step">
          <text class="step__num">3</text>
          <text class="step__text">自动送</text>
        </view>
      </view>
    </view>

    <!-- 我的订阅入口 -->
    <view v-if="store.isLogin" class="my-sub" @tap="goMySubs">
      <text class="my-sub__text">我的订阅计划</text>
      <text class="my-sub__count">{{ mySubCount }} 个进行中 ›</text>
    </view>

    <!-- 商品与周期选择 -->
    <view class="w-card">
      <view class="card-title">选择商品</view>
      <view
        v-for="p in products"
        :key="p.id"
        class="prod"
        :class="{ 'prod--active': selectedId === p.id }"
        @tap="selectProduct(p)"
      >
        <image class="prod__img" :src="resolveImage(p.coverImage)" mode="aspectFill" />
        <view class="prod__body">
          <view class="prod__name w-ellipsis-2">{{ p.name }}</view>
          <view class="prod__spec">{{ p.spec }}</view>
          <view class="prod__price">
            <text class="w-price">{{ formatMoney(p.price) }}</text>
            <text class="prod__unit">/ 次</text>
          </view>
        </view>
        <view class="prod__radio" :class="{ 'prod__radio--on': selectedId === p.id }"></view>
      </view>
    </view>

    <!-- 周期 -->
    <view class="w-card">
      <view class="card-title">配送周期</view>
      <view class="cycles">
        <view
          v-for="c in cycles"
          :key="c.value"
          class="cycle"
          :class="{ 'cycle--active': cycle === c.value }"
          @tap="cycle = c.value"
        >
          <text class="cycle__label">{{ c.label }}</text>
          <text class="cycle__days">{{ c.days }} 天一次</text>
        </view>
      </view>
    </view>

    <!-- 数量与地址 -->
    <view class="w-card">
      <view class="line-row">
        <text class="line-row__label">每次数量</text>
        <view class="stepper">
          <text class="stepper__btn" @tap="changeQty(-1)">−</text>
          <text class="stepper__value">{{ quantity }}</text>
          <text class="stepper__btn" @tap="changeQty(1)">+</text>
        </view>
      </view>
      <view class="line-row line-row--link" @tap="chooseAddress">
        <text class="line-row__label">配送地址</text>
        <view class="line-row__value">
          <text v-if="address" class="addr-text w-ellipsis">{{ address.receiver }} {{ address.fullAddress }}</text>
          <text v-else class="addr-empty">请选择地址</text>
          <text class="arrow">›</text>
        </view>
      </view>
    </view>

    <!-- 费用预估 -->
    <view class="w-card estimate" v-if="selected">
      <view class="card-title">费用预估</view>
      <view class="est-row">
        <text>每次配送</text>
        <text class="est-strong">{{ formatMoney(perTimeAmount) }}</text>
      </view>
      <view class="est-row">
        <text>每月约 {{ monthlyTimes }} 次</text>
        <text class="est-strong">{{ formatMoney(monthlyAmount) }}</text>
      </view>
      <view class="est-note">
        订阅订单按次生成，每次生成后再支付，不预先扣款；可随时暂停或取消。
      </view>
    </view>

    <view class="notice">
      订阅为可随时终止的配送服务，非自动续费扣款。功能水为普通食品，不能替代药物治疗。
    </view>

    <view class="bar">
      <view class="bar__left">
        <text class="bar__label">每次</text>
        <text class="bar__amount">{{ formatMoney(perTimeAmount) }}</text>
      </view>
      <view class="bar__btn" :class="{ 'bar__btn--disabled': !selected || submitting }" @tap="submit">
        {{ submitting ? '提交中…' : '开启订阅' }}
      </view>
    </view>
  </view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney } from '@/utils/format.js';
import store, { ensureLogin } from '@/store/index.js';

export default {
  data() {
    return {
      products: [],
      cycles: [],
      selectedId: null,
      cycle: 'monthly',
      quantity: 1,
      address: null,
      mySubCount: 0,
      submitting: false,
      loading: true,
    };
  },
  computed: {
    store() {
      return store;
    },
    selected() {
      return this.products.find((p) => p.id === this.selectedId) || null;
    },
    perTimeAmount() {
      if (!this.selected) return 0;
      return this.selected.price * this.quantity;
    },
    monthlyTimes() {
      const c = this.cycles.find((x) => x.value === this.cycle);
      if (!c) return 1;
      return Math.max(1, Math.round(30 / c.days));
    },
    monthlyAmount() {
      return this.perTimeAmount * this.monthlyTimes;
    },
  },
  onLoad(options) {
    if (options.productId) this.selectedId = Number(options.productId);
    this.load();
  },
  onShow() {
    this.loadAddress();
    if (store.isLogin) this.loadMySubs();
  },
  methods: {
    resolveImage,
    formatMoney,
    async load() {
      try {
        const data = await api.getPlans();
        this.products = data.products || [];
        this.cycles = data.cycles || [];
        if (!this.selectedId && this.products.length) {
          this.selectedId = this.products[0].id;
        }
        // 月度配送是多数人的默认选择
        if (this.cycles.some((c) => c.value === 'monthly')) this.cycle = 'monthly';
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    async loadAddress() {
      if (!store.isLogin) return;
      try {
        const list = await api.getAddresses();
        this.address = list.find((a) => a.isDefault) || list[0] || null;
      } catch (e) {
        /* 已提示 */
      }
    },
    async loadMySubs() {
      try {
        const list = await api.getSubscriptions();
        this.mySubCount = list.filter((s) => s.status === 'active').length;
      } catch (e) {
        /* 已提示 */
      }
    },
    selectProduct(p) {
      this.selectedId = p.id;
    },
    changeQty(delta) {
      const next = this.quantity + delta;
      if (next < 1) return;
      if (next > 20) {
        uni.showToast({ title: '单次最多订阅 20 件', icon: 'none' });
        return;
      }
      this.quantity = next;
    },
    chooseAddress() {
      if (!ensureLogin()) return;
      uni.navigateTo({ url: '/pages/user/address?picker=1' });
    },
    goMySubs() {
      uni.navigateTo({ url: '/pages/subscription/list' });
    },
    async submit() {
      if (this.submitting) return;
      if (!ensureLogin()) return;
      if (!this.selected) {
        uni.showToast({ title: '请选择商品', icon: 'none' });
        return;
      }
      if (!this.address) {
        uni.showToast({ title: '请选择配送地址', icon: 'none' });
        return;
      }
      this.submitting = true;
      try {
        await api.createSubscription({
          productId: this.selected.id,
          quantity: this.quantity,
          cycle: this.cycle,
          addressId: this.address.id,
        });
        uni.showToast({ title: '订阅已开启', icon: 'success' });
        setTimeout(() => uni.navigateTo({ url: '/pages/subscription/list' }), 700);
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
.plans {
  padding-bottom: 180rpx;
}

.hero {
  padding: 44rpx 32rpx 52rpx;
  background: linear-gradient(150deg, #0f172a 0%, #1e3a5f 100%);
}

.hero__title {
  font-size: 46rpx;
  font-weight: 800;
  color: #ffffff;
}

.hero__desc {
  margin-top: 14rpx;
  font-size: 24rpx;
  line-height: 1.7;
  color: rgba(255, 255, 255, 0.72);
}

.hero__steps {
  display: flex;
  align-items: center;
  margin-top: 32rpx;
}

.step {
  display: flex;
  align-items: center;
}

.step__num {
  width: 40rpx;
  height: 40rpx;
  line-height: 40rpx;
  text-align: center;
  border-radius: 20rpx;
  font-size: 22rpx;
  font-weight: 700;
  color: #0f172a;
  background: #7dd3fc;
}

.step__text {
  margin-left: 10rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.86);
}

.step__line {
  flex: 1;
  height: 2rpx;
  margin: 0 20rpx;
  background: rgba(255, 255, 255, 0.24);
}

.my-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 20rpx 24rpx 0;
  padding: 24rpx 28rpx;
  border-radius: 20rpx;
  background: #e0f2fe;
}

.my-sub__text {
  font-size: 28rpx;
  font-weight: 600;
  color: #075985;
}

.my-sub__count {
  font-size: 24rpx;
  color: #0284c7;
}

.card-title {
  font-size: 28rpx;
  font-weight: 700;
  color: #334155;
  margin-bottom: 18rpx;
}

.prod {
  display: flex;
  align-items: center;
  padding: 18rpx;
  margin-bottom: 16rpx;
  border-radius: 18rpx;
  border: 2rpx solid #f1f5f9;
  background: #fafcfe;
}

.prod--active {
  border-color: #0ea5e9;
  background: #f0f9ff;
}

.prod__img {
  width: 130rpx;
  height: 130rpx;
  border-radius: 14rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.prod__body {
  flex: 1;
  margin-left: 18rpx;
}

.prod__name {
  font-size: 26rpx;
  font-weight: 600;
  line-height: 1.4;
}

.prod__spec {
  margin-top: 6rpx;
  font-size: 20rpx;
  color: #94a3b8;
}

.prod__price {
  margin-top: 10rpx;
}

.prod__unit {
  font-size: 20rpx;
  color: #94a3b8;
}

.prod__radio {
  width: 36rpx;
  height: 36rpx;
  border-radius: 18rpx;
  border: 3rpx solid #cbd5e1;
  flex-shrink: 0;
}

.prod__radio--on {
  border-color: #0ea5e9;
  background: radial-gradient(circle, #0ea5e9 0 45%, #ffffff 46% 100%);
}

.cycles {
  display: flex;
}

.cycle {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 22rpx 0;
  margin-right: 14rpx;
  border-radius: 16rpx;
  border: 2rpx solid #f1f5f9;
  background: #fafcfe;
}

.cycle:last-child {
  margin-right: 0;
}

.cycle--active {
  border-color: #0ea5e9;
  background: #f0f9ff;
}

.cycle__label {
  font-size: 28rpx;
  font-weight: 600;
  color: #0f172a;
}

.cycle__days {
  margin-top: 6rpx;
  font-size: 20rpx;
  color: #94a3b8;
}

.line-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18rpx 0;
  border-bottom: 1rpx solid #f1f5f9;
}

.line-row:last-child {
  border-bottom: none;
}

.line-row__label {
  font-size: 28rpx;
  color: #334155;
}

.line-row__value {
  display: flex;
  align-items: center;
  max-width: 60%;
}

.addr-text {
  font-size: 26rpx;
  color: #0f172a;
}

.addr-empty {
  font-size: 26rpx;
  color: #0ea5e9;
}

.arrow {
  margin-left: 10rpx;
  font-size: 32rpx;
  color: #cbd5e1;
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
  background: #f1f5f9;
}

.stepper__value {
  width: 80rpx;
  text-align: center;
  font-size: 28rpx;
  font-weight: 600;
}

.est-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10rpx 0;
  font-size: 26rpx;
  color: #475569;
}

.est-strong {
  font-size: 30rpx;
  font-weight: 700;
  color: #0f172a;
}

.est-note {
  margin-top: 14rpx;
  padding: 16rpx;
  border-radius: 12rpx;
  background: #f8fafc;
  font-size: 22rpx;
  line-height: 1.7;
  color: #64748b;
}

.notice {
  margin: 6rpx 32rpx 0;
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
  padding: 18rpx 24rpx calc(18rpx + env(safe-area-inset-bottom));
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
  font-size: 38rpx;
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