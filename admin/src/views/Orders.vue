<template>
  <div>
    <div class="toolbar">
      <input v-model="keyword" class="input" placeholder="订单号 / 收货人 / 手机号" style="width: 240px" @keyup.enter="reload" />
      <select v-model="status" class="select" @change="reload">
        <option value="all">全部状态</option>
        <option value="pending">待支付</option>
        <option value="paid">待发货</option>
        <option value="shipped">待收货</option>
        <option value="completed">已完成</option>
        <option value="cancelled">已取消</option>
      </select>
      <select v-model="orderType" class="select" @change="reload">
        <option value="">全部类型</option>
        <option value="normal">普通订单</option>
        <option value="subscription">订阅配送</option>
      </select>
      <select v-model="refundStatus" class="select" @change="reload">
        <option value="">全部退款状态</option>
        <option value="requested">退款待审核</option>
        <option value="processing">退款处理中</option>
        <option value="refunded">已退款</option>
        <option value="rejected">退款被驳回</option>
        <option value="failed">退款失败</option>
      </select>
      <button class="btn" @click="reload">查询</button>
      <div style="flex: 1"></div>
      <button v-if="canWrite" class="btn" :disabled="expiring" @click="expireOrders">
        {{ expiring ? '扫描中…' : '关闭超时未付订单' }}
      </button>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width: 180px">订单号</th>
            <th style="width: 110px">用户</th>
            <th>商品</th>
            <th style="width: 150px">收货人</th>
            <th style="width: 100px">实付</th>
            <th style="width: 90px">状态</th>
            <th style="width: 100px">退款</th>
            <th style="width: 150px">下单时间</th>
            <th style="width: 250px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in list" :key="o.id">
            <td>
              <div class="order-no">{{ o.orderNo }}</div>
              <div v-if="o.orderType === 'subscription'" class="tag tag--muted" style="margin-top: 4px">订阅</div>
            </td>
            <td>{{ o.userNickname }}</td>
            <td>
              <div v-for="(it, i) in o.items" :key="i" class="item-line">
                {{ it.name }} <span class="item-qty">×{{ it.quantity }}</span>
              </div>
            </td>
            <td>
              <div>{{ o.receiver }}</div>
              <div class="muted-sm">{{ o.receiverPhone }}</div>
            </td>
            <td class="price">¥{{ yuan(o.payAmount) }}</td>
            <td>
              <span class="tag" :class="statusClass(o.status)">{{ o.statusText || statusText(o.status) }}</span>
            </td>
            <td>
              <span v-if="o.refundStatus" class="tag" :class="refundClass(o.refundStatus)">{{ refundText(o.refundStatus) }}</span>
              <span v-else class="muted-sm">—</span>
            </td>
            <td class="muted-sm">{{ o.createdAt }}</td>
            <td>
              <div class="ops">
                <button v-if="canWrite && o.status === 'paid' && !['requested', 'processing', 'failed'].includes(o.refundStatus)" class="btn btn--sm btn--primary" @click="ship(o)">发货</button>
                <button v-if="canWrite && o.refundStatus === 'requested'" class="btn btn--sm btn--primary" @click="approveRefund(o)">同意退款</button>
                <button v-if="canWrite && ['processing', 'failed'].includes(o.refundStatus)" class="btn btn--sm" @click="retryRefund(o)">重试退款</button>
                <button v-if="canWrite && o.refundStatus === 'requested'" class="btn btn--sm btn--danger" @click="rejectRefund(o)">驳回</button>
                <button class="btn btn--sm" @click="view(o)">详情</button>
              </div>
            </td>
          </tr>
          <tr v-if="!list.length">
            <td colspan="9" class="empty">暂无订单</td>
          </tr>
        </tbody>
      </table>

      <div class="pager">
        <span>共 {{ total }} 条</span>
        <button class="btn btn--sm" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
        <span>{{ page }} / {{ totalPages }}</span>
        <button class="btn btn--sm" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
      </div>
    </div>

    <!-- 详情弹窗 -->
    <div v-if="current" class="modal-mask" @click.self="current = null">
      <div class="modal">
        <h3>订单详情</h3>
        <div class="kv"><span>订单号</span><b>{{ current.orderNo }}</b></div>
        <div class="kv"><span>状态</span><b>{{ statusText(current.status) }}</b></div>
        <div class="kv"><span>下单用户</span><b>{{ current.userNickname }}</b></div>
        <div class="kv"><span>收货人</span><b>{{ current.receiver }} {{ current.receiverPhone }}</b></div>
        <div class="kv"><span>收货地址</span><b>{{ current.addressText }}</b></div>
        <div class="kv"><span>下单渠道</span><b>{{ current.channel }}</b></div>
        <div class="kv"><span>订单备注</span><b>{{ current.remark || '-' }}</b></div>
        <div v-if="current.paidVia" class="kv"><span>支付方式</span><b>{{ current.paidVia === 'wechat' ? '微信支付' : '模拟支付' }}</b></div>
        <div v-if="current.transactionId" class="kv"><span>支付交易号</span><b>{{ current.transactionId }}</b></div>
        <div class="kv"><span>商品金额</span><b>¥{{ yuan(current.totalAmount) }}</b></div>
        <div class="kv"><span>配送费</span><b>¥{{ yuan(current.shippingFee) }}</b></div>
        <div class="kv"><span>实付金额</span><b style="color: #ef4444">¥{{ yuan(current.payAmount) }}</b></div>
        <div class="kv"><span>下单时间</span><b>{{ current.createdAt }}</b></div>
        <div v-if="current.payExpiresAt" class="kv"><span>支付截止</span><b>{{ current.payExpiresAt }}</b></div>
        <div v-if="current.cancelReason" class="kv"><span>取消原因</span><b>{{ current.cancelReason }}</b></div>
        <div v-if="current.refundStatus" class="kv">
          <span>退款状态</span>
          <b>
            {{ refundText(current.refundStatus) }}
            <template v-if="current.refundAmount"> · ¥{{ yuan(current.refundAmount) }}</template>
          </b>
        </div>
        <div v-if="current.refundReason" class="kv"><span>退款原因</span><b>{{ current.refundReason }}</b></div>
        <div v-if="current.refundRejectReason" class="kv"><span>驳回原因</span><b>{{ current.refundRejectReason }}</b></div>
        <div v-if="current.refundRequestedAt" class="kv"><span>申请时间</span><b>{{ current.refundRequestedAt }}</b></div>
        <div v-if="current.refundedAt" class="kv"><span>退款完成</span><b>{{ current.refundedAt }}</b></div>
        <div class="modal-actions">
          <button class="btn" @click="current = null">关闭</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, computed, onMounted } from 'vue';
