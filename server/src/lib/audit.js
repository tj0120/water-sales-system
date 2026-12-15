import { getDb } from '../db/index.js';

/**
 * 后台写操作审计。审计失败只记录日志，不阻断业务主流程（数据库异常会由其他路径暴露）。
 */
export function writeAudit(req, action, { targetType = '', targetId = '', detail = {} } = {}) {
  try {
    const db = getDb();
    const detailText = JSON.stringify(detail || {});
    db.prepare(
      `INSERT INTO admin_audit_logs (user_id, actor_name, actor_role, action, target_type, target_id, detail, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      req.user?.id ?? null,
      req.user?.nickname || '',
      req.user?.role || '',
      String(action).slice(0, 80),
      String(targetType).slice(0, 40),
      String(targetId ?? '').slice(0, 64),
      detailText.slice(0, 4000),
      String(req.ip || '').slice(0, 64),
    );
  } catch (err) {
    console.error('[audit] 写入审计日志失败:', err.message);
  }
}

export default writeAudit;
