<template>
  <view class="w-page list">
    <!-- 搜索框 -->
    <view class="search-wrap">
      <view class="search">
        <text class="search__icon">⌕</text>
        <input
          v-model="keyword"
          class="search__input"
          placeholder="搜索商品名称、功能标签"
          confirm-type="search"
          :focus="autoFocus"
          @confirm="reload"
        />
        <text v-if="keyword" class="search__clear" @tap="clearKeyword">×</text>
      </view>
    </view>

    <!-- 分类筛选 -->
    <scroll-view scroll-x class="tabs">
      <view
        class="tab"
        :class="{ 'tab--active': !categoryId }"
        @tap="selectCategory(null)"
      >
        全部
      </view>
      <view
        v-for="cat in categories"
        :key="cat.id"
        class="tab"
        :class="{ 'tab--active': categoryId === cat.id }"
        @tap="selectCategory(cat.id)"
      >
        {{ cat.name }}
      </view>
    </scroll-view>

    <!-- 排序 -->
    <view class="sorts">
      <text
        v-for="s in sortOptions"
        :key="s.value"
        class="sort"
        :class="{ 'sort--active': sort === s.value }"
        @tap="selectSort(s.value)"
      >
        {{ s.label }}
      </text>
    </view>

    <!-- 商品列表 -->
    <view v-if="list.length" class="items">
      <view v-for="p in list" :key="p.id" class="item" @tap="goDetail(p.id)">
        <image class="item__img" :src="resolveImage(p.coverImage)" mode="aspectFill" lazy-load />
        <view class="item__body">
          <view class="item__name w-ellipsis-2">{{ p.name }}</view>
          <view class="item__sub w-ellipsis">{{ p.subtitle }}</view>
          <view class="item__tags">
            <text v-for="t in p.tags" :key="t" class="w-tag">{{ t }}</text>
          </view>
          <view class="item__foot">
            <view class="item__price-row">
              <text class="w-price item__price">{{ formatMoney(p.price) }}</text>
              <text v-if="p.originPrice > p.price" class="item__origin">
                {{ formatMoney(p.originPrice) }}
              </text>
            </view>
            <text class="item__spec">{{ p.spec }}</text>
          </view>
          <view class="item__stock">
            <text v-if="p.stock > 0" class="item__stock-text">库存 {{ p.stock }}</text>
            <text v-else class="item__stock-text item__stock-text--out">暂时缺货</text>
            <text v-if="p.subscribable" class="item__sub-tag">支持订阅</text>
          </view>
        </view>
      </view>

      <view class="load-more" @tap="loadMore">
        {{ hasMore ? (loading ? '加载中…' : '加载更多') : '没有更多了' }}
      </view>
    </view>

    <view v-else-if="!loading" class="w-empty">
      <view>没有找到相关商品</view>
      <view class="empty-tip">换个关键词或分类试试</view>
    </view>
  </view>
</template>

<script>
import api, { resolveImage } from '@/utils/request.js';
import { formatMoney } from '@/utils/format.js';

export default {
  data() {
    return {
      categories: [],
      categoryId: null,
      keyword: '',
      sort: 'default',
      sortOptions: [
        { value: 'default', label: '综合' },
        { value: 'sales_desc', label: '销量' },
        { value: 'price_asc', label: '价格↑' },
        { value: 'price_desc', label: '价格↓' },
        { value: 'newest', label: '最新' },
      ],
      list: [],
      page: 1,
      pageSize: 10,
      hasMore: false,
      loading: false,
      autoFocus: false,
    };
  },
  onLoad(options) {
    if (options.categoryId) this.categoryId = Number(options.categoryId);
    if (options.title) uni.setNavigationBarTitle({ title: decodeURIComponent(options.title) });
    if (options.focus === '1') this.autoFocus = true;
    this.loadCategories();
    this.reload();
  },
  methods: {
    resolveImage,
    formatMoney,
    async loadCategories() {
      try {
        this.categories = await api.getCategories();
      } catch (e) {
        /* 忽略 */
      }
    },
    async fetch(append = false) {
      if (this.loading) return;
      this.loading = true;
      try {
        const params = {
          page: this.page,
          pageSize: this.pageSize,
          sort: this.sort,
        };
        if (this.categoryId) params.categoryId = this.categoryId;
        if (this.keyword.trim()) params.keyword = this.keyword.trim();
        const data = await api.getProducts(params);
        this.list = append ? [...this.list, ...data.list] : data.list;
        this.hasMore = data.hasMore;
      } catch (e) {
        /* 请求层已提示 */
      } finally {
        this.loading = false;
      }
    },
    reload() {
      this.page = 1;
      this.fetch(false);
    },
    loadMore() {
      if (!this.hasMore || this.loading) return;
      this.page += 1;
      this.fetch(true);
    },
    selectCategory(id) {
      this.categoryId = id;
      uni.setNavigationBarTitle({ title: id ? this.categories.find((c) => c.id === id)?.name : '全部商品' });
      this.reload();
    },
    selectSort(value) {
      this.sort = value;
      this.reload();
    },
    clearKeyword() {
      this.keyword = '';
      this.reload();
    },
    goDetail(id) {
      uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
    },
  },
};
</script>

