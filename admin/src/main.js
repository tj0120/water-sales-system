import { createApp } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import App from './App.vue';
import './style.css';
import { getToken } from './api.js';
import { hasPermission, getAdminRole } from './permissions.js';

import LoginView from './views/Login.vue';
import DashboardView from './views/Dashboard.vue';
import ProductsView from './views/Products.vue';
import OrdersView from './views/Orders.vue';
import SubscriptionsView from './views/Subscriptions.vue';
import UsersView from './views/Users.vue';
import AuditView from './views/Audit.vue';

const routes = [
  { path: '/login', component: LoginView, meta: { public: true } },
  { path: '/', component: DashboardView, meta: { title: '数据看板', permission: 'dashboard:read' } },
  { path: '/products', component: ProductsView, meta: { title: '商品管理', permission: 'products:read' } },
  { path: '/orders', component: OrdersView, meta: { title: '订单管理', permission: 'orders:read' } },
  { path: '/subscriptions', component: SubscriptionsView, meta: { title: '订阅管理', permission: 'subscriptions:read' } },
  { path: '/users', component: UsersView, meta: { title: '用户管理', permission: 'users:read' } },
  { path: '/audit', component: AuditView, meta: { title: '操作审计', permission: 'audit:read' } },
];

const router = createRouter({ history: createWebHashHistory(), routes });

router.beforeEach((to) => {
  if (to.meta.public) return true;
  if (!getToken()) return { path: '/login' };
  // 旧会话可能还没存角色，先放行让 App.vue 拉取 /auth/me 后再校正；
  // 角色存在但无权限时直接回看板，避免越权页面发起请求。
  if (to.meta.permission && getAdminRole() && !hasPermission(to.meta.permission)) return { path: '/' };
  return true;
});

createApp(App).use(router).mount('#app');
