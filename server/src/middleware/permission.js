import { forbidden } from '../lib/http.js';
import { hasPermission } from '../lib/permissions.js';

/** 在 requireStaff 之后按权限矩阵校验，未通过返回 403 */
export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user || !hasPermission(req.user.role, permission)) {
      return next(forbidden('当前账号没有执行该操作的权限'));
    }
    return next();
  };
}

export default requirePermission;
