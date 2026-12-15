/** 通用格式化工具（多端共用，不依赖 DOM） */

/** 分 -> 元，保留两位小数并去掉无意义的尾零 */
export function formatPrice(cents) {
  const value = Number(cents || 0) / 100;
  return value % 1 === 0 ? String(value) : value.toFixed(2);
}

/** 分 -> 带符号金额 */
export function formatMoney(cents) {
  return `¥${formatPrice(cents)}`;
}

/** 估算每月成本显示（订阅场景） */
export function formatMonthly(cents, cycleDays) {
  if (!cycleDays) return '';
  const perMonth = Math.round((Number(cents) * (30 / cycleDays)));
  return `约 ${formatMoney(perMonth)}/月`;
}

/** 日期字符串美化：2026-12-08 -> 12月8日 */
export function formatDate(dateStr) {
  if (!dateStr) return '';
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr;
  return `${Number(m[2])}月${Number(m[3])}日`;
}

/** 时间戳美化：2026-12-07 05:04:44 -> 2026-12-07 05:04 */
export function formatDateTime(value) {
  if (!value) return '';
  const str = String(value).replace('T', ' ');
  return str.slice(0, 16);
}

/** 相对时间：几分钟前/刚刚（用于订单列表） */
export function timeAgo(value) {
  if (!value) return '';
  const normalized = String(value).includes('T') ? value : `${String(value).replace(' ', 'T')}Z`;
  const then = new Date(normalized).getTime();
  if (Number.isNaN(then)) return formatDateTime(value);
  const diff = Date.now() - then;
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
  return formatDateTime(value).slice(0, 10);
}

/** 订阅周期文案 */
export const CYCLE_LABEL = {
  weekly: '每周',
  biweekly: '每两周',
  monthly: '每月',
};

/** 订单状态配色 */
export const STATUS_COLOR = {
  pending: '#f59e0b',
  paid: '#0ea5e9',
  shipped: '#8b5cf6',
  completed: '#10b981',
  cancelled: '#94a3b8',
};

export const STATUS_TEXT = {
  pending: '待支付',
  paid: '待发货',
  shipped: '待收货',
  completed: '已完成',
  cancelled: '已取消',
};

export const SUB_STATUS_TEXT = {
  active: '进行中',
  paused: '已暂停',
  cancelled: '已取消',
};