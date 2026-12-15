import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 必须在导入应用模块之前设置临时数据库，避免污染 server/data/water.db
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'water-unit-'));
process.env.DB_FILE = path.join(tmpDir, 'unit.db');
process.env.ORDER_EXPIRE_MINUTES = '30';
process.env.PAYMENT_MODE = 'mock';

const { getDb, closeDb, transaction } = await import('../src/db/index.js');
const { seed } = await import('../src/db/seed.js');
const {
  createOrder,
  markPaid,
  expireOrder,
  expirePendingOrders,
} = await import('../src/services/order.js');
const { finalizeRefund } = await import('../src/services/refund.js');

seed();
const db = getDb();
const customer = db.prepare("SELECT * FROM users WHERE phone = '13900000000'").get();
const address = db.prepare('SELECT id FROM addresses WHERE user_id = ?').get(customer.id);
const productA = db.prepare('SELECT * FROM products WHERE stock > 20 ORDER BY id LIMIT 1').get();
const productB = db.prepare('SELECT * FROM products WHERE stock > 20 AND id <> ? ORDER BY id LIMIT 1').get(productA.id);

after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('超时未支付订单自动关闭且库存只回补一次', () => {
  const stockBefore = db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock;
  const order = createOrder({
    userId: customer.id,
    items: [{ productId: productA.id, quantity: 2 }],
    addressId: address.id,
  });
  const row = db.prepare('SELECT expire_at FROM orders WHERE id = ?').get(order.orderId);
  assert.ok(row.expire_at, '新订单应记录支付截止时间');
  const deducted = db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock;
  assert.equal(deducted, stockBefore - 2);

  db.prepare("UPDATE orders SET expire_at = datetime('now', '-1 minute') WHERE id = ?").run(order.orderId);
  const first = expirePendingOrders();
  assert.equal(first.expired.length, 1);
  const cancelled = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.orderId);
  assert.equal(cancelled.status, 'cancelled');
  assert.match(cancelled.cancel_reason, /超时/);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock, stockBefore);

  const second = expirePendingOrders();
  assert.equal(second.expired.length, 0);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock, stockBefore);
  const logs = db
    .prepare("SELECT COUNT(*) AS c FROM stock_logs WHERE ref_no = ? AND reason = 'order_cancelled'")
    .get(order.orderNo).c;
  assert.equal(logs, 1, '超时关闭只产生一条回补流水');

  assert.throws(
    () => markPaid(order.orderId, customer.id),
    (err) => err.code === 'ORDER_NOT_PAYABLE',
  );
});

test('下单中途库存不足时整单回滚，不会只扣第一个商品', () => {
  const stockBefore = db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock;
  const ordersBefore = db.prepare('SELECT COUNT(*) AS c FROM orders').get().c;
  const logsBefore = db.prepare('SELECT COUNT(*) AS c FROM stock_logs').get().c;
  assert.throws(
    () =>
      createOrder({
        userId: customer.id,
        items: [
          { productId: productA.id, quantity: 1 },
          { productId: productB.id, quantity: productB.stock + 1 },
        ],
        addressId: address.id,
      }),
    /库存不足/,
  );
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock, stockBefore);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM orders').get().c, ordersBefore);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM stock_logs').get().c, logsBefore);
});

test('外层事务捕获内层下单失败时，只用 savepoint 回滚失败子事务', () => {
  const stockBefore = db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock;
  const ordersBefore = db.prepare('SELECT COUNT(*) AS c FROM orders').get().c;
  let successfulOrderId = null;
  transaction(() => {
    try {
      createOrder({
        userId: customer.id,
        items: [
          { productId: productA.id, quantity: 1 },
          { productId: productB.id, quantity: productB.stock + 1 },
        ],
        addressId: address.id,
      });
    } catch {
      // 调用方（如订阅跑批的单条 try/catch）吞掉失败后，外层事务仍要继续
    }
    const okOrder = createOrder({
      userId: customer.id,
      items: [{ productId: productA.id, quantity: 1 }],
      addressId: address.id,
    });
    successfulOrderId = okOrder.orderId;
  });
  assert.ok(successfulOrderId, '外层事务中的成功订单应提交');
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM orders').get().c, ordersBefore + 1);
  assert.equal(
    db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock,
    stockBefore - 1,
    '失败子事务扣掉的第一个商品库存也必须回滚，只保留成功订单的一次扣减',
  );
});

test('支付幂等：已支付订单不会重复入账，交易号冲突会整单回滚', () => {
  const order1 = createOrder({
    userId: customer.id,
    items: [{ productId: productA.id, quantity: 1 }],
    addressId: address.id,
  });
  const first = markPaid(order1.orderId, customer.id, {
    transactionId: 'wx-unit-txn-001',
    paidVia: 'wechat',
  });
  assert.equal(first.status, 'paid');
  assert.equal(first.alreadyPaid, false);
  const again = markPaid(order1.orderId, customer.id, {
    transactionId: 'wx-unit-txn-001',
    paidVia: 'wechat',
  });
  assert.equal(again.alreadyPaid, true);
  const paidRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(order1.orderId);
  assert.equal(paidRow.transaction_id, 'wx-unit-txn-001');
  assert.equal(paidRow.paid_via, 'wechat');

  const order2 = createOrder({
    userId: customer.id,
    items: [{ productId: productA.id, quantity: 1 }],
    addressId: address.id,
  });
  assert.throws(
    () =>
      markPaid(order2.orderId, customer.id, {
        transactionId: 'wx-unit-txn-001',
        paidVia: 'wechat',
      }),
    (err) => err.code === 'TRANSACTION_ID_CONFLICT',
  );
  assert.equal(db.prepare('SELECT status FROM orders WHERE id = ?').get(order2.orderId).status, 'pending');
});

test('已超时关闭的订单收到迟到支付后退款完成，不会二次回补库存', () => {
  const stockBefore = db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock;
  const order = createOrder({
    userId: customer.id,
    items: [{ productId: productA.id, quantity: 1 }],
    addressId: address.id,
  });
  expireOrder(order.orderId, '支付超时自动取消');
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock, stockBefore);
  const logsBefore = db
    .prepare("SELECT COUNT(*) AS c FROM stock_logs WHERE ref_no = ? AND change > 0")
    .get(order.orderNo).c;

  // 模拟微信支付迟到入账：订单已关闭，钱到账后进入退款流程
  db.prepare(
    `UPDATE orders SET paid_via = 'wechat', transaction_id = 'wx-unit-late-001',
       paid_at = datetime('now'), refund_status = 'requested', refund_amount = pay_amount,
       refund_reason = '订单关闭后收到支付，自动退款', refund_requested_at = datetime('now')
     WHERE id = ?`,
  ).run(order.orderId);
  const done = finalizeRefund(order.orderId);
  assert.equal(done.refundStatus, 'refunded');
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productA.id).stock, stockBefore);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS c FROM stock_logs WHERE ref_no = ? AND change > 0").get(order.orderNo).c,
    logsBefore,
  );
  const again = finalizeRefund(order.orderId);
  assert.equal(again.alreadyRefunded, true);
});
