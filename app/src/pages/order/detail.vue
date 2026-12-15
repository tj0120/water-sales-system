<template>
  <view class="w-page detail" v-if="order">
    <!-- 状态条 -->
    <view class="status-bar" :style="{ background: statusBg }">
      <view class="status-bar__text">{{ order.statusText }}</view>
      <view class="status-bar__desc">{{ statusDesc }}</view>
    </view>

    <!-- 配送信息 -->
    <view class="w-card">
      <view class="card-title">配送信息</view>
      <view class="row">
        <text class="row__label">收货人</text>
        <text class="row__value">{{ order.receiver }} {{ order.receiverPhone }}</text>
      </view>
      <view class="row">
        <text class="row__label">地址</text>
        <text class="row__value row__value--wrap">{{ order.addressText }}</text>
      </view>
      <view v-if="order.remark" class="row">
        <text class="row__label">备注</text>
        <text class="row__value row__value--wrap">{{ order.remark }}</text>
      </view>
    </view>

    <!-- 商品 -->
    <view class="w-card">
      <view class="card-title">商品信息</view>
      <view v-for="(item, idx) in order.items" :key="idx" class="line">
        <image class="line__img" :src="resolveImage(item.coverImage)" mode="aspectFill" @tap="goProduct(item.productId)" />
        <view class="line__body">
          <view class="line__name w-ellipsis-2">{{ item.name }}</view>
          <view class="line__spec">{{ item.spec }}</view>
        </view>
        <view class="line__right">
          <text class="line__price">{{ formatMoney(item.price) }}</text>
          <text class="line__qty">×{{ item.quantity }}</text>
        </view>
      </view>

      <view class="money">
        <view class="money__row">
          <text>商品金额</text>
          <text>{{ formatMoney(order.totalAmount) }}</text>
        </view>
        <view class="money__row">
          <text>配送费</text>
          <text>{{ order.shippingFee === 0 ? '免配送费' : formatMoney(order.shippingFee) }}</text>
        </view>
        <view class="money__row money__row--total">
          <text>实付金额</text>
          <text class="money__total">{{ formatMoney(order.payAmount) }}</text>
        </view>
      </view>
    </view>

    <!-- 订单信息 -->
    <view class="w-card">
      <view class="card-title">订单信息</view>
      <view class="row">
        <text class="row__label">订单编号</text>
        <text class="row__value">{{ order.orderNo }}</text>
      </view>
      <view class="row">
        <text class="row__label">下单时间</text>
        <text class="row__value">{{ formatDateTime(order.createdAt) }}</text>
      </view>
      <view v-if="order.paidAt" class="row">
        <text class="row__label">支付时间</text>
        <text class="row__value">{{ formatDateTime(order.paidAt) }}</text>
      </view>
      <view v-if="order.shippedAt" class="row">
        <text class="row__label">发货时间</text>
        <text class="row__value">{{ formatDateTime(order.shippedAt) }}</text>
      </view>
      <view v-if="order.orderType === 'subscription'" class="row">
        <text class="row__label">订单类型</text>
        <text class="row__value">订阅自动配送</text>
      </view>
      <view class="row">
        <text class="row__label">下单渠道</text>
        <text class="row__value">{{ channelText }}</text>
      </view>
    </view>

    <!-- 退款信息 -->
    <view v-if="order.refundStatus" class="w-card">
      <view class="card-title">退款信息</view>
      <view class="row">
        <text class="row__label">退款状态</text>
        <text class="row__value">{{ order.refundStatusText || order.refundStatus }}</text>
      </view>
      <view v-if="order.refundReason" class="row">
        <text class="row__label">申请原因</text>
        <text class="row__value row__value--wrap">{{ order.refundReason }}</text>
      </view>
      <view v-if="order.refundRejectReason" class="row">
        <text class="row__label">驳回原因</text>
        <text class="row__value row__value--wrap">{{ order.refundRejectReason }}</text>
      </view>
      <view v-if="order.refundAmount" class="row">
        <text class="row__label">退款金额</text>
        <text class="row__value">{{ formatMoney(order.refundAmount) }}</text>
      </view>
      <view v-if="order.refundedAt" class="row">
        <text class="row__label">退款时间</text>
        <text class="row__value">{{ formatDateTime(order.refundedAt) }}</text>
      </view>
      <view v-if="order.refundStatus === 'failed'" class="refund-failed">
        退款处理失败，请稍后重试或联系客服。
      </view>
    </view>

    <view v-if="order.paymentMode === 'mock'" class="notice">
      当前为模拟支付演示环境，不会产生真实扣款；正式环境请使用微信支付。
    </view>
    <view v-else class="notice">支付由微信支付提供，退款将按原支付渠道退回。</view>

    <!-- 退款原因输入（自定义弹层，避免不同端 showModal editable 支持不一致） -->
    <view v-if="refundFormVisible" class="refund-mask" @tap="closeRefundForm">
      <view class="refund-panel" @tap.stop>
        <view class="refund-panel__title">申请退款</view>
        <view class="refund-panel__tip">退款金额 {{ formatMoney(order.refundAmount || order.payAmount) }}，将原路退回；请填写至少 2 个字的原因。</view>
        <textarea
          v-model="refundReason"
          class="refund-panel__input"
          maxlength="200"
          placeholder="如：不想要了 / 商品与描述不符"
        />
        <view class="refund-panel__actions">
          <view class="refund-panel__btn" @tap="closeRefundForm">取消</view>
          <view
            class="refund-panel__btn refund-panel__btn--primary"
            :class="{ 'refund-panel__btn--disabled': refundSubmitting }"
            @tap="submitRefund"
          >
            {{ refundSubmitting ? '提交中…' : '提交退款申请' }}
          </view>
        </view>
      </view>
    </view>

    <!-- 操作栏 -->
    <view class="bar">
      <button v-if="order.status === 'pending'" class="btn btn--ghost" @tap="cancel">取消订单</button>
      <button v-if="canApplyRefund" class="btn btn--ghost" @tap="applyRefund">申请退款</button>
      <button v-if="canWithdrawRefund" class="btn btn--ghost" @tap="withdrawRefund">撤回退款申请</button>
      <button v-if="order.status === 'pending'" class="btn btn--primary" @tap="pay">
        {{ paying ? '支付中…' : `立即支付 ${formatMoney(order.payAmount)}` }}
      </button>
      <button v-if="order.status === 'shipped'" class="btn btn--primary" @tap="complete">确认收货</button>
      <button v-if="order.status === 'completed' || order.status === 'cancelled'" class="btn btn--ghost" @tap="goShopping">
        继续逛逛
      </button>
    </view>
  </view>

  <view v-else-if="!loading" class="w-empty">订单不存在</view>
