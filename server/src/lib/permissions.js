export const ROLES = ['customer', 'admin', 'operator', 'viewer'];

export const STAFF_ROLES = ['admin', 'operator', 'viewer'];

/**
 * 后台角色权限矩阵（后端为准，前端只做菜单显隐）。
 * admin 拥有全部权限；operator 负责商品/订单/订阅/上传；viewer 只读。
 */
export const ROLE_PERMISSIONS = {
  admin: ['*'],
  operator: [
    'dashboard:read',
    'products:read',
    'products:write',
    'orders:read',
    'orders:write',
    'subscriptions:read',
    'subscriptions:write',
    'uploads:write',
  ],
  viewer: [
    'dashboard:read',
    'products:read',
    'orders:read',
    'subscriptions:read',
    'users:read',
    'audit:read',
  ],
  customer: [],
};

export function hasPermission(role, permission) {
  const list = ROLE_PERMISSIONS[role] || [];
  return list.includes('*') || list.includes(permission);
}

export function isStaff(role) {
  return STAFF_ROLES.includes(role);
}

export function permissionsOf(role) {
  return ROLE_PERMISSIONS[role] || [];
}