import { adminApi, yuan } from '../api.js';
import { showToast, showError } from '../toast.js';
import { hasPermission } from '../permissions.js';

const STATUS_TEXT = {
  pending: '待支付',
  paid: '待发货',
  shipped: '待收货',
  completed: '已完成',
  cancelled: '已取消',
};

const STATUS_CLASS = {
  pending: 'tag--warn',
  paid: '',
  shipped: 'tag--muted',
  completed: 'tag--success',
  cancelled: 'tag--muted',
};

const REFUND_TEXT = {
  requested: '退款待审核',
  processing: '退款处理中',
  refunded: '已退款',
  rejected: '退款被驳回',
  failed: '退款失败',
};

const REFUND_CLASS = {
  requested: 'tag--warn',
  processing: '',
  refunded: 'tag--success',
  rejected: 'tag--danger',
  failed: 'tag--danger',
};

export default {
  setup() {
    const list = ref([]);
    const total = ref(0);
    const page = ref(1);
    const pageSize = 10;
    const keyword = ref('');
    const status = ref('all');
    const orderType = ref('');
    const refundStatus = ref('');
    const current = ref(null);
    const canWrite = computed(() => hasPermission('orders:write'));
    const expiring = ref(false);

    const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

    async function load() {
      try {
        const data = await adminApi.orders({
          page: page.value,
          pageSize,
          keyword: keyword.value,
          status: status.value,
          orderType: orderType.value,
          refundStatus: refundStatus.value,
        });
        list.value = data.list;
        total.value = data.total;
      } catch (e) {
        showError(e);
      }
    }

    function reload() {
      page.value = 1;
      load();
    }

    function goPage(p) {
      page.value = p;
      load();
    }

    function view(o) {
      current.value = o;
    }

    async function ship(o) {
      if (!window.confirm(`确认对订单 ${o.orderNo} 发货？`)) return;
      try {
        await adminApi.shipOrder(o.id);
        showToast('已标记发货');
        load();
      } catch (e) {
        showError(e);
      }
    }

    async function approveRefund(o) {
      if (!window.confirm(`确认同意订单 ${o.orderNo} 的退款申请？退款 ¥${yuan(o.refundAmount || o.payAmount)}`)) return;
      try {
        const result = await adminApi.approveRefund(o.id);
        showToast(result.refundStatus === 'processing' ? '已提交微信退款，等待退款结果' : '退款已完成');
        current.value = null;
        load();
      } catch (e) {
        showError(e);
        load();
      }
    }

    async function rejectRefund(o) {
      const reason = window.prompt('请输入驳回原因（用户可见）', '');
      if (reason === null) return;
      if (!reason.trim()) {
        showToast('请填写驳回原因', true);
        return;
      }
      try {
        await adminApi.rejectRefund(o.id, reason.trim());
        showToast('已驳回退款申请');
        current.value = null;
        load();
      } catch (e) {
        showError(e);
      }
    }

    async function retryRefund(o) {
      if (!window.confirm(`确认对订单 ${o.orderNo} 重试微信退款？同一退款单号不会重复退款。`)) return;
      try {
        const result = await adminApi.retryRefund(o.id);
        showToast(result.refundStatus === 'refunded' ? '退款已完成' : '已重新请求退款，等待结果');
        current.value = null;
        load();
      } catch (e) {
        showError(e);
        load();
      }
    }

    async function expireOrders() {
      expiring.value = true;
      try {
        const result = await adminApi.expireOrders();
        showToast(`已检查 ${result.checked} 笔超时订单，关闭 ${result.expired} 笔，失败 ${result.failed} 笔`);
        load();
      } catch (e) {
        showError(e);
      } finally {
        expiring.value = false;
      }
    }

    const statusText = (s) => STATUS_TEXT[s] || s;
    const statusClass = (s) => STATUS_CLASS[s] || '';
    const refundText = (s) => REFUND_TEXT[s] || s;
    const refundClass = (s) => REFUND_CLASS[s] || '';

    onMounted(load);

    return {
      list,
      total,
      page,
      keyword,
      status,
      orderType,
      refundStatus,
      current,
      canWrite,
      expiring,
      totalPages,
      load,
      reload,
      goPage,
      view,
      ship,
      approveRefund,
      retryRefund,
      rejectRefund,
      expireOrders,
      statusText,
      statusClass,
      refundText,
      refundClass,
      yuan,
    };
  },
};
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}

.order-no {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.item-line {
  font-size: 12.5px;
  line-height: 1.6;
}

.item-qty {
  color: var(--muted);
}

.muted-sm {
  font-size: 12px;
  color: var(--muted);
}

.price {
  color: #ef4444;
  font-weight: 700;
}

.ops {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.kv {
  display: flex;
  padding: 8px 0;
  font-size: 13px;
  border-bottom: 1px dashed #f1f5f9;
}

.kv span {
  width: 100px;
  color: var(--muted);
  flex-shrink: 0;
}

.kv b {
  font-weight: 600;
  word-break: break-all;
}
</style>
