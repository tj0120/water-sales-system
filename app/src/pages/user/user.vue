<template>
  <view class="w-page user">
    <!-- 用户信息头部 -->
    <view class="header">
      <block v-if="store.isLogin">
        <view class="profile">
          <view class="avatar">{{ avatarText }}</view>
          <view class="profile__info">
            <view class="profile__name">{{ store.user.nickname }}</view>
            <view class="profile__phone">{{ maskedPhone }}</view>
          </view>
        </view>
      </block>
      <view v-else class="guest" @tap="goLogin">
        <view class="avatar avatar--guest">?</view>
        <view class="profile__info">
          <view class="profile__name">点击登录</view>
          <view class="profile__phone">登录后查看订单与订阅</view>
        </view>
      </view>

      <!-- 数据概览 -->
      <view class="stats">
        <view class="stat" @tap="goOrders('all')">
          <text class="stat__num">{{ stats.orderCount }}</text>
          <text class="stat__label">全部订单</text>
        </view>
        <view class="stat" @tap="goOrders('pending')">
          <text class="stat__num">{{ stats.pending }}</text>
          <text class="stat__label">待支付</text>
        </view>
        <view class="stat" @tap="goSubs">
          <text class="stat__num">{{ stats.subs }}</text>
          <text class="stat__label">进行中订阅</text>
        </view>
      </view>
    </view>

    <!-- 功能列表 -->
    <view class="w-card menu">
      <view class="menu__item" @tap="goOrders('all')">
        <text class="menu__icon">📦</text>
        <text class="menu__text">我的订单</text>
        <text class="menu__arrow">›</text>
      </view>
      <view class="menu__item" @tap="goSubs">
        <text class="menu__icon">🔁</text>
        <text class="menu__text">我的订阅</text>
        <text class="menu__arrow">›</text>
      </view>
      <view class="menu__item" @tap="goAddress">
        <text class="menu__icon">📍</text>
        <text class="menu__text">收货地址</text>
        <text class="menu__arrow">›</text>
      </view>
      <view class="menu__item" @tap="goPlans">
        <text class="menu__icon">💧</text>
        <text class="menu__text">订阅送水</text>
        <text class="menu__arrow">›</text>
      </view>
    </view>

    <view class="w-card menu">
      <view class="menu__item" @tap="editNickname">
        <text class="menu__icon">✏️</text>
        <text class="menu__text">修改昵称</text>
        <text class="menu__arrow">›</text>
      </view>
      <view class="menu__item" @tap="showAbout">
        <text class="menu__icon">ℹ️</text>
        <text class="menu__text">关于本系统</text>
        <text class="menu__arrow">›</text>
      </view>
    </view>

    <view v-if="store.isLogin" class="logout" @tap="doLogout">退出登录</view>

    <view class="version">
      清泉功能水 v1.0.0 · 演示环境
      <view class="version__tip">功能水为普通食品，不能替代药物治疗</view>
    </view>
  </view>
</template>

<script>
import api from '@/utils/request.js';
import store, { logout, refreshUser } from '@/store/index.js';

