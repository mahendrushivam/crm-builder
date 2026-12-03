import { useState, type ReactNode } from 'react';
import {
  Badge,
  Breadcrumb,
  Drawer,
  Dropdown,
  Layout,
  Menu,
  Typography,
  type MenuProps,
} from 'antd';
import {
  BankOutlined,
  FileTextOutlined,
  HistoryOutlined,
  HomeOutlined,
  LogoutOutlined,
  MenuOutlined,
  MoreOutlined,
  SafetyOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useCan } from '../auth/usePermission';
import { useCompany, useGuidelineSummary } from '../api/queries';
import { GlobalSearch } from '../layout/GlobalSearch';
import { PageTitleProvider } from '../layout/PageTitle';
import { useCurrentPageTitle } from '../layout/pageTitleContext';
import { COMPANY_NAV, PATHS, activeNavKey, buildBreadcrumbs } from '../layout/navigation';
import { useIsCompact, useIsMobile } from '../layout/useIsMobile';
import { RoleBadge, UserAvatar } from '../ui';

const { Header, Sider, Content } = Layout;

const NAV_ICONS: Record<string, ReactNode> = {
  home: <HomeOutlined />,
  guidelines: <FileTextOutlined />,
  team: <TeamOutlined />,
  access: <SafetyOutlined />,
  activity: <HistoryOutlined />,
  settings: <BankOutlined />,
};

function WorkspaceBlock({ name, collapsed }: { name: string; collapsed?: boolean }) {
  return (
    <div className="m-3 flex items-center gap-2.5 rounded-xl border border-solid border-gray-200 p-2">
      <span
        aria-hidden="true"
        className="grid h-8 w-8 flex-none place-items-center rounded-lg text-sm font-bold text-white"
        style={{ background: 'linear-gradient(135deg,#2f54eb,#722ed1)' }}
      >
        {name.charAt(0).toUpperCase()}
      </span>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="truncate font-semibold">{name}</div>
          <div className="text-xs text-gray-600">Company workspace</div>
        </div>
      )}
    </div>
  );
}

function useNavItems(pendingCount: number): MenuProps['items'] {
  const can = useCan();
  const navigate = useNavigate();

  const badge = (count: number) =>
    count > 0 ? (
      <Badge count={count} size="small" className="ml-auto" aria-label={`${count} pending`} />
    ) : null;

  return [
    {
      key: 'home',
      icon: NAV_ICONS.home,
      label: <span className="flex items-center gap-2">Home {badge(pendingCount)}</span>,
      onClick: () => navigate(PATHS.home),
    },
    {
      type: 'group',
      label: 'Company',
      children: COMPANY_NAV.filter((item) => !item.permission || can(item.permission)).map(
        (item) => ({
          key: item.key,
          icon: NAV_ICONS[item.key],
          label: item.label,
          onClick: () => navigate(item.path),
        }),
      ),
    },
  ];
}

function UserMenu({ compact }: { compact?: boolean }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  const items: MenuProps['items'] = [
    {
      key: 'profile',
      icon: <UserOutlined />,
      label: 'My profile',
      onClick: () => navigate(PATHS.profile),
    },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: 'Log out', onClick: handleLogout },
  ];

  return (
    <Dropdown menu={{ items }} trigger={['click']} placement="topLeft">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2.5 border-0 border-t border-solid border-gray-200 bg-transparent p-3 text-left hover:bg-gray-50"
      >
        <UserAvatar email={user.email} size="default" />
        {!compact && (
          <>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13px] font-semibold">
                {user.name || user.email}
              </span>
              <RoleBadge role={user.role} />
            </span>
            <MoreOutlined aria-hidden="true" className="text-gray-600" />
          </>
        )}
        {/* Accessible name starts with the visible text (WCAG 2.5.3 "label in name"). */}
        <span className="sr-only">
          {compact ? `${user.name || user.email}, account menu` : ' account menu'}
        </span>
      </button>
    </Dropdown>
  );
}

function Breadcrumbs() {
  const location = useLocation();
  const { data: company } = useCompany();
  const pageTitle = useCurrentPageTitle();
  const crumbs = buildBreadcrumbs(location.pathname, company?.name, pageTitle);

  return (
    <Breadcrumb
      aria-label="Breadcrumb"
      items={crumbs.map((crumb, index) => ({
        key: index,
        title:
          crumb.path && index < crumbs.length - 1 ? (
            <Link to={crumb.path}>{crumb.label}</Link>
          ) : (
            crumb.label
          ),
      }))}
    />
  );
}

