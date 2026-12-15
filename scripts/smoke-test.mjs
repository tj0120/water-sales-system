#!/usr/bin/env node
/**
 * 端到端冒烟测试：覆盖注册登录、下单支付、库存扣减回补、
 * 订阅生成订单、权限隔离与多端渠道统计。
 *
 * 运行：node scripts/smoke-test.mjs [baseUrl]
 */
const BASE = process.argv[2] || 'http://localhost:3100';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, body: json };
}

function randPhone() {
  // 使用 199 号段，降低与已有数据冲突的概率
  return `199${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
}

async function main() {
  console.log(`\n=== 功能水销售系统 冒烟测试 @ ${BASE} ===\n`);

  // 1. 健康检查
  const health = await call('/api/health');
  check('健康检查接口可用', health.status === 200 && health.body?.data?.status === 'up');

  // 2. 商品与分类
  const home = await call('/api/home');
  check('首页聚合接口返回分类', (home.body?.data?.categories || []).length > 0);
  check('首页返回热销商品', (home.body?.data?.hotProducts || []).length > 0);
  check('首页返回订阅推荐', (home.body?.data?.subscriptionPlans || []).length > 0);

  const products = await call('/api/products?pageSize=5');
  check('商品列表分页正常', products.body?.data?.list?.length > 0 && typeof products.body.data.total === 'number');

  const detail = await call(`/api/products/${products.body.data.list[0].id}`);
  check('商品详情可查询', detail.status === 200 && detail.body?.data?.id === products.body.data.list[0].id);

  const notFound = await call('/api/products/999999');
  check('不存在的商品返回 404', notFound.status === 404);

  // 3. 注册与登录
  const phone = randPhone();
  const password = 'test123456';
  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: { phone, password, nickname: '测试用户', channel: 'miniprogram' },
  });
  check('手机号注册成功', reg.status === 200 && Boolean(reg.body?.data?.token));
  check('注册渠道被正确记录', reg.body?.data?.user?.channel === 'miniprogram');

  const dupReg = await call('/api/auth/register', { method: 'POST', body: { phone, password } });
  check('重复手机号注册被拒绝', dupReg.status === 409);

  const badLogin = await call('/api/auth/login', {
    method: 'POST',
    body: { phone, password: 'wrong-pass' },
  });
  check('错误密码登录被拒绝', badLogin.status === 401);

  const login = await call('/api/auth/login', { method: 'POST', body: { phone, password } });
  const token = login.body?.data?.token;
  check('正确密码登录成功', login.status === 200 && Boolean(token));

  const me = await call('/api/auth/me', { token });
  check('令牌可获取当前用户', me.body?.data?.phone === phone);

  const noAuth = await call('/api/cart');
  check('未登录访问购物车返回 401', noAuth.status === 401);

  // 4. 地址
  const addr = await call('/api/addresses', {
    method: 'POST',
    token,
    body: {
      receiver: '测试收货人',
      phone,
      province: '广东省',
      city: '深圳市',
      district: '南山区',
      detail: '测试路 1 号 101 室',
    },
  });
  check('新增地址成功', addr.status === 200 && Boolean(addr.body?.data?.id));
  const addressId = addr.body?.data?.id;
  check('首个地址自动设为默认', addr.body?.data?.isDefault === true);

  // 5. 购物车与库存
  const targetProduct = products.body.data.list.find((p) => p.stock > 5) || products.body.data.list[0];
  const stockBefore = targetProduct.stock;

  const addCart = await call('/api/cart', {
    method: 'POST',
    token,
    body: { productId: targetProduct.id, quantity: 2 },
  });
  check('加入购物车成功', addCart.status === 200 && addCart.body?.data?.totalQuantity === 2);

  const overStock = await call('/api/cart', {
    method: 'POST',
    token,
    body: { productId: targetProduct.id, quantity: 99999 },
  });
  check('超出库存加购被拒绝', overStock.status === 400);

  const preview = await call('/api/orders/preview', { token });
  check('结算预览金额正确', preview.body?.data?.payAmount === targetProduct.price * 2);

  // 6. 下单与支付
  const order = await call('/api/orders', {
    method: 'POST',
    token,
    body: { addressId, fromCart: true, remark: '冒烟测试订单' },
  });
  check('从购物车下单成功', order.status === 200 && Boolean(order.body?.data?.orderId));
  const orderId = order.body?.data?.orderId;

  const cartAfter = await call('/api/cart', { token });
  check('下单后购物车被清空', cartAfter.body?.data?.count === 0);

  const stockAfterOrder = (await call(`/api/products/${targetProduct.id}`)).body?.data?.stock;
  check(
    '下单后库存正确扣减',
    stockAfterOrder === stockBefore - 2,
    `期望 ${stockBefore - 2}，实际 ${stockAfterOrder}`,
  );

  const pay = await call(`/api/orders/${orderId}/pay`, { method: 'POST', token });
  check('订单支付成功', pay.body?.data?.status === 'paid');

  const payAgain = await call(`/api/orders/${orderId}/pay`, { method: 'POST', token });
  check('重复支付幂等（不重复扣款）', payAgain.body?.data?.alreadyPaid === true);

  const stockAfterPay = (await call(`/api/products/${targetProduct.id}`)).body?.data?.stock;
  check('重复支付不会重复扣库存', stockAfterPay === stockBefore - 2);

  // 7. 订单列表与取消
  const orders = await call('/api/orders?status=paid', { token });
  check('按状态筛选订单正常', (orders.body?.data?.list || []).some((o) => o.id === orderId));

  const cancel = await call(`/api/orders/${orderId}/cancel`, {
    method: 'POST',
    token,
    body: { reason: '冒烟测试取消' },
  });
  check('已支付订单可取消', cancel.body?.data?.status === 'cancelled');

  const stockAfterCancel = (await call(`/api/products/${targetProduct.id}`)).body?.data?.stock;
  check(
    '取消订单后库存回补',
    stockAfterCancel === stockBefore,
    `期望 ${stockBefore}，实际 ${stockAfterCancel}`,
  );

  const cancelShipped = await call(`/api/orders/${orderId}/complete`, { method: 'POST', token });
  check('已取消订单不能确认收货', cancelShipped.status === 400);

  // 8. 订阅
  const plans = await call('/api/subscriptions/plans');
  check('订阅方案接口返回周期选项', (plans.body?.data?.cycles || []).length === 3);
  const subProduct = plans.body.data.products[0];
  check('订阅方案返回可订阅商品', Boolean(subProduct));

  const sub = await call('/api/subscriptions', {
    method: 'POST',
    token,
    body: { productId: subProduct.id, quantity: 1, cycle: 'weekly', addressId },
  });
  check('创建订阅成功', sub.status === 200 && sub.body?.data?.status === 'active');
  const subId = sub.body?.data?.id;

  const badCycle = await call('/api/subscriptions', {
    method: 'POST',
    token,
    body: { productId: subProduct.id, quantity: 1, cycle: 'hourly', addressId },
  });
  check('非法订阅周期被拒绝', badCycle.status === 400);

  const subStockBefore = (await call(`/api/products/${subProduct.id}`)).body?.data?.stock;
  const deliver = await call(`/api/subscriptions/${subId}/deliver-now`, { method: 'POST', token });
  check('订阅立即配送生成订单', deliver.status === 200 && Boolean(deliver.body?.data?.orderId));
  check('订阅订单类型标记正确', deliver.body?.data?.orderNo?.startsWith('S'));

  const subStockAfter = (await call(`/api/products/${subProduct.id}`)).body?.data?.stock;
  check('订阅配送扣减库存', subStockAfter === subStockBefore - 1);

  const subs = await call('/api/subscriptions', { token });
  check('订阅列表返回下次配送日期', Boolean(subs.body?.data?.[0]?.nextRunDate));
  check('订阅累计配送次数递增', subs.body?.data?.[0]?.deliveredCount === 1);

  const pause = await call(`/api/subscriptions/${subId}/pause`, { method: 'POST', token });
  check('订阅可暂停', pause.body?.data?.status === 'paused');

  const deliverPaused = await call(`/api/subscriptions/${subId}/deliver-now`, { method: 'POST', token });
  check('暂停的订阅不能立即配送', deliverPaused.status === 409);

  const resume = await call(`/api/subscriptions/${subId}/resume`, { method: 'POST', token });
  check('订阅可恢复', resume.body?.data?.status === 'active');

  const cancelSub = await call(`/api/subscriptions/${subId}/cancel`, { method: 'POST', token });
  check('订阅可取消', cancelSub.body?.data?.status === 'cancelled');

  // 9. 权限隔离
  const adminDenied = await call('/api/admin/dashboard', { token });
  check('普通用户访问后台被拒绝', adminDenied.status === 403);

  const adminLogin = await call('/api/auth/login', {
    method: 'POST',
    body: { phone: '13800000000', password: 'admin123' },
  });
  const adminToken = adminLogin.body?.data?.token;
  check('管理员账号可登录', Boolean(adminToken));

  const dash = await call('/api/admin/dashboard', { token: adminToken });
  check('管理员可访问数据看板', dash.status === 200 && typeof dash.body?.data?.gmv === 'number');

  const adminProducts = await call('/api/admin/products?pageSize=5', { token: adminToken });
  check('管理员可查看商品列表', adminProducts.body?.data?.list?.length > 0);

  const createProd = await call('/api/admin/products', {
    method: 'POST',
    token: adminToken,
    body: {
      categoryId: adminProducts.body.data.list[0].categoryId,
      name: '冒烟测试商品',
      price: 1999,
      stock: 10,
      spec: '测试规格',
      subscribable: true,
    },
  });
  check('管理员可新建商品', createProd.status === 200 && createProd.body?.data?.id > 0);
  const newProdId = createProd.body?.data?.id;

  const adjust = await call(`/api/admin/products/${newProdId}/stock`, {
    method: 'POST',
    token: adminToken,
    body: { change: 50 },
  });
  check('管理员可调整库存', adjust.body?.data?.stock === 60);

  const badAdjust = await call(`/api/admin/products/${newProdId}/stock`, {
    method: 'POST',
    token: adminToken,
    body: { change: -9999 },
  });
  check('库存不能调成负数', badAdjust.status === 400);

  await call(`/api/admin/products/${newProdId}`, { method: 'DELETE', token: adminToken });
  const offShelf = await call(`/api/products/${newProdId}`);
  check('下架后前台仍可查但状态为 off', offShelf.body?.data?.status === 'off');

  const offProducts = await call('/api/products?pageSize=50');
  check(
    '下架商品不出现在前台列表',
    !(offProducts.body?.data?.list || []).some((p) => p.id === newProdId),
  );

  // 10. 订阅跑批
  const job = await call('/api/jobs/run-subscriptions', { method: 'POST', token: adminToken, body: {} });
  check('订阅跑批接口可用', job.status === 200 && typeof job.body?.data?.total === 'number');

  // 11. 安全：伪造令牌
  const fake = await call('/api/auth/me', { token: 'eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOjEsImV4cCI6OTk5OTk5OTk5OX0.fake' });
  check('伪造令牌被拒绝', fake.status === 401);

  const tampered = await call('/api/auth/me', { token: `${token}x` });
  check('篡改令牌被拒绝', tampered.status === 401);

  // 汇总
  console.log(`\n=== 结果：通过 ${passed}，失败 ${failed} ===`);
  if (failed > 0) {
    console.log('失败项：');
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exit(1);
  }
  console.log('全部测试通过 ✓\n');
}

main().catch((err) => {
  console.error('\n测试执行异常:', err.message);
  process.exit(1);
});