<template>
  <view class="w-page home">
    <!-- 顶部品牌栏 -->
    <view class="hero">
      <view class="hero__top">
        <view>
          <view class="hero__brand">清泉功能水</view>
          <view class="hero__slogan">喝水也讲究，一天一瓶刚刚好</view>
        </view>
        <view class="hero__badge">满 79 免配送</view>
      </view>
      <view class="search" @tap="goSearch">
        <text class="search__icon">⌕</text>
        <text class="search__placeholder">搜索电解质水、气泡水…</text>
      </view>
    </view>

    <!-- 横幅 -->
    <swiper class="banner" circular autoplay :interval="4200" indicator-dots indicator-active-color="#ffffff">
      <swiper-item v-for="item in banners" :key="item.id">
        <image class="banner__img" :src="resolveImage(item.image)" mode="aspectFill" @tap="goBanner(item)" />
      </swiper-item>
    </swiper>

    <!-- 分类金刚区 -->
    <view class="cats">
      <view v-for="cat in categories" :key="cat.id" class="cats__item" @tap="goCategory(cat)">
        <view class="cats__icon">{{ cat.icon || '💧' }}</view>
        <text class="cats__name">{{ cat.name }}</text>
      </view>
    </view>

    <!-- 订阅入口卡片 -->
    <view class="sub-entry" @tap="goPlans">
      <view class="sub-entry__left">
        <view class="sub-entry__title">订阅送水到家</view>
        <view class="sub-entry__desc">选好周期，自动配送，随时可暂停</view>
        <view class="sub-entry__price">每周一箱 · 冰箱不断水</view>
      </view>
      <view class="sub-entry__cta">去订阅 →</view>
    </view>

    <!-- 订阅推荐 -->
    <view v-if="plans.length" class="section">
      <view class="section__head">
        <text class="section__title">定期配送推荐</text>
        <text class="section__more" @tap="goPlans">全部</text>
      </view>
      <scroll-view scroll-x class="plan-scroll">
        <view v-for="p in plans" :key="p.id" class="plan" @tap="goDetail(p.id)">
          <image class="plan__img" :src="resolveImage(p.coverImage)" mode="aspectFill" />
          <view class="plan__name w-ellipsis">{{ p.name }}</view>
          <view class="plan__row">
            <text class="w-price">{{ formatMoney(p.price) }}</text>
            <text class="plan__tag">可订阅</text>
          </view>
        </view>
      </scroll-view>
    </view>

    <!-- 热销商品 -->
    <view class="section">
      <view class="section__head">
        <text class="section__title">热门好水</text>
        <text class="section__more" @tap="goList">全部</text>
      </view>
      <view class="grid">
        <view v-for="p in hotProducts" :key="p.id" class="goods" @tap="goDetail(p.id)">
          <image class="goods__img" :src="resolveImage(p.coverImage)" mode="aspectFill" />
          <view class="goods__body">
            <view class="goods__name w-ellipsis-2">{{ p.name }}</view>
            <view class="goods__tags">
              <text v-for="t in p.tags.slice(0, 2)" :key="t" class="w-tag">{{ t }}</text>
            </view>
            <view class="goods__foot">
              <text class="w-price">{{ formatMoney(p.price) }}</text>
              <text class="goods__spec">{{ p.spec }}</text>
            </view>
          </view>
        </view>
      </view>
    </view>

    <view class="footer-tip">适量饮水 · 均衡饮食 · 功能水不能替代药物治疗</view>
  </view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney } from '@/utils/format.js';

export default {
  data() {
    return {
      categories: [],
      banners: [],
      hotProducts: [],
      plans: [],
      loading: true,
    };
  },
  onLoad() {
    this.loadHome();
  },
  onPullDownRefresh() {
    this.loadHome().finally(() => uni.stopPullDownRefresh());
  },
  methods: {
    resolveImage,
    formatMoney,
    async loadHome() {
      try {
        const data = await api.getHome();
        this.categories = data.categories || [];
        this.banners = data.banners || [];
        this.hotProducts = data.hotProducts || [];
        this.plans = data.subscriptionPlans || [];
      } catch (e) {
        /* 请求层已提示 */
      } finally {
        this.loading = false;
      }
    },
    goSearch() {
      uni.navigateTo({ url: '/pages/goods/list?focus=1' });
    },
    goList() {
      uni.switchTab({ url: '/pages/goods/list' });
    },
    goPlans() {
      uni.switchTab({ url: '/pages/subscription/plans' });
    },
    goCategory(cat) {
      uni.navigateTo({ url: `/pages/goods/list?categoryId=${cat.id}&title=${encodeURIComponent(cat.name)}` });
    },
    goDetail(id) {
      uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
    },
    goBanner(item) {
      if (item.link?.startsWith('/pages/subscription')) {
        uni.switchTab({ url: '/pages/subscription/plans' });
      } else if (item.link) {
        uni.navigateTo({ url: item.link });
      }
    },
  },
};
</script>

