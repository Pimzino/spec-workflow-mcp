import { hasRole, type Role } from '../core/auth-mode.js';

/** What the people in a group of the company may do here. */
export interface GroupRole {
  /** As the company login sends it, or its fixed ID. */
  group: string;
  role: Role;
}

/** In several groups, the highest role counts. Nothing for somebody who is in none of them. */
export function findRole(roles: readonly GroupRole[], groups: readonly string[]): GroupRole | undefined {
  return roles.filter(({ group }) => groups.includes(group)).reduce<GroupRole | undefined>((best, next) => best && hasRole(best, next.role) ? best : next, undefined);
}
