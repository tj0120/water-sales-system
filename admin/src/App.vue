<template>
  <div v-if="isLoginPage" class="login-shell">
    <router-view />
  </div>

  <div v-else class="shell">
    <aside class="sidebar">
      <div class="brand">
        <span class="brand__logo">💧</span>
        <div>
          <div class="brand__name">清泉功能水</div>
          <div class="brand__sub">运营管理后台</div>
        </div>
      </div>

      <nav class="nav">
        <router-link
          v-for="item in menus"
          :key="item.path"
          :to="item.path"
          class="nav__item"
          :class="{ 'nav__item--active': $route.path === item.path }"
        >
          <span class="nav__icon">{{ item.icon }}</span>
          <span>{{ item.label }}</span>
        </router-link>
      </nav>

      <div class="sidebar__foot">
        <a href="/" target="_blank" class="sidebar__link">↗ 查看前台商城</a>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <h1 class="topbar__title">{{ $route.meta.title || '' }}</h1>
        <div class="topbar__right">
          <span class="topbar__user">{{ userName }}</span>
          <button class="btn btn--sm" @click="logout">退出</button>
        </div>
      </header>

      <div class="content">
        <router-view />
      </div>
    </main>
  </div>

  <transition name="fade">
    <div v-if="toast.text" class="toast" :class="{ 'toast--error': toast.error }">{{ toast.text }}</div>
  </transition>
</template>

<script>
import { reactive, computed, ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { adminApi, setToken } from './api.js';
import { toast } from './toast.js';

export default {
  setup() {
    const route = useRoute();
    const router = useRouter();
    const userName = ref(localStorage.getItem('admin_name') || '管理员');

    const menus = [
      { path: '/', label: '数据看板', icon: '▦' },
      { path: '/products', label: '商品管理', icon: '□' },
      { path: '/orders', label: '订单管理', icon: '≡' },
      { path: '/subscriptions', label: '订阅管理', icon: '↻' },
      { path: '/users', label: '用户管理', icon: '◎' },
    ];

    const isLoginPage = computed(() => route.path === '/login');

    function logout() {
      setToken('');
      localStorage.removeItem('admin_name');
      router.push('/login');
    }

    return { menus, isLoginPage, userName, logout, toast };
  },
};
</script>

<style scoped>
.shell {
  display: flex;
  min-height: 100vh;
}

.sidebar {
  width: 216px;
  flex-shrink: 0;
  background: #0f172a;
  color: #e2e8f0;
  display: flex;
  flex-direction: column;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 20px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.brand__logo {
  font-size: 24px;
}

.brand__name {
  font-size: 15px;
  font-weight: 700;
  color: #fff;
}

.brand__sub {
  margin-top: 2px;
  font-size: 11px;
  color: #94a3b8;
}

.nav {
  flex: 1;
  padding: 12px 10px;
}

.nav__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 14px;
  margin-bottom: 4px;
  border-radius: 7px;
  color: #cbd5e1;
  font-size: 13.5px;
  transition: background 0.15s;
}

.nav__item:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
}

.nav__item--active {
  background: #0284c7;
  color: #fff;
  font-weight: 600;
}

.nav__icon {
  width: 16px;
  text-align: center;
  opacity: 0.9;
}

.sidebar__foot {
  padding: 16px 18px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.sidebar__link {
  font-size: 12px;
  color: #7dd3fc;
}

.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 28px;
  height: 60px;
  background: #fff;
  border-bottom: 1px solid var(--border);
}

.topbar__title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.topbar__right {
  display: flex;
  align-items: center;
  gap: 14px;
}

.topbar__user {
  font-size: 13px;
  color: var(--muted);
}

.content {
  flex: 1;
  padding: 24px 28px 48px;
}

.login-shell {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(150deg, #0f172a 0%, #1e3a5f 100%);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>