<style scoped>
.home {
  padding-bottom: 60rpx;
}

.hero {
  padding: 36rpx 32rpx 80rpx;
  background: linear-gradient(150deg, #0ea5e9 0%, #0369a1 100%);
}

.hero__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.hero__brand {
  font-size: 44rpx;
  font-weight: 800;
  color: #ffffff;
  letter-spacing: 2rpx;
}

.hero__slogan {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.82);
}

.hero__badge {
  padding: 8rpx 18rpx;
  border-radius: 22rpx;
  font-size: 22rpx;
  color: #ffffff;
  background: rgba(255, 255, 255, 0.18);
}

.search {
  display: flex;
  align-items: center;
  margin-top: 30rpx;
  height: 76rpx;
  padding: 0 24rpx;
  border-radius: 38rpx;
  background: rgba(255, 255, 255, 0.95);
}

.search__icon {
  font-size: 34rpx;
  color: #94a3b8;
  margin-right: 12rpx;
}

.search__placeholder {
  font-size: 26rpx;
  color: #94a3b8;
}

.banner {
  height: 300rpx;
  margin: -52rpx 24rpx 0;
  border-radius: 24rpx;
  overflow: hidden;
  box-shadow: 0 12rpx 32rpx rgba(2, 132, 199, 0.18);
}

.banner__img {
  width: 100%;
  height: 100%;
}

.cats {
  display: flex;
  justify-content: space-between;
  padding: 32rpx 24rpx 8rpx;
}

.cats__item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.cats__icon {
  width: 96rpx;
  height: 96rpx;
  border-radius: 28rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 44rpx;
  background: #ffffff;
  box-shadow: 0 6rpx 18rpx rgba(15, 23, 42, 0.07);
}

.cats__name {
  margin-top: 12rpx;
  font-size: 22rpx;
  color: #475569;
}

.sub-entry {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 24rpx;
  padding: 32rpx;
  border-radius: 24rpx;
  background: linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%);
}

.sub-entry__title {
  font-size: 34rpx;
  font-weight: 700;
  color: #ffffff;
}

.sub-entry__desc {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.72);
}

.sub-entry__price {
  margin-top: 16rpx;
  font-size: 22rpx;
  color: #7dd3fc;
}

.sub-entry__cta {
  padding: 16rpx 28rpx;
  border-radius: 32rpx;
  font-size: 24rpx;
  font-weight: 600;
  color: #0f172a;
  background: #7dd3fc;
}

.section {
  margin-top: 16rpx;
}

.section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 32rpx;
}

.section__title {
  font-size: 32rpx;
  font-weight: 700;
}

.section__more {
  font-size: 24rpx;
  color: #0ea5e9;
}

.plan-scroll {
  white-space: nowrap;
  padding: 0 24rpx;
}

.plan {
  display: inline-block;
  width: 260rpx;
  margin-right: 20rpx;
  padding: 16rpx;
  border-radius: 20rpx;
  background: #ffffff;
  box-shadow: 0 4rpx 16rpx rgba(15, 23, 42, 0.05);
}

.plan__img {
  width: 100%;
  height: 180rpx;
  border-radius: 14rpx;
}

.plan__name {
  margin-top: 12rpx;
  font-size: 24rpx;
  font-weight: 600;
}

.plan__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10rpx;
}

.plan__tag {
  font-size: 20rpx;
  color: #0284c7;
  background: #e0f2fe;
  padding: 4rpx 10rpx;
  border-radius: 6rpx;
}

.grid {
  display: flex;
  flex-wrap: wrap;
  padding: 0 18rpx;
}

.goods {
  width: 50%;
  padding: 6rpx;
}

.goods__img {
  width: 100%;
  height: 330rpx;
  border-radius: 20rpx;
  background: #eef2f7;
}

.goods__body {
  padding: 14rpx 6rpx 6rpx;
}

.goods__name {
  font-size: 26rpx;
  font-weight: 600;
  line-height: 1.4;
  height: 74rpx;
}

.goods__tags {
  margin-top: 8rpx;
}

.goods__foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: 12rpx;
}

.goods__foot .w-price {
  font-size: 32rpx;
}

.goods__spec {
  font-size: 20rpx;
  color: #94a3b8;
}

.footer-tip {
  margin: 40rpx 32rpx 0;
  font-size: 22rpx;
  color: #b0b8c4;
  text-align: center;
}
</style>