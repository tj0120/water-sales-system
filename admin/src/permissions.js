/** 与后端 lib/permissions.js 保持一致的菜单/按钮权限矩阵（最终权限仍以后端校验为准） */
export const ROLE_LABELS = {
  admin: '管理员',
  operator: '运营',
  viewer: '只读审计',
  customer: '顾客',
};

const PERMISSIONS = {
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

export function getAdminRole() {
  return localStorage.getItem('admin_role') || '';
}

export function hasPermission(permission, role = getAdminRole()) {
  const list = PERMISSIONS[role] || [];
  return list.includes('*') || list.includes(permission);
}

export function roleLabel(role) {
  return ROLE_LABELS[role] || role;
}
