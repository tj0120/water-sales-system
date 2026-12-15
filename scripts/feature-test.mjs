#!/usr/bin/env node
/**
 * 新增能力端到端验证：短信验证码/密码重置、微信登录(mock)、微信支付参数入口、
 * 退款审核、库存幂等、后台角色权限、审计日志、图片上传。
 *
 * 运行：node scripts/feature-test.mjs [baseUrl]（默认 http://localhost:3100，需后端已启动）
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

async function call(path, { method = 'GET', body, token, headers: extra = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, body: json, text, headers: res.headers };
}

function randPhone() {
  return `198${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
}

async function register(phone, password = 'test123456', extra = {}) {
  const res = await call('/api/auth/register', {
    method: 'POST',
    body: { phone, password, nickname: '功能测试用户', ...extra },
  });
  if (res.status !== 200) throw new Error(`注册失败: ${res.status} ${res.text}`);
  return res.body.data;
}

async function login(phone, password) {
  const res = await call('/api/auth/login', { method: 'POST', body: { phone, password } });
  if (res.status !== 200) throw new Error(`登录失败: ${res.status} ${res.text}`);
  return res.body.data;
}

async function addAddress(token, phone) {
  const res = await call('/api/addresses', {
    method: 'POST',
    token,
    body: {
      receiver: '功能测试收货人',
      phone,
      province: '广东省',
      city: '深圳市',
      district: '南山区',
      detail: '测试路 88 号 808 室',
    },
  });
  if (res.status !== 200) throw new Error(`新建地址失败: ${res.text}`);
  return res.body.data;
}

async function createOrder(token, addressId, items) {
  const res = await call('/api/orders', {
    method: 'POST',
    token,
    body: { addressId, items },
  });
  if (res.status !== 200) throw new Error(`下单失败: ${res.status} ${res.text}`);
  return res.body.data;
}

async function adminCreateProduct(token, categoryId) {
  const res = await call('/api/admin/products', {
    method: 'POST',
    token,
    body: {
      categoryId,
      name: `功能测试商品-${Date.now()}`,
      subtitle: '自动化测试',
      spec: '1瓶',
      price: 1200,
      stock: 5,
      subscribable: true,
    },
  });
  if (res.status !== 200) throw new Error(`新建商品失败: ${res.text}`);
  return res.body.data;
}

async function main() {
  console.log(`\n=== 功能水销售系统 · 扩展能力测试 @ ${BASE} ===\n`);

  const health = await call('/api/health');
  check('健康检查返回扩展配置摘要', health.status === 200 && health.body?.data?.smsMode === 'mock');
  check('默认支付为 mock 模式', health.body?.data?.paymentMode === 'mock');

  const admin = await login('13800000000', 'admin123');
  const adminToken = admin.token;
  const adminProducts = await call('/api/admin/products?pageSize=20', { token: adminToken });
  check('管理员可读取后台商品列表', adminProducts.status === 200 && adminProducts.body.data.list.length > 0);
  const categoryId = adminProducts.body.data.list[0].categoryId;
  const product = adminProducts.body.data.list.find((p) => p.status === 'on' && p.stock > 10);
  if (!product) throw new Error('测试需要至少一个在售且库存充足的普通商品');
  const stockOrigin = product.stock;

  // ---------- 短信验证码 ----------
  console.log('\n[1] 短信验证码与密码找回');
  const smsPhone = randPhone();
  const sent = await call('/api/auth/send-code', {
    method: 'POST',
    body: { phone: smsPhone, purpose: 'register' },
  });
  const code = sent.body?.data?.debugCode;
  check('mock 模式发送注册验证码并返回调试验证码', sent.status === 200 && /^\d{6}$/.test(code || ''));
  const resend = await call('/api/auth/send-code', {
    method: 'POST',
    body: { phone: smsPhone, purpose: 'register' },
  });
  check('同手机号 60 秒内重复发码被限流', resend.status === 429 && Boolean(resend.headers.get('retry-after')));
  const registerWithCode = await call('/api/auth/register', {
    method: 'POST',
    body: { phone: smsPhone, password: 'test123456', code },
  });
  check('可用验证码完成注册（一次性消费）', registerWithCode.status === 200 && Boolean(registerWithCode.body?.data?.token));

  const resetPhone = randPhone();
  const resetUser = await register(resetPhone);
  const sendReset = await call('/api/auth/send-code', {
    method: 'POST',
    body: { phone: resetPhone, purpose: 'reset_password' },
  });
  const resetCode = sendReset.body?.data?.debugCode;
  const wrongReset = await call('/api/auth/reset-password', {
    method: 'POST',
    body: { phone: resetPhone, code: '000000', newPassword: 'newpass888' },
  });
  check('错误验证码不能重置密码', wrongReset.status === 400);
  const reset = await call('/api/auth/reset-password', {
    method: 'POST',
    body: { phone: resetPhone, code: resetCode, newPassword: 'newpass888' },
  });
  check('验证码可重置密码', reset.status === 200);
  const oldLogin = await call('/api/auth/login', {
    method: 'POST',
    body: { phone: resetPhone, password: 'test123456' },
  });
  check('重置后旧密码失效', oldLogin.status === 401);
  const newLogin = await call('/api/auth/login', {
    method: 'POST',
    body: { phone: resetPhone, password: 'newpass888' },
  });
  check('重置后新密码可登录', newLogin.status === 200);
  const oldTokenMe = await call('/api/auth/me', { token: resetUser.token });
  check('重置密码后旧令牌立即失效', oldTokenMe.status === 401);
  const reused = await call('/api/auth/reset-password', {
    method: 'POST',
    body: { phone: resetPhone, code: resetCode, newPassword: 'another888' },
  });
  check('验证码不可重复使用', reused.status === 400);

  const codePhone = randPhone();
  await register(codePhone);
  const sendLoginCode = await call('/api/auth/send-code', {
    method: 'POST',
    body: { phone: codePhone, purpose: 'login' },
  });
  const loginCode = sendLoginCode.body?.data?.debugCode;
  const codeLogin = await call('/api/auth/login-code', {
    method: 'POST',
    body: { phone: codePhone, code: loginCode },
  });
  check('验证码登录可用', codeLogin.status === 200 && Boolean(codeLogin.body?.data?.token));

  // ---------- 微信登录 mock 与绑定 ----------
  console.log('\n[2] 微信登录与绑定');
  const wxMockKey = `mock-seed-${Date.now()}`;
  const noCodeWx = await call('/api/auth/wechat', { method: 'POST', body: { channel: 'miniprogram' } });
  check('微信登录缺少 code 被拒绝', noCodeWx.status === 400);
  const wx1 = await call('/api/auth/wechat', {
    method: 'POST',
    body: { code: `code-a-${Date.now()}`, mockKey: wxMockKey, channel: 'miniprogram' },
  });
  const wx2 = await call('/api/auth/wechat', {
    method: 'POST',
    body: { code: `code-b-${Date.now()}`, mockKey: wxMockKey, channel: 'miniprogram' },
  });
  check('微信 mock 登录签发令牌', wx1.status === 200 && Boolean(wx1.body?.data?.token));
  check('同一 mockKey 稳定复用同一微信用户', wx1.body?.data?.user?.id === wx2.body?.data?.user?.id);
  check('微信登录响应不暴露 openid', !('openid' in (wx1.body?.data?.user || {})));
  const bind = await call('/api/auth/wechat/bind', {
    method: 'POST',
    token: codeLogin.body.data.token,
    body: { code: `bind-${Date.now()}`, mockKey: `bind-seed-${Date.now()}` },
  });
  check('已登录用户可绑定微信', bind.status === 200);
  const bindCodePhone = codePhone;

  // ---------- 前台用户、订单与退款 ----------
  console.log('\n[3] 订单退款与库存幂等');
  const userPhone = randPhone();
  const userReg = await register(userPhone);
  const token = userReg.token;
  const address = await addAddress(token, userPhone);

  const refundOrder = await createOrder(token, address.id, [{ productId: product.id, quantity: 1 }]);
  const payEntry = await call(`/api/orders/${refundOrder.orderId}/payment`, {
    method: 'POST',
    token,
    body: { channel: 'h5' },
  });
  check('mock 支付参数入口返回模拟收银台', payEntry.status === 200 && payEntry.body?.data?.mode === 'mock');
  const paid = await call(`/api/orders/${refundOrder.orderId}/pay`, { method: 'POST', token });
  check('订单可支付且记录支付渠道', paid.status === 200 && paid.body?.data?.status === 'paid');
  const paidDetail = await call(`/api/orders/${refundOrder.orderId}`, { token });
  check('订单详情包含支付/退款字段', paidDetail.body?.data?.paidVia === 'mock' && paidDetail.body?.data?.refundStatus === '');
  const stockAfterPaid = (await call(`/api/products/${product.id}`)).body.data.stock;
  const refundReq = await call(`/api/orders/${refundOrder.orderId}/refund`, {
    method: 'POST',
    token,
    body: { reason: '功能测试：不想要了' },
  });
  check('已支付订单可申请退款', refundReq.status === 200 && refundReq.body?.data?.refundStatus === 'requested');
  const reject = await call(`/api/admin/orders/${refundOrder.orderId}/refund/reject`, {
    method: 'POST',
    token: adminToken,
    body: { reason: '测试驳回' },
  });
  check('管理员可驳回退款', reject.status === 200 && reject.body?.data?.refundStatus === 'rejected');
  const stockAfterReject = (await call(`/api/products/${product.id}`)).body.data.stock;
  check('驳回退款不影响库存', stockAfterReject === stockAfterPaid);
  const refundReq2 = await call(`/api/orders/${refundOrder.orderId}/refund`, {
    method: 'POST',
    token,
    body: { reason: '功能测试：再次申请' },
  });
  check('被驳回后可重新申请退款', refundReq2.status === 200);
  const approve = await call(`/api/admin/orders/${refundOrder.orderId}/refund/approve`, {
    method: 'POST',
    token: adminToken,
  });
  check('管理员同意后退款完成（mock）', approve.status === 200 && approve.body?.data?.refundStatus === 'refunded');
  const refundedDetail = await call(`/api/orders/${refundOrder.orderId}`, { token });
  check(
    '退款完成订单关闭且显示已退款',
    refundedDetail.body?.data?.status === 'cancelled' &&
      refundedDetail.body?.data?.statusText === '已退款' &&
      Boolean(refundedDetail.body?.data?.refundedAt),
  );
  const stockAfterRefund = (await call(`/api/products/${product.id}`)).body.data.stock;
  check('退款成功后库存回补一次', stockAfterRefund === stockOrigin);
  const approveAgain = await call(`/api/admin/orders/${refundOrder.orderId}/refund/approve`, {
    method: 'POST',
    token: adminToken,
  });
  check('重复同意退款幂等', approveAgain.status === 200 && approveAgain.body?.data?.alreadyRefunded === true);
  const stockAfterApproveAgain = (await call(`/api/products/${product.id}`)).body.data.stock;
  check('重复退款不会重复回补库存', stockAfterApproveAgain === stockOrigin);

  const pendingOrder = await createOrder(token, address.id, [{ productId: product.id, quantity: 1 }]);
  const pendingRefund = await call(`/api/orders/${pendingOrder.orderId}/refund`, {
    method: 'POST',
    token,
    body: { reason: '待支付不应该能退款' },
  });
  check('待支付订单不能申请退款', pendingRefund.status === 400);
  const cancelPending = await call(`/api/orders/${pendingOrder.orderId}/cancel`, {
    method: 'POST',
    token,
    body: { reason: '测试取消' },
  });
  check('待支付订单可取消并回补库存', cancelPending.status === 200 && cancelPending.body?.data?.status === 'cancelled');

  const shipRefundOrder = await createOrder(token, address.id, [{ productId: product.id, quantity: 1 }]);
  await call(`/api/orders/${shipRefundOrder.orderId}/pay`, { method: 'POST', token });
  await call(`/api/admin/orders/${shipRefundOrder.orderId}/ship`, { method: 'POST', token: adminToken });
  const completeShip = await call(`/api/orders/${shipRefundOrder.orderId}/complete`, { method: 'POST', token });
  check('已发货订单可确认收货', completeShip.status === 200 && completeShip.body?.data?.status === 'completed');
  const afterRefundReq = await call(`/api/orders/${shipRefundOrder.orderId}/refund`, {
    method: 'POST',
    token,
    body: { reason: '已完成售后测试' },
  });
  const afterRefundApprove = await call(`/api/admin/orders/${shipRefundOrder.orderId}/refund/approve`, {
    method: 'POST',
    token: adminToken,
  });
  check(
    '已完成订单也可走退款审核',
    afterRefundReq.status === 200 && afterRefundApprove.status === 200 && afterRefundApprove.body?.data?.refundStatus === 'refunded',
  );
  const stockAfterCompletedRefund = (await call(`/api/products/${product.id}`)).body.data.stock;
  check('已完成订单退款后库存正确回补', stockAfterCompletedRefund === stockOrigin);

  // ---------- 后台角色、审计、上传、商品 ----------
  console.log('\n[4] 后台角色权限、审计、上传');
  const staffPhone = randPhone();
  await register(staffPhone);
  const userSearch = await call(`/api/admin/users?keyword=${staffPhone}`, { token: adminToken });
  const staffId = userSearch.body?.data?.list?.[0]?.id;
  check('管理员可按手机号查询后台候选用户', Boolean(staffId));
  const promote = await call(`/api/admin/users/${staffId}/role`, {
    method: 'POST',
    token: adminToken,
    body: { role: 'operator' },
  });
  check('管理员可授予运营角色', promote.status === 200 && promote.body?.data?.role === 'operator');
  const operator = await login(staffPhone, 'test123456');
  const opProducts = await call('/api/admin/products?pageSize=5', { token: operator.token });
  check('运营角色可读取商品', opProducts.status === 200);
  const opUsers = await call('/api/admin/users', { token: operator.token });
  check('运营角色不能查看用户管理', opUsers.status === 403);
  const opAudit = await call('/api/admin/audit-logs', { token: operator.token });
  check('运营角色不能查看审计日志', opAudit.status === 403);

  const toViewer = await call(`/api/admin/users/${staffId}/role`, {
    method: 'POST',
    token: adminToken,
    body: { role: 'viewer' },
  });
  check('管理员可调整只读审计角色', toViewer.status === 200);
  const viewerUsers = await call('/api/admin/users', { token: operator.token });
  check('viewer 角色可查看用户列表', viewerUsers.status === 200);
  const viewerWrite = await call(`/api/admin/products/${product.id}/stock`, {
    method: 'POST',
    token: operator.token,
    body: { change: 1 },
  });
  check('viewer 角色不能调整库存', viewerWrite.status === 403);
  const resetStaff = await call(`/api/admin/users/${staffId}/role`, {
    method: 'POST',
    token: adminToken,
    body: { role: 'customer' },
  });
  check('管理员可恢复普通用户角色', resetStaff.status === 200);

  const unauthJob = await call('/api/jobs/run-subscriptions', { method: 'POST', body: {} });
  check('未登录不能触发订阅跑批', unauthJob.status === 401);
  const customerJob = await call('/api/jobs/run-subscriptions', { method: 'POST', token, body: {} });
  check('普通用户不能触发订阅跑批', customerJob.status === 403);

  const uploaded = await call('/api/admin/uploads/image', {
    method: 'POST',
    token: adminToken,
    body: {
      dataUrl:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    },
  });
  check('管理员可上传合法 PNG 图片', uploaded.status === 200 && uploaded.body?.data?.url?.startsWith('/uploads/'));
  if (uploaded.status === 200) {
    const imageRes = await fetch(`${BASE}${uploaded.body.data.url}`);
    check('上传后的图片可通过 /uploads 访问', imageRes.status === 200 && /image\/png/.test(imageRes.headers.get('content-type') || ''));
  }
  const badUpload = await call('/api/admin/uploads/image', {
    method: 'POST',
    token: adminToken,
    body: { dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
  });
  check('SVG 等非白名单图片被拒绝', badUpload.status === 400);
  const fakePng = await call('/api/admin/uploads/image', {
    method: 'POST',
    token: adminToken,
    body: { dataUrl: 'data:image/png;base64,aGVsbG8=' },
  });
  check('伪造 MIME 的图片被拒绝', fakePng.status === 400);

  const createdProduct = await adminCreateProduct(adminToken, categoryId);
  check('管理员可创建商品并初始化期初库存', createdProduct.id > 0 && createdProduct.stock === 5);
  const createdId = createdProduct.id;
  const staleStockEdit = await call(`/api/admin/products/${createdId}`, {
    method: 'PUT',
    token: adminToken,
    body: { name: `${createdProduct.name}-改`, price: 1500, stock: 7 },
  });
  check('编辑商品不能直接覆盖库存快照', staleStockEdit.status === 409 && staleStockEdit.body?.error?.code === 'STOCK_MUST_USE_ADJUST');
  const updatedProduct = await call(`/api/admin/products/${createdId}`, {
    method: 'PUT',
    token: adminToken,
    body: { name: `${createdProduct.name}-改`, price: 1500 },
  });
  check('编辑商品不传库存时正常保存且库存不变', updatedProduct.status === 200 && updatedProduct.body?.data?.stock === 5);
  const adjustedProduct = await call(`/api/admin/products/${createdId}/stock`, {
    method: 'POST',
    token: adminToken,
    body: { change: 3, refNo: '功能测试入库' },
  });
  check('独立库存调整接口生效', adjustedProduct.status === 200 && adjustedProduct.body?.data?.stock === 8);

  const auditLogs = await call('/api/admin/audit-logs?pageSize=100', { token: adminToken });
  const actions = (auditLogs.body?.data?.list || []).map((l) => l.action);
  check('后台写操作写入审计日志', auditLogs.status === 200 && actions.includes('product.create') && actions.includes('order.refund_approve'));
  const auditEntry = (auditLogs.body?.data?.list || []).find(
    (l) => l.action === 'product.stock_adjust' && String(l.targetId) === String(createdId),
  );
  check('审计日志包含结构化操作详情', Boolean(auditEntry && typeof auditEntry.detail === 'object' && auditEntry.detail.change === 3));
  await call(`/api/admin/products/${createdId}`, { method: 'DELETE', token: adminToken });

  const dash = await call('/api/admin/dashboard', { token: adminToken });
  check('数据看板返回待处理退款数', typeof dash.body?.data?.pendingRefundCount === 'number');

  // ---------- 权限边界 ----------
  const noAuthPayment = await call(`/api/orders/${pendingOrder.orderId}/payment`, { method: 'POST', body: {} });
  check('未登录不能获取支付参数', noAuthPayment.status === 401);

  console.log(`\n=== 扩展测试结果：通过 ${passed}，失败 ${failed} ===`);
  if (failed > 0) {
    console.log('失败项：');
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exit(1);
  }
  console.log('扩展测试全部通过 ✓\n');
}

main().catch((err) => {
  console.error('\n扩展测试执行异常:', err.stack || err.message);
  process.exit(1);
});