function MobileNav({ pendingCount }: { pendingCount: number }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const { data: company } = useCompany();
  const navItems = useNavItems(pendingCount);
  const active = activeNavKey(location.pathname);

  const tabs = [
    { key: 'home', label: 'Home', icon: NAV_ICONS.home, path: PATHS.home, count: pendingCount },
    {
      key: 'guidelines',
      label: 'Guidelines',
      icon: NAV_ICONS.guidelines,
      path: PATHS.guidelines,
      count: 0,
    },
  ];

  return (
    <>
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-20 flex h-16 justify-around border-0 border-t border-solid border-gray-200 bg-white pb-1"
      >
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => navigate(tab.path)}
            aria-current={active === tab.key ? 'page' : undefined}
            className={`flex flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 border-0 bg-transparent text-[11px] ${
              active === tab.key ? 'font-semibold text-[#2f54eb]' : 'text-gray-600'
            }`}
          >
            <Badge count={tab.count} size="small" offset={[6, 0]}>
              <span className="text-xl">{tab.icon}</span>
            </Badge>
            {tab.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 border-0 bg-transparent text-[11px] text-gray-600"
        >
          <MenuOutlined className="text-xl" />
          Menu
        </button>
      </nav>
      <Drawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        placement="bottom"
        height="auto"
        title={company?.name ?? 'Menu'}
        styles={{ body: { padding: 0 } }}
      >
        <Menu
          mode="inline"
          selectedKeys={[active]}
          items={navItems}
          onClick={() => setMenuOpen(false)}
          className="!border-0"
        />
        <UserMenu />
      </Drawer>
    </>
  );
}

function Shell() {
  const location = useLocation();
  const isMobile = useIsMobile();
  const isCompact = useIsCompact();
  const { data: company } = useCompany();
  const { data: summary } = useGuidelineSummary();
  const pendingCount = summary?.pending ?? 0;
  const navItems = useNavItems(pendingCount);
  const companyName = company?.name ?? '…';

  const skipLink = (
    <a href="#main-content" className="skip-link">
      Skip to main content
    </a>
  );

  if (isMobile) {
    return (
      <Layout className="min-h-screen">
        {skipLink}
        <Header className="sticky top-0 z-10 flex items-center gap-3 border-0 border-b border-solid border-gray-200 !px-4">
          <Link to={PATHS.home} className="flex min-w-0 items-center gap-2 text-inherit">
            <span
              aria-hidden="true"
              className="grid h-7 w-7 flex-none place-items-center rounded-lg text-xs font-bold text-white"
              style={{ background: 'linear-gradient(135deg,#2f54eb,#722ed1)' }}
            >
              {companyName.charAt(0).toUpperCase()}
            </span>
            <Typography.Text strong ellipsis>
              {companyName}
            </Typography.Text>
          </Link>
        </Header>
        <Content id="main-content" tabIndex={-1} className="px-4 pb-24 pt-4 outline-none">
          <Outlet />
        </Content>
        <MobileNav pendingCount={pendingCount} />
      </Layout>
    );
  }

  return (
    <Layout className="h-screen">
      {skipLink}
      <Sider
        width={232}
        collapsedWidth={72}
        collapsed={isCompact}
        theme="light"
        className="border-0 border-r border-solid border-gray-200"
      >
        <div className="flex h-full flex-col">
          <WorkspaceBlock name={companyName} collapsed={isCompact} />
          <nav aria-label="Primary" className="flex-1 overflow-y-auto">
            <Menu
              mode="inline"
              selectedKeys={[activeNavKey(location.pathname)]}
              items={navItems}
              className="!border-0"
            />
          </nav>
          <UserMenu compact={isCompact} />
        </div>
      </Sider>
      <Layout>
        <Header className="flex items-center justify-between gap-4 border-0 border-b border-solid border-gray-200">
          <Breadcrumbs />
          <GlobalSearch />
        </Header>
        <Content id="main-content" tabIndex={-1} className="overflow-auto px-7 py-6 outline-none">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}

export function DashboardLayout() {
  return (
    <PageTitleProvider>
      <Shell />
    </PageTitleProvider>
  );
}
