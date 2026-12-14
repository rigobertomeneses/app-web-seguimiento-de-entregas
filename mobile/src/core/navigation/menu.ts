// Menu by role (D-17). The app only signs in drivers, so only the driver menu exists; each entry is a route of
// app/(driver). Later tasks add the map, history and profile here.
import type { Role } from '@faro/contracts';
import type { IconName } from '../ui/Icon';

export interface MenuItem {
  route: string;
  labelKey: string;
  icon: IconName;
}

const menus: Partial<Record<Role, MenuItem[]>> = {
  driver: [{ route: 'deliveries', labelKey: 'menu.deliveries', icon: 'list' }],
};

export function menuForRole(role: Role | undefined): MenuItem[] {
  return (role && menus[role]) || [];
}
