import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Alert } from 'antd';
import { useFeature } from '../auth/usePermission';
import { AccessPreviewCard } from '../components/access/AccessPreviewCard';
import { CategoryAccessCard } from '../components/access/CategoryAccessCard';
import { GroupsCard } from '../components/access/GroupsCard';
import { RoleMatrix } from '../components/access/RoleMatrix';
import { usePageTitle } from '../layout/pageTitleContext';
import { PageHeader } from '../ui';

/** Roles & access (mock 09): roles decide *what* people can do; category access decides *which* guidelines. */
export function RolesAccessPage() {
  usePageTitle('Roles & access');
  const scopedAccess = useFeature('scoped_access');
  const { hash } = useLocation();

  // /company/access#groups (from Team → Manage groups) scrolls to the groups card.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <div>
      <PageHeader
        title="Roles & access"
        description={
          <>
            Roles decide <strong>what</strong> people can do. Category access decides{' '}
            <strong>which</strong> guidelines they can see and edit.
          </>
        }
      />
      {!scopedAccess && (
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message="Category restrictions aren't switched on for your company yet"
          description="Everyone can currently see every category. You can set up groups and restricted categories now; they take effect as soon as restrictions are switched on. Editor groups already decide who edits."
        />
      )}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <RoleMatrix />
          <AccessPreviewCard />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <CategoryAccessCard />
          <GroupsCard />
        </div>
      </div>
    </div>
  );
}
