import { describe, expect, it } from '@jest/globals';
import { menuForRole } from './menu';

describe('menuForRole', () => {
  it('gives the driver deliveries, history and profile, in that order', () => {
    expect(menuForRole('driver').map((m) => m.route)).toEqual(['deliveries', 'history', 'profile']);
  });

  it('gives other roles and no role an empty menu: the app is for drivers', () => {
    expect(menuForRole('dispatcher')).toEqual([]);
    expect(menuForRole('admin')).toEqual([]);
    expect(menuForRole(undefined)).toEqual([]);
  });
});
