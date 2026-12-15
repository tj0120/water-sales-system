<script>
export default {
  onLaunch() {
    // 记录端来源，用于后端渠道统计
    // #ifdef MP-WEIXIN
    console.log('[app] 微信小程序启动');
    // #endif
    // #ifdef APP-PLUS
    console.log('[app] App 启动');
    // #endif
    // #ifdef H5
    console.log('[app] H5 启动');
    // #endif
  },
};
</script>

<style>
/* 全局基础样式 */
page {
  background-color: #f5f7fa;
  color: #0f172a;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 28rpx;
}

view,
text,
image,
scroll-view,
button,
input {
  box-sizing: border-box;
}

.w-page {
  min-height: 100vh;
  padding-bottom: 40rpx;
}

.w-card {
  background: #ffffff;
  border-radius: 24rpx;
  padding: 28rpx;
  margin: 20rpx 24rpx;
  box-shadow: 0 6rpx 24rpx rgba(15, 23, 42, 0.05);
}

.w-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 88rpx;
  border-radius: 44rpx;
  font-size: 30rpx;
  font-weight: 600;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
  color: #ffffff;
  border: none;
}

.w-btn--ghost {
  background: #ffffff;
  color: #0284c7;
  border: 2rpx solid #bae6fd;
}

.w-btn--disabled {
  background: #e2e8f0;
  color: #94a3b8;
}

.w-price {
  color: #ef4444;
  font-weight: 700;
}

.w-muted {
  color: #8a94a6;
}

.w-row {
  display: flex;
  align-items: center;
}

.w-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.w-tag {
  display: inline-block;
  padding: 4rpx 14rpx;
  border-radius: 8rpx;
  font-size: 20rpx;
  background: #e0f2fe;
  color: #0369a1;
  margin-right: 10rpx;
}

.w-empty {
  padding: 120rpx 0;
  text-align: center;
  color: #8a94a6;
  font-size: 26rpx;
}

.w-ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.w-ellipsis-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>