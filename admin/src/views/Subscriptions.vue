<template>
  <div>
    <div class="toolbar">
      <select v-model="status" class="select" @change="reload">
        <option value="all">全部状态</option>
        <option value="active">进行中</option>
        <option value="paused">已暂停</option>
        <option value="cancelled">已取消</option>
      </select>
      <button class="btn" @click="reload">查询</button>
      <div style="flex: 1"></div>
      <button v-if="canWrite" class="btn btn--primary" :disabled="running" @click="runJob">
        {{ running ? '执行中…' : '手动执行订阅跑批' }}
      </button>
    </div>

    <p class="hint">
      订阅订单由系统每日自动生成（服务启动时也会检查一次）。手动执行用于演示或补偿漏跑。
    </p>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width: 60px">ID</th>
            <th style="width: 140px">用户</th>
            <th>商品</th>
            <th style="width: 80px">数量</th>
            <th style="width: 100px">周期</th>
            <th style="width: 120px">下次配送</th>
            <th style="width: 90px">已配送</th>
            <th style="width: 90px">状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in list" :key="s.id">
            <td>{{ s.id }}</td>
            <td>
              <div>{{ s.userNickname }}</div>
              <div class="muted-sm">{{ s.userPhone }}</div>
            </td>
            <td>{{ s.productName }}</td>
            <td>{{ s.quantity }}</td>
            <td>{{ cycleText(s.cycle) }}</td>
            <td>{{ s.nextRunDate }}</td>
            <td>{{ s.deliveredCount }} 次</td>
            <td>
              <span class="tag" :class="statusClass(s.status)">{{ statusText(s.status) }}</span>
            </td>
          </tr>
          <tr v-if="!list.length">
            <td colspan="8" class="empty">暂无订阅</td>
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
import { showToast, showError } from '../toast.js';
import { hasPermission } from '../permissions.js';

export default {
  setup() {
    const list = ref([]);
    const total = ref(0);
    const page = ref(1);
    const pageSize = 10;
    const status = ref('all');
    const running = ref(false);
    const canWrite = hasPermission('subscriptions:write');

    const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

    async function load() {
      try {
        const data = await adminApi.subscriptions({ page: page.value, pageSize, status: status.value });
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

    async function runJob() {
      running.value = true;
      try {
        const result = await adminApi.runSubscriptions();
        showToast(`跑批完成：到期 ${result.total}，生成订单 ${result.created}，失败 ${result.failed}`);
        load();
      } catch (e) {
        showError(e);
      } finally {
        running.value = false;
      }
    }

    const cycleText = (c) => ({ weekly: '每周', biweekly: '每两周', monthly: '每月' }[c] || c);
    const statusText = (s) => ({ active: '进行中', paused: '已暂停', cancelled: '已取消' }[s] || s);
    const statusClass = (s) => ({ active: 'tag--success', paused: 'tag--warn', cancelled: 'tag--muted' }[s] || '');

    onMounted(load);

    return { list, total, page, status, running, canWrite, totalPages, load, reload, goPage, runJob, cycleText, statusText, statusClass };
  },
};
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.hint {
  margin: 0 0 16px;
  font-size: 12.5px;
  color: var(--muted);
}

.muted-sm {
  font-size: 12px;
  color: var(--muted);
}
</style>
