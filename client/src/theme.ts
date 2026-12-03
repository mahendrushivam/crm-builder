import type { ThemeConfig } from 'antd';

/**
 * Design tokens (docs/roadmap/mocks). Only tokens change; every component is stock Ant Design.
 *
 * Secondary text is darkened on purpose: antd's default (rgba(0,0,0,0.45) ≈ #8c8c8c) is about 3.4:1 on
 * white, below WCAG AA's 4.5:1 for body text.
 */
export const BRAND_PRIMARY = '#2f54eb';

export const theme: ThemeConfig = {
  token: {
    colorPrimary: BRAND_PRIMARY,
    colorLink: BRAND_PRIMARY,
    borderRadius: 8,
    colorBgLayout: '#f5f6f8',
    colorTextSecondary: 'rgba(0, 0, 0, 0.62)',
    colorTextDescription: 'rgba(0, 0, 0, 0.62)',
    // antd's default error red (#ff4d4f) is 3.3:1 on white; red-7 is 5.6:1.
    colorError: '#cf1322',
    fontFamily:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif",
  },
  components: {
    Layout: {
      siderBg: '#ffffff',
      headerBg: '#ffffff',
      headerHeight: 56,
      headerPadding: '0 24px',
    },
    Menu: {
      itemBorderRadius: 8,
      itemSelectedBg: '#f0f5ff',
      itemSelectedColor: BRAND_PRIMARY,
      itemMarginInline: 8,
    },
    Descriptions: {
      labelColor: 'rgba(0, 0, 0, 0.62)',
    },
    Table: {
      headerBg: '#fafbfc',
      headerColor: 'rgba(0, 0, 0, 0.62)',
    },
  },
};
