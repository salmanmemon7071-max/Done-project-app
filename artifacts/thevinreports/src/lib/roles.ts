export function isSuperAdmin(role?: string | null): boolean {
  return role === "super_admin";
}

export function isTenantAdmin(role?: string | null): boolean {
  return role === "admin";
}

export function isManager(role?: string | null): boolean {
  return isSuperAdmin(role) || isTenantAdmin(role);
}

export function roleLabel(role?: string | null): string {
  if (role === "super_admin") return "Super Admin";
  if (role === "admin") return "Admin";
  if (role === "agent") return "Agent";
  return role ?? "";
}
