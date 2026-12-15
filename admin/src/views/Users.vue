<template>
  <div>
    <div class="toolbar">
      <input v-model="keyword" class="input" placeholder="手机号 / 昵称" style="width: 220px" @keyup.enter="reload" />
      <button class="btn" @click="reload">查询</button>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width: 60px">ID</th>
            <th style="width: 130px">手机号</th>
            <th>昵称</th>
            <th style="width: 100px">角色</th>
            <th style="width: 100px">来源渠道</th>
            <th style="width: 90px">订单数</th>
            <th style="width: 110px">累计消费</th>
            <th style="width: 90px">订阅</th>
            <th style="width: 90px">状态</th>
            <th style="width: 100px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in list" :key="u.id">
            <td>{{ u.id }}</td>
            <td>{{ u.phone }}</td>
            <td>{{ u.nickname }}</td>
            <td>
              <span class="tag" :class="u.role === 'admin' ? '' : 'tag--muted'">
                {{ u.role === 'admin' ? '管理员' : '顾客' }}
              </span>
            </td>
            <td>{{ channelText(u.channel) }}</td>
            <td>{{ u.orderCount }}</td>
            <td class="price">¥{{ yuan(u.totalSpent) }}</td>
            <td>{{ u.activeSubscriptions }}</td>
            <td>
              <span class="tag" :class="u.status === 'active' ? 'tag--success' : 'tag--danger'">
                {{ u.status === 'active' ? '正常' : '已停用' }}
              </span>
            </td>
            <td>
              <button
                class="btn btn--sm"
                :class="{ 'btn--danger': u.status === 'active' }"
                :disabled="u.role === 'admin'"
                @click="toggle(u)"
              >
                {{ u.status === 'active' ? '停用' : '启用' }}
              </button>
            </td>
          </tr>
          <tr v-if="!list.length">
            <td colspan="10" class="empty">暂无用户</td>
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
import { adminApi, yuan } from '../api.js';
import { showToast, showError } from '../toast.js';

export default {
  setup() {
    const list = ref([]);
    const total = ref(0);
    const page = ref(1);
    const pageSize = 10;
    const keyword = ref('');

    const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

    async function load() {
      try {
        const data = await adminApi.users({ page: page.value, pageSize, keyword: keyword.value });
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

    async function toggle(u) {
      const next = u.status === 'active' ? 'disabled' : 'active';
      if (!window.confirm(`确定${next === 'active' ? '启用' : '停用'}用户「${u.nickname}」？`)) return;
      try {
        await adminApi.setUserStatus(u.id, next);
        showToast('状态已更新');
        load();
      } catch (e) {
        showError(e);
      }
    }

    const channelText = (c) =>
      ({ app: '手机 App', miniprogram: '微信小程序', h5: '公众号 H5', web: '网页端' }[c] || c);

    onMounted(load);

    return { list, total, page, keyword, totalPages, load, reload, goPage, toggle, channelText, yuan };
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

.price {
  color: #ef4444;
  font-weight: 700;
}
</style>