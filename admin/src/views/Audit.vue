<template>
  <div>
    <div class="toolbar">
      <input v-model="keyword" class="input" placeholder="操作人 / 对象 ID / 详情" style="width: 220px" @keyup.enter="reload" />
      <select v-model="action" class="select" @change="reload">
        <option value="">全部操作</option>
        <option v-for="a in actions" :key="a.value" :value="a.value">{{ a.label }}</option>
      </select>
      <button class="btn" @click="reload">查询</button>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width: 160px">时间</th>
            <th style="width: 130px">操作人</th>
            <th style="width: 150px">操作</th>
            <th style="width: 170px">对象</th>
            <th>详情</th>
            <th style="width: 120px">IP</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="log in list" :key="log.id">
            <td class="muted-sm">{{ log.createdAt }}</td>
            <td>
              <div>{{ log.actorName || '-' }}</div>
              <div class="muted-sm">{{ roleLabel(log.actorRole) }}</div>
            </td>
            <td><span class="tag">{{ actionLabel(log.action) }}</span></td>
            <td class="mono">{{ log.targetType }} #{{ log.targetId || '-' }}</td>
            <td><code class="detail">{{ JSON.stringify(log.detail) }}</code></td>
            <td class="muted-sm">{{ log.ip || '-' }}</td>
          </tr>
          <tr v-if="!list.length">
            <td colspan="6" class="empty">暂无审计记录</td>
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
  </div>
</template>

<script>
import { ref, computed, onMounted } from 'vue';
import { adminApi } from '../api.js';
import { showError } from '../toast.js';
import { roleLabel } from '../permissions.js';

const ACTIONS = [
  { value: 'product.create', label: '新建商品' },
  { value: 'product.update', label: '编辑商品' },
  { value: 'product.stock_adjust', label: '库存调整' },
  { value: 'product.off_shelf', label: '商品下架' },
  { value: 'order.ship', label: '订单发货' },
  { value: 'order.refund_approve', label: '同意退款' },
  { value: 'order.refund_retry', label: '重试退款' },
  { value: 'order.refund_reject', label: '驳回退款' },
  { value: 'order.expire_scan', label: '超时关单扫描' },
  { value: 'user.status', label: '账号状态' },
  { value: 'user.role_change', label: '角色调整' },
  { value: 'upload.image', label: '上传图片' },
  { value: 'subscription.run_batch', label: '订阅跑批' },
];

export default {
  setup() {
    const list = ref([]);
    const total = ref(0);
    const page = ref(1);
    const pageSize = 20;
    const keyword = ref('');
    const action = ref('');
    const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

    async function load() {
      try {
        const data = await adminApi.auditLogs({
          page: page.value,
          pageSize,
          keyword: keyword.value,
          action: action.value,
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

    const actionLabel = (value) => ACTIONS.find((a) => a.value === value)?.label || value;
    onMounted(load);

    return { list, total, page, keyword, action, actions: ACTIONS, totalPages, reload, goPage, actionLabel, roleLabel };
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

.muted-sm {
  font-size: 12px;
  color: var(--muted);
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.detail {
  display: block;
  max-width: 460px;
  white-space: pre-wrap;
  word-break: break-all;
  color: #475569;
  font-size: 11.5px;
  line-height: 1.5;
}
</style>