<style scoped>
.list {
  padding-bottom: 40rpx;
}

.search-wrap {
  padding: 20rpx 24rpx 12rpx;
  background: #ffffff;
}

.search {
  display: flex;
  align-items: center;
  height: 72rpx;
  padding: 0 24rpx;
  border-radius: 36rpx;
  background: #f1f5f9;
}

.search__icon {
  font-size: 32rpx;
  color: #94a3b8;
  margin-right: 10rpx;
}

.search__input {
  flex: 1;
  font-size: 26rpx;
  height: 72rpx;
}

.search__clear {
  font-size: 36rpx;
  color: #94a3b8;
  padding: 0 8rpx;
}

.tabs {
  white-space: nowrap;
  padding: 16rpx 16rpx 8rpx;
  background: #ffffff;
}

.tab {
  display: inline-block;
  padding: 12rpx 26rpx;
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

.sorts {
  display: flex;
  padding: 8rpx 24rpx 20rpx;
  background: #ffffff;
}

.sort {
  margin-right: 40rpx;
  font-size: 26rpx;
  color: #64748b;
}

.sort--active {
  color: #0284c7;
  font-weight: 700;
}

.items {
  padding: 20rpx 24rpx 0;
}

.item {
  display: flex;
  padding: 22rpx;
  margin-bottom: 20rpx;
  border-radius: 22rpx;
  background: #ffffff;
  box-shadow: 0 6rpx 20rpx rgba(15, 23, 42, 0.05);
}

.item__img {
  width: 200rpx;
  height: 200rpx;
  border-radius: 18rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.item__body {
  flex: 1;
  margin-left: 22rpx;
  display: flex;
  flex-direction: column;
}

.item__name {
  font-size: 28rpx;
  font-weight: 600;
  line-height: 1.4;
}

.item__sub {
  margin-top: 6rpx;
  font-size: 22rpx;
  color: #8a94a6;
}

.item__tags {
  margin-top: 10rpx;
}

.item__foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: auto;
  padding-top: 12rpx;
}

.item__price-row {
  display: flex;
  align-items: baseline;
}

.item__price {
  font-size: 34rpx;
}

.item__origin {
  margin-left: 10rpx;
  font-size: 22rpx;
  color: #b0b8c4;
  text-decoration: line-through;
}

.item__spec {
  font-size: 20rpx;
  color: #94a3b8;
}

.item__stock {
  display: flex;
  align-items: center;
  margin-top: 8rpx;
}

.item__stock-text {
  font-size: 20rpx;
  color: #94a3b8;
}

.item__stock-text--out {
  color: #ef4444;
}

.item__sub-tag {
  margin-left: 14rpx;
  padding: 2rpx 12rpx;
  border-radius: 6rpx;
  font-size: 20rpx;
  color: #0284c7;
  background: #e0f2fe;
}

.load-more {
  padding: 24rpx 0 40rpx;
  text-align: center;
  font-size: 24rpx;
  color: #94a3b8;
}

.empty-tip {
  margin-top: 12rpx;
  font-size: 24rpx;
  color: #b0b8c4;
}
</style>