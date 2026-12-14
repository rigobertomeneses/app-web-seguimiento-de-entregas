// Faro identity: graphite and signal green, one colour per order state (docs/design, faro.css).
import type { OrderStatus } from '@faro/contracts';

export interface Palette {
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  text: string;
  muted: string;
  faint: string;
  signal: string;
  signalStrong: string;
  signalSoft: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  offline: string;
  header: string;
  headerText: string;
  headerMuted: string;
  onSignal: string;
}

export const lightPalette: Palette = {
  bg: '#F2F5F4',
  surface: '#FFFFFF',
  surface2: '#F7F9F8',
  line: '#E0E6E3',
  text: '#0F1A17',
  muted: '#5B6A65',
  faint: '#8D9994',
  signal: '#0FA46C',
  signalStrong: '#0B8A5A',
  signalSoft: '#DBF3E8',
  danger: '#D64545',
  dangerSoft: '#FCEAEA',
  warning: '#D98300',
  warningSoft: '#FFF1D9',
  offline: '#9AA5A1',
  header: '#0F1A17',
  headerText: '#FFFFFF',
  headerMuted: '#B6C9C2',
  onSignal: '#FFFFFF',
};

export const darkPalette: Palette = {
  bg: '#0A100E',
  surface: '#121A18',
  surface2: '#17211E',
  line: '#24312D',
  text: '#E7EFEC',
  muted: '#9DAAA5',
  faint: '#6F7D78',
  signal: '#0FA46C',
  signalStrong: '#5FD8A5',
  signalSoft: '#0F2E23',
  danger: '#EF6B6B',
  dangerSoft: '#3A1A1A',
  warning: '#F2B75A',
  warningSoft: '#33260F',
  offline: '#6F7D78',
  header: '#070C0B',
  headerText: '#FFFFFF',
  headerMuted: '#9DB3AB',
  onSignal: '#FFFFFF',
};

/** One colour per order state; the icon and the label come with it wherever a state is shown. */
export const statusColors: Record<OrderStatus, string> = {
  created: '#8D9994',
  assigned: '#2F6FDE',
  picked_up: '#7A58C8',
  in_transit: '#0FA46C',
  delivered: '#0B6B55',
  cancelled: '#8D9994',
  failed: '#D64545',
};

export const radius = { sm: 10, md: 14, lg: 18, pill: 999 } as const;
export const space = (n: number) => n * 4;
