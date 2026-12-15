<template>
  <view class="w-page addr-list">
    <view v-if="list.length" class="list">
      <view v-for="addr in list" :key="addr.id" class="w-card addr" @tap="onSelect(addr)">
        <view class="addr__head">
          <text class="addr__receiver">{{ addr.receiver }}</text>
          <text class="addr__phone">{{ addr.phone }}</text>
          <text v-if="addr.isDefault" class="addr__tag">默认</text>
        </view>
        <view class="addr__text">{{ addr.fullAddress }}</view>
        <view class="addr__actions" @tap.stop>
          <text class="addr__act" @tap="setDefault(addr)">设为默认</text>
          <text class="addr__act" @tap="edit(addr)">编辑</text>
          <text class="addr__act addr__act--danger" @tap="remove(addr)">删除</text>
        </view>
      </view>
    </view>

    <view v-else-if="!loading" class="w-empty">
      <view>还没有收货地址</view>
      <view class="empty-tip">添加地址后才能下单配送</view>
    </view>

    <view class="bottom">
      <view class="w-btn" @tap="add">+ 新增收货地址</view>
    </view>
  </view>
</template>

<script>
import api from '@/utils/request.js';

export default {
  data() {
    return {
      list: [],
      loading: true,
      pickerMode: false,
    };
  },
  onLoad(options) {
    this.pickerMode = options.picker === '1';
    if (this.pickerMode) uni.setNavigationBarTitle({ title: '选择收货地址' });
  },
  onShow() {
    this.load();
  },
  methods: {
    async load() {
      try {
        this.list = await api.getAddresses();
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    onSelect(addr) {
      if (!this.pickerMode) return;
      uni.setStorageSync('picked_address_id', addr.id);
      uni.navigateBack();
    },
    add() {
      uni.navigateTo({ url: '/pages/user/address-edit' });
    },
    edit(addr) {
      uni.navigateTo({ url: `/pages/user/address-edit?id=${addr.id}` });
    },
    async setDefault(addr) {
      if (addr.isDefault) return;
      try {
        await api.setDefaultAddress(addr.id);
        uni.showToast({ title: '已设为默认', icon: 'success' });
        this.load();
      } catch (e) {
        /* 已提示 */
      }
    },
    remove(addr) {
      uni.showModal({
        title: '删除地址',
        content: `确定删除「${addr.receiver}」的收货地址？`,
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.deleteAddress(addr.id);
            uni.showToast({ title: '已删除', icon: 'success' });
            this.load();
          } catch (e) {
            /* 已提示，可能是订阅占用 */
          }
        },
      });
    },
  },
};
</script>

<style scoped>
.addr-list {
  padding-bottom: 180rpx;
}

.list {
  padding-top: 8rpx;
}

.addr__head {
  display: flex;
  align-items: center;
}

.addr__receiver {
  font-size: 30rpx;
  font-weight: 700;
}

.addr__phone {
  margin-left: 18rpx;
  font-size: 26rpx;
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
  margin-top: 10rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #475569;
}

.addr__actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid #f1f5f9;
}

.addr__act {
  margin-left: 32rpx;
  font-size: 24rpx;
  color: #64748b;
}

.addr__act--danger {
  color: #ef4444;
}

.bottom {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 18rpx 32rpx calc(18rpx + env(safe-area-inset-bottom));
  background: #ffffff;
  box-shadow: 0 -6rpx 24rpx rgba(15, 23, 42, 0.06);
}

.empty-tip {
  margin-top: 12rpx;
  font-size: 24rpx;
  color: #b0b8c4;
}
</style>