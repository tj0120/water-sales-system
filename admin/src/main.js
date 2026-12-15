import { createApp } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import App from './App.vue';
import './style.css';
import { getToken } from './api.js';

import LoginView from './views/Login.vue';
import DashboardView from './views/Dashboard.vue';
import ProductsView from './views/Products.vue';
import OrdersView from './views/Orders.vue';
import SubscriptionsView from './views/Subscriptions.vue';
import UsersView from './views/Users.vue';

const routes = [
  { path: '/login', component: LoginView, meta: { public: true } },
  { path: '/', component: DashboardView, meta: { title: '数据看板' } },
  { path: '/products', component: ProductsView, meta: { title: '商品管理' } },
  { path: '/orders', component: OrdersView, meta: { title: '订单管理' } },
  { path: '/subscriptions', component: SubscriptionsView, meta: { title: '订阅管理' } },
  { path: '/users', component: UsersView, meta: { title: '用户管理' } },
];

const router = createRouter({ history: createWebHashHistory(), routes });

router.beforeEach((to) => {
  if (to.meta.public) return true;
  if (!getToken()) return { path: '/login' };
  return true;
});

createApp(App).use(router).mount('#app');