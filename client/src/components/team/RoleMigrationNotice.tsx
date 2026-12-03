import { useState } from 'react';
import { Alert } from 'antd';
import { personName } from '../../lib/format';
import type { RoleMigrationNotice as Notice } from '../../types';
import { Button } from '../../ui';

const storageKey = (companyId: number, id: number) => `crm.roleMigrationSeen.${companyId}.${id}`;

/** One-time banner after roles became Admin / Editor / Viewer (M4 migration). */
export function RoleMigrationNotice({
  notice,
  companyId,
}: {
  notice: Notice | null;
  companyId: number;
}) {
  const [dismissedNow, setDismissedNow] = useState(false);
  // Read on every render: the notice arrives after the team list loads.
  if (
    !notice ||
    dismissedNow ||
    window.localStorage.getItem(storageKey(companyId, notice.id)) === '1'
  )
    return null;

  const editors = notice.metadata.editors ?? [];
  const names = editors.map((e) => personName(e));
  const listed =
    names.length > 4
      ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more`
      : names.join(', ');

  function dismiss() {
    window.localStorage.setItem(storageKey(companyId, notice!.id), '1');
    setDismissedNow(true);
  }

  return (
    <Alert
      type="info"
      showIcon
      className="mb-4"
      message="Roles are now Admin, Editor and Viewer"
      description={
        <>
          {editors.length > 0 && (
            <>
              {editors.length === 1 ? '1 member' : `${editors.length} members`} who had created or
              owned guidelines {editors.length === 1 ? 'is' : 'are'} now{' '}
              {editors.length === 1 ? 'an Editor' : 'Editors'}: {listed}.{' '}
            </>
          )}
          {notice.metadata.viewerCount > 0 &&
            `${notice.metadata.viewerCount} other member${notice.metadata.viewerCount === 1 ? ' is' : 's are'} now Viewers (read and acknowledge). `}
          You can change anyone's role below.
        </>
      }
      action={
        <Button size="small" type="default" onClick={dismiss}>
          Got it
        </Button>
      }
    />
  );
}
