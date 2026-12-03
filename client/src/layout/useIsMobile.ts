import { Grid } from 'antd';

/**
 * Below the `md` breakpoint (768px) the app switches to the mobile layout.
 * Written as "xs or (sm and not md)" so that an environment without media-query support
 * (e.g. jsdom, where every breakpoint reports false) gets the desktop layout.
 */
export function useIsMobile(): boolean {
  const screens = Grid.useBreakpoint();
  return Boolean(screens.xs || (screens.sm && !screens.md));
}

/** Tablet widths collapse the sidebar to icons. */
export function useIsCompact(): boolean {
  const screens = Grid.useBreakpoint();
  return Boolean(screens.md && !screens.lg);
}