export default {
  data() {
    return {
      stats: { orderCount: 0, pending: 0, subs: 0 },
    };
  },
  computed: {
    store() {
      return store;
    },
    avatarText() {
      const name = store.user?.nickname || '';
      return name ? name.slice(0, 1) : '水';
    },
    maskedPhone() {
      const phone = store.user?.phone || '';
      return phone.length === 11 ? `${phone.slice(0, 3)}****${phone.slice(7)}` : phone;
    },
  },
  onShow() {
    if (store.isLogin) {
      refreshUser();
      this.loadStats();
    } else {
      this.stats = { orderCount: 0, pending: 0, subs: 0 };
    }
  },
  methods: {
    async loadStats() {
      try {
        const [orders, subs] = await Promise.all([
          api.getOrders({ status: 'all', pageSize: 100 }),
          api.getSubscriptions(),
        ]);
        const list = orders.list || [];
        this.stats = {
          orderCount: orders.total || list.length,
          pending: list.filter((o) => o.status === 'pending').length,
          subs: subs.filter((s) => s.status === 'active').length,
        };
      } catch (e) {
        /* 已提示 */
      }
    },
    goLogin() {
      uni.navigateTo({ url: '/pages/user/login' });
    },
    goOrders(status) {
      if (!store.isLogin) {
        this.goLogin();
        return;
      }
      uni.navigateTo({ url: `/pages/order/list?status=${status}` });
    },
    goSubs() {
      if (!store.isLogin) {
        this.goLogin();
        return;
      }
      uni.navigateTo({ url: '/pages/subscription/list' });
    },
    goAddress() {
      if (!store.isLogin) {
        this.goLogin();
        return;
      }
      uni.navigateTo({ url: '/pages/user/address' });
    },
    goPlans() {
      uni.switchTab({ url: '/pages/subscription/plans' });
    },
    editNickname() {
      if (!store.isLogin) {
        this.goLogin();
        return;
      }
      uni.navigateTo({ url: '/pages/user/login?edit=1' });
    },
    showAbout() {
      uni.showModal({
        title: '关于本系统',
        content: '清泉功能水互联网销售系统，包含 App、微信小程序、公众号 H5 与网页端，后端使用 Node.js 提供接口。当前为演示环境，支付为模拟流程。',
        showCancel: false,
      });
    },
    doLogout() {
      uni.showModal({
        title: '退出登录',
        content: '确定要退出当前账号吗？',
        success: (res) => {
          if (!res.confirm) return;
          logout();
          this.stats = { orderCount: 0, pending: 0, subs: 0 };
          uni.showToast({ title: '已退出', icon: 'success' });
        },
      });
    },
  },
};
</script>

<style scoped>
.user {
  padding-bottom: 60rpx;
}

.header {
  padding: 40rpx 32rpx 32rpx;
  background: linear-gradient(150deg, #0ea5e9 0%, #0369a1 100%);
}

.profile,
.guest {
  display: flex;
  align-items: center;
}

.avatar {
  width: 110rpx;
  height: 110rpx;
  border-radius: 55rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 44rpx;
  font-weight: 700;
  color: #0369a1;
  background: #e0f2fe;
}

.avatar--guest {
  color: #94a3b8;
  background: rgba(255, 255, 255, 0.9);
}

.profile__info {
  margin-left: 24rpx;
}

.profile__name {
  font-size: 36rpx;
  font-weight: 700;
  color: #ffffff;
}

.profile__phone {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.78);
}

.stats {
  display: flex;
  margin-top: 32rpx;
  padding: 24rpx 0;
  border-radius: 20rpx;
  background: rgba(255, 255, 255, 0.14);
}

.stat {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.stat__num {
  font-size: 40rpx;
  font-weight: 800;
  color: #ffffff;
}

.stat__label {
  margin-top: 6rpx;
  font-size: 22rpx;
  color: rgba(255, 255, 255, 0.76);
}

.menu {
  padding: 8rpx 28rpx;
}

.menu__item {
  display: flex;
  align-items: center;
  padding: 26rpx 0;
  border-bottom: 1rpx solid #f1f5f9;
}

.menu__item:last-child {
  border-bottom: none;
}

.menu__icon {
  font-size: 32rpx;
  width: 52rpx;
}

.menu__text {
  flex: 1;
  font-size: 28rpx;
  color: #0f172a;
}

.menu__arrow {
  font-size: 34rpx;
  color: #cbd5e1;
}

.logout {
  margin: 30rpx 24rpx 0;
  padding: 26rpx 0;
  text-align: center;
  border-radius: 20rpx;
  font-size: 28rpx;
  color: #ef4444;
  background: #ffffff;
}

.version {
  margin-top: 40rpx;
  text-align: center;
  font-size: 22rpx;
  color: #b0b8c4;
  line-height: 1.8;
}

.version__tip {
  font-size: 20rpx;
}
</style>