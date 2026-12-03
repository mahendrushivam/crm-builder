import { Card, Skeleton, Table, type TableColumnsType } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import { useRoles } from '../../api/queries';
import { ROLE_LABELS } from '../../lib/format';
import type { Permission, Role, RoleInfo } from '../../types';

interface Row {
  key: string;
  label: string;
  section?: string;
  /** The permission that grants it; Editors' editing is also limited to their categories. */
  permission?: Permission;
  scoped?: boolean;
}

const ROWS: Row[] = [
  { key: 'g', label: 'Guidelines', section: 'Guidelines' },
  { key: 'view', label: 'View guidelines (within category access)', permission: 'guidelines.view' },
  { key: 'ack', label: 'Acknowledge guidelines', permission: 'guidelines.acknowledge' },
  {
    key: 'create',
    label: 'Upload / create guidelines',
    permission: 'guidelines.create',
    scoped: true,
  },
  {
    key: 'edit',
    label: 'Edit, publish and restore versions (no approval)',
    permission: 'guidelines.edit',
    scoped: true,
  },
  { key: 'archive', label: 'Archive / delete guidelines', permission: 'guidelines.archive' },
  { key: 'reports', label: 'View acknowledgment reports', permission: 'guidelines.viewReports' },
  { key: 'categories', label: 'Manage categories & access', permission: 'categories.manage' },
  { key: 't', label: 'Team', section: 'Team' },
  { key: 'teamView', label: 'View team directory', permission: 'team.view' },
  {
    key: 'teamManage',
    label: 'Invite members, change roles & groups, deactivate',
    permission: 'team.manage',
  },
  { key: 'c', label: 'Company', section: 'Company' },
  { key: 'company', label: 'Company settings', permission: 'company.manage' },
  { key: 'activity', label: 'Activity log', permission: 'activity.view' },
];

function Cell({ info, row }: { info: RoleInfo | undefined; row: Row }) {
  if (!info || !row.permission) return null;
  const allowed = info.permissions.includes(row.permission);
  if (!allowed) {
    return (
      <span className="text-gray-400" aria-label="Not allowed">
        –
      </span>
    );
  }
  // Admins edit everything; Editors only in categories whose editor groups they belong to.
  const scoped = row.scoped && !info.permissions.includes('guidelines.editAny');
  return (
    <span
      aria-label={scoped ? 'Allowed in their categories' : 'Allowed'}
      className="text-green-700"
    >
      <CheckOutlined />
      {scoped && <sup className="ml-0.5 font-semibold text-blue-700">1</sup>}
    </span>
  );
}

/** Role permissions (mock 09), straight from the server's permission map. */
export function RoleMatrix() {
  const { data: roles, isLoading } = useRoles();
  const byRole = (role: Role) => roles?.find((r) => r.role === role);

  const columns: TableColumnsType<Row> = [
    {
      title: 'Permission',
      key: 'label',
      render: (_, row) =>
        row.section ? (
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-600">
            {row.section}
          </span>
        ) : (
          row.label
        ),
    },
    ...(['admin', 'editor', 'viewer'] as Role[]).map((role) => ({
      title: `${ROLE_LABELS[role]} (${byRole(role)?.activeMembers ?? 0})`,
      key: role,
      width: 110,
      align: 'center' as const,
      render: (_: unknown, row: Row) => <Cell info={byRole(role)} row={row} />,
    })),
  ];

  return (
    <Card size="small" title="Role permissions">
      <p className="!mb-3 !mt-0 text-[13px] text-gray-600">
        Whoever registers the company is an Admin. A company always keeps at least one active Admin.
      </p>
      {isLoading ? (
        <Skeleton active />
      ) : (
        <Table<Row>
          size="small"
          rowKey="key"
          columns={columns}
          dataSource={ROWS}
          pagination={false}
          rowClassName={(row) => (row.section ? 'bg-gray-50' : '')}
          scroll={{ x: 560 }}
        />
      )}
      <p className="!mb-0 mt-3 text-[13px] text-gray-600">
        <sup className="font-semibold text-blue-700">1</sup> Only in categories where the Editor
        belongs to an <strong>Edited by</strong> group.
      </p>
    </Card>
  );
}
