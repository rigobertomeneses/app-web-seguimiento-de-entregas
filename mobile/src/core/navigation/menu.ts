// Menu by role (D-17). The app only signs in drivers, so only the driver menu exists; each entry is a route of
// app/(driver)/(tabs).
import type { Role } from '@faro/contracts';
import type { IconName } from '../ui/Icon';

export interface MenuItem {
  route: string;
  labelKey: string;
  icon: IconName;
}

const menus: Partial<Record<Role, MenuItem[]>> = {
  driver: [
    { route: 'deliveries', labelKey: 'menu.deliveries', icon: 'list' },
    { route: 'history', labelKey: 'menu.history', icon: 'history' },
    { route: 'profile', labelKey: 'menu.profile', icon: 'user' },
  ],
};

export function menuForRole(role: Role | undefined): MenuItem[] {
  return (role && menus[role]) || [];
}