</template>

<script>
import api, { resolveImage, getChannel } from '@/utils/request.js';
import { formatMoney, formatDateTime, STATUS_COLOR } from '@/utils/format.js';
import { bindWechat } from '@/store/index.js';

const STATUS_BG = {
  pending: 'linear-gradient(135deg, #f59e0b, #d97706)',
  paid: 'linear-gradient(135deg, #0ea5e9, #0284c7)',
  shipped: 'linear-gradient(135deg, #8b5cf6, #6d28d9)',
  completed: 'linear-gradient(135deg, #10b981, #047857)',
  cancelled: 'linear-gradient(135deg, #94a3b8, #64748b)',
};

const STATUS_DESC = {
  pending: '请尽快完成支付，超时订单将自动关闭',
  paid: '商家正在备货，请耐心等待发货',
  shipped: '商品已发出，请注意查收',
  completed: '订单已完成，感谢您的购买',
  cancelled: '订单已取消，库存已返还',
};

const CHANNEL_TEXT = { app: '手机 App', miniprogram: '微信小程序', h5: '公众号/手机网页', web: '网页端' };

export default {
  data() {
    return {
      id: null,
      order: null,
      loading: true,
      paying: false,
      autoPay: false,
      payStarted: false,
      refundFormVisible: false,
      refundReason: '',
      refundSubmitting: false,
    };
  },
  computed: {
    statusBg() {
      return STATUS_BG[this.order?.status] || STATUS_BG.cancelled;
    },
    statusDesc() {
      const order = this.order || {};
      if (order.refundStatus === 'requested') return '退款申请已提交，等待商家审核';
      if (order.refundStatus === 'processing') return '商家已同意退款，退款处理中';
      if (order.refundStatus === 'refunded') return '退款已原路退回，请留意到账通知';
      if (order.refundStatus === 'rejected') return `退款申请被驳回${order.refundRejectReason ? `：${order.refundRejectReason}` : ''}`;
      if (order.refundStatus === 'failed') return '退款处理失败，请联系客服或重新申请';
      if (order.status === 'cancelled' && order.cancelReason) return `订单已关闭：${order.cancelReason}`;
      return STATUS_DESC[order.status] || '';
    },
    channelText() {
      return CHANNEL_TEXT[this.order?.channel] || this.order?.channel || '-';
    },
    canApplyRefund() {
      const order = this.order || {};
      return ['paid', 'shipped', 'completed'].includes(order.status) && ['', 'rejected'].includes(order.refundStatus || '');
    },
    canWithdrawRefund() {
      return this.order?.refundStatus === 'requested';
    },
  },
  onLoad(options) {
    this.id = Number(options.id);
    this.autoPay = options.pay === '1';
    // H5 微信支付不传 redirect_url 时默认返回发起页；先清掉 pay=1，
    // 避免用户取消支付/支付返回后刷新又自动拉起收银台。
    if (this.autoPay) {
      // #ifdef H5
      try {
        window.history.replaceState(
          window.history.state,
          '',
          `#/pages/order/detail?id=${this.id}`,
        );
      } catch (e) {
        /* 历史 API 不可用时忽略，仍有 payStarted 阻止同页重复拉起 */
      }
      // #endif
    }
  },
  onShow() {
    if (!this.id) return;
    this.load().then(() => {
      // 只在首次进入时自动支付；从微信收银台返回只刷新状态，不重复拉起
      if (this.autoPay && !this.payStarted) {
        this.payStarted = true;
        this.autoPay = false;
        this.pay();
      }
    });
  },
  methods: {
    resolveImage,
    formatMoney,
    formatDateTime,
    async load() {
      try {
        this.order = await api.getOrder(this.id);
      } catch (e) {
        /* 已提示 */
      } finally {
        this.loading = false;
      }
    },
    async pay() {
      if (this.paying || this.order?.status !== 'pending') return;
      this.paying = true;
      uni.showLoading({ title: '支付处理中' });
      try {
        let payment;
        try {
          payment = await api.createPayment(this.id, { channel: getChannel() });
        } catch (e) {
          // 小程序里手机号登录的用户还没有 openid 时，先绑定微信再重新下单
          if (e.code !== 'WECHAT_OPENID_REQUIRED') throw e;
          await bindWechat();
          payment = await api.createPayment(this.id, { channel: getChannel() });
        }
        if (payment.alreadyPaid) {
          uni.hideLoading();
          await this.load();
          return;
        }
        if (payment.mode === 'mock') {
          await api.payOrder(this.id);
          uni.hideLoading();
          uni.showToast({ title: '支付成功', icon: 'success' });
          await this.load();
          setTimeout(() => uni.redirectTo({ url: '/pages/order/list?status=paid' }), 900);
          return;
        }
        if (payment.channel === 'h5') {
          let leaving = false;
          // #ifdef H5
          if (payment.h5Url) {
            window.location.href = payment.h5Url;
            leaving = true;
          }
          // #endif
          if (!leaving) throw new Error('当前端暂不支持此微信支付方式');
          return;
        }
        await this.invokeWechatPayment(payment);
        uni.hideLoading();
        uni.showToast({ title: '支付成功', icon: 'success' });
        const paid = await this.waitPaid();
        if (paid && paid.status !== 'pending') {
          setTimeout(() => uni.redirectTo({ url: '/pages/order/list?status=paid' }), 900);
        } else {
          uni.showToast({ title: '支付结果确认中，请稍后刷新订单', icon: 'none' });
        }
      } catch (e) {
        uni.hideLoading();
        if (e.message && !e.code) uni.showToast({ title: e.message, icon: 'none' });
      } finally {
        this.paying = false;
      }
    },
    invokeWechatPayment(payment) {
      return new Promise((resolve, reject) => {
        const fail = (err) => {
          const msg = String(err?.errMsg || '');
          reject(new Error(msg.includes('cancel') ? '已取消支付' : '微信支付失败，请重试'));
        };
        if (payment.channel === 'miniprogram') {
          uni.requestPayment({ provider: 'wxpay', ...payment.payParams, success: resolve, fail });
        } else if (payment.channel === 'app') {
          uni.requestPayment({ provider: 'wxpay', orderInfo: payment.appParams, success: resolve, fail });
        } else {
          reject(new Error('当前端暂不支持此微信支付方式'));
        }
      });
    },
    async waitPaid() {
      for (let i = 0; i < 6; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        try {
          const order = await api.getOrder(this.id);
          if (order.status !== 'pending') {
            this.order = order;
            return order;
          }
        } catch (e) {
          /* 继续等待回调 */
        }
      }
      await this.load();
      return this.order;
    },
    applyRefund() {
      this.refundReason = '';
      this.refundFormVisible = true;
    },
    closeRefundForm() {
      if (this.refundSubmitting) return;
      this.refundFormVisible = false;
    },
    async submitRefund() {
      if (this.refundSubmitting) return;
      const reason = String(this.refundReason || '').trim();
      if (reason.length < 2) {
        uni.showToast({ title: '请填写至少 2 个字的退款原因', icon: 'none' });
        return;
      }
      this.refundSubmitting = true;
      try {
        await api.requestRefund(this.id, reason);
        this.refundFormVisible = false;
        uni.showToast({ title: '退款申请已提交', icon: 'success' });
        await this.load();
      } catch (e) {
        /* 已提示 */
      } finally {
        this.refundSubmitting = false;
      }
    },
    withdrawRefund() {
      uni.showModal({
        title: '撤回退款申请',
        content: '确定撤回本次退款申请吗？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.withdrawRefund(this.id);
            uni.showToast({ title: '已撤回', icon: 'success' });
            await this.load();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    cancel() {
      uni.showModal({
        title: '取消订单',
        content: '取消后库存将自动返还，确定取消吗？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.cancelOrder(this.id, '用户主动取消');
            uni.showToast({ title: '已取消', icon: 'success' });
            this.load();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    complete() {
      uni.showModal({
        title: '确认收货',
        content: '确认已收到商品？',
        success: async (res) => {
          if (!res.confirm) return;
          try {
            await api.completeOrder(this.id);
            uni.showToast({ title: '已完成', icon: 'success' });
            this.load();
          } catch (e) {
            /* 已提示 */
          }
        },
      });
    },
    goProduct(id) {
      uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
    },
    goShopping() {
      uni.switchTab({ url: '/pages/goods/list' });
    },
  },
};
</script>

<style scoped>
.detail {
  padding-bottom: 170rpx;
}

.status-bar {
  padding: 44rpx 32rpx 52rpx;
}

.status-bar__text {
  font-size: 42rpx;
  font-weight: 800;
  color: #ffffff;
}

.status-bar__desc {
  margin-top: 10rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.86);
}

.card-title {
  font-size: 28rpx;
  font-weight: 700;
  color: #334155;
  margin-bottom: 16rpx;
}

.row {
  display: flex;
  padding: 10rpx 0;
  font-size: 26rpx;
}

.row__label {
  width: 150rpx;
  color: #8a94a6;
  flex-shrink: 0;
}

.row__value {
  flex: 1;
  color: #0f172a;
}

.row__value--wrap {
  line-height: 1.6;
}

.line {
  display: flex;
  align-items: center;
  padding: 14rpx 0;
}

.line__img {
  width: 128rpx;
  height: 128rpx;
  border-radius: 14rpx;
  background: #eef2f7;
  flex-shrink: 0;
}

.line__body {
  flex: 1;
  margin-left: 18rpx;
}

.line__name {
  font-size: 26rpx;
  font-weight: 600;
  line-height: 1.4;
}

.line__spec {
  margin-top: 6rpx;
  font-size: 22rpx;
  color: #94a3b8;
}

.line__right {
  text-align: right;
}

.line__price {
  display: block;
  font-size: 26rpx;
  font-weight: 600;
  color: #334155;
}

.line__qty {
  font-size: 22rpx;
  color: #94a3b8;
}

.money {
  margin-top: 16rpx;
  padding-top: 18rpx;
  border-top: 1rpx solid #f1f5f9;
}

.money__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10rpx 0;
  font-size: 26rpx;
  color: #475569;
}

.money__row--total {
  margin-top: 6rpx;
  font-weight: 700;
  color: #0f172a;
}

.money__total {
  font-size: 34rpx;
  color: #ef4444;
}

.notice {
  margin: 6rpx 32rpx 0;
  font-size: 22rpx;
  color: #b0b8c4;
}

.refund-failed {
  margin-top: 12rpx;
  font-size: 24rpx;
  color: #dc2626;
  line-height: 1.6;
}

.refund-mask {
  position: fixed;
  inset: 0;
  z-index: 99;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40rpx;
  background: rgba(15, 23, 42, 0.5);
}

.refund-panel {
  width: 100%;
  padding: 32rpx;
  border-radius: 24rpx;
  background: #ffffff;
  box-sizing: border-box;
}

.refund-panel__title {
  font-size: 32rpx;
  font-weight: 700;
  color: #0f172a;
}

.refund-panel__tip {
  margin-top: 12rpx;
  font-size: 24rpx;
  line-height: 1.6;
  color: #64748b;
}

.refund-panel__input {
  width: 100%;
  height: 180rpx;
  margin-top: 20rpx;
  padding: 18rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  font-size: 26rpx;
  box-sizing: border-box;
}

.refund-panel__actions {
  display: flex;
  justify-content: flex-end;
  gap: 16rpx;
  margin-top: 24rpx;
}

.refund-panel__btn {
  height: 72rpx;
  line-height: 72rpx;
  padding: 0 28rpx;
  border-radius: 36rpx;
  font-size: 26rpx;
  color: #64748b;
  background: #f1f5f9;
}

.refund-panel__btn--primary {
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}

.refund-panel__btn--disabled {
  opacity: 0.6;
}

.bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 12rpx;
  padding: 18rpx 24rpx calc(18rpx + env(safe-area-inset-bottom));
  background: #ffffff;
  box-shadow: 0 -6rpx 24rpx rgba(15, 23, 42, 0.07);
}

.btn {
  padding: 0 44rpx;
  height: 80rpx;
  line-height: 78rpx;
  border-radius: 40rpx;
  font-size: 28rpx;
  font-weight: 600;
  background: #ffffff;
}

.btn::after {
  border: none;
}

.btn--ghost {
  color: #64748b;
  border: 1rpx solid #e2e8f0;
}

.btn--primary {
  color: #ffffff;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
}
</style>
