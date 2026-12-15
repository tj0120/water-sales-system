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
            <th style="width: 170px">角色</th>
            <th style="width: 100px">来源渠道</th>
            <th style="width: 90px">订单数</th>
            <th style="width: 110px">累计消费</th>
            <th style="width: 90px">订阅</th>
            <th style="width: 90px">状态</th>
            <th style="width: 210px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in list" :key="u.id">
            <td>{{ u.id }}</td>
            <td>{{ u.phone }}</td>
            <td>{{ u.nickname }}</td>
            <td>
              <span class="tag" :class="u.role === 'admin' ? '' : 'tag--muted'">
                {{ roleLabel(u.role) }}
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
              <div class="actions">
                <select
                  class="select select--sm"
                  :value="u.role"
                  :disabled="!isAdmin || u.id === currentUserId"
                  @change="changeRole(u, $event.target.value)"
                >
                  <option v-for="r in roles" :key="r.value" :value="r.value">{{ r.label }}</option>
                </select>
                <button
                  class="btn btn--sm"
                  :class="{ 'btn--danger': u.status === 'active' }"
                  :disabled="!isAdmin || u.id === currentUserId"
                  @click="toggle(u)"
                >
                  {{ u.status === 'active' ? '停用' : '启用' }}
                </button>
              </div>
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
import { getAdminRole, roleLabel } from '../permissions.js';

export default {
  setup() {
    const list = ref([]);
    const total = ref(0);
    const page = ref(1);
    const pageSize = 10;
    const keyword = ref('');
    const isAdmin = getAdminRole() === 'admin';
    const currentUserId = Number(localStorage.getItem('admin_user_id') || 0);
    const roles = [
      { value: 'customer', label: '顾客' },
      { value: 'operator', label: '运营' },
      { value: 'viewer', label: '只读审计' },
      { value: 'admin', label: '管理员' },
    ];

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

    async function changeRole(u, role) {
      if (role === u.role) return;
      if (!window.confirm(`确定将「${u.nickname || u.phone}」的角色调整为${roleLabel(role)}？`)) {
        await load();
        return;
      }
      try {
        await adminApi.setUserRole(u.id, role);
        showToast('角色已更新');
        load();
      } catch (e) {
        showError(e);
        load();
      }
    }

    const channelText = (c) =>
      ({ app: '手机 App', miniprogram: '微信小程序', h5: '公众号 H5', web: '网页端' }[c] || c);

    onMounted(load);

    return {
      list, total, page, keyword, totalPages, load, reload, goPage, toggle, changeRole,
      channelText, yuan, roleLabel, roles, isAdmin, currentUserId,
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

.price {
  color: #ef4444;
  font-weight: 700;
}

.actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.select--sm {
  height: 28px;
  padding: 0 4px;
  font-size: 12px;
}
</style>
