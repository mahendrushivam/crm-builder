import { useEffect, useMemo, useRef, useState } from 'react';
import { Input, Modal, Radio, Select, Tag, Typography, message } from 'antd';
import { CopyOutlined, SendOutlined } from '@ant-design/icons';
import { inviteMembers } from '../../api/invitations';
import { getApiErrorMessage } from '../../api/errors';
import { useAccessPreview, useCompany, useGroups } from '../../api/queries';
import { AccessPreviewSummary } from './AccessPreviewSummary';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '../../lib/format';
import type { InviteResult, Role } from '../../types';
import { Button } from '../../ui';
import { InviteLinkResult } from './InviteLinkResult';

const ROLES: Role[] = ['admin', 'editor', 'viewer'];
const MAX_MESSAGE = 500;
const SKIPPED = new Set(['already_member', 'pending', 'unavailable', 'invalid']);

function normalize(list: string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    for (const part of raw.split(/[\s,;]+/)) {
      const email = part.trim().toLowerCase();
      if (email && !out.includes(email)) out.push(email);
    }
  }
  return out;
}

export interface InviteMembersModalProps {
  open: boolean;
  onClose: () => void;
  /** Called after invitations were created (to refresh the team page). */
  onInvited: () => void;
}

/** Mock 08: bulk emails, a role, an optional message; shows who'll be skipped before sending. */
export function InviteMembersModal({ open, onClose, onInvited }: InviteMembersModalProps) {
  const { data: company } = useCompany();
  const { data: groups = [] } = useGroups(open);
  const [emails, setEmails] = useState<string[]>([]);
  const [role, setRole] = useState<Role>('viewer');
  const [groupIds, setGroupIds] = useState<number[]>([]);
  const [note, setNote] = useState('');
  const [checks, setChecks] = useState<Record<string, InviteResult>>({});
  const [sending, setSending] = useState<'email' | 'link' | null>(null);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const draft = useRef('');

  // Reset when reopened.
  useEffect(() => {
    if (open) {
      setEmails([]);
      setRole('viewer');
      setGroupIds([]);
      setNote('');
      setChecks({});
      setLink(null);
    }
  }, [open]);

  // Check new addresses with the server (dry run), so skips show up before sending.
  const unchecked = emails.filter((email) => !checks[email]);
  const uncheckedKey = unchecked.join(',');
  useEffect(() => {
    if (!uncheckedKey) return;
    const timer = setTimeout(async () => {
      try {
        const { results } = await inviteMembers({
          emails: uncheckedKey.split(','),
          role: 'viewer',
          dryRun: true,
        });
        setChecks((prev) => ({ ...prev, ...Object.fromEntries(results.map((r) => [r.email, r])) }));
      } catch {
        // Leave them unchecked; the real send reports per-address results anyway.
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [uncheckedKey]);

  // What they'll see with this role and these groups, from the server's access rules (M5).
  const { data: preview } = useAccessPreview(open ? { role, groupIds } : null);
  const skipped = emails
    .map((e) => checks[e])
    .filter((r): r is InviteResult => Boolean(r && SKIPPED.has(r.status)));
  const sendable = useMemo(
    () => emails.filter((e) => !SKIPPED.has(checks[e]?.status ?? '')),
    [emails, checks],
  );
  const companyName = company?.name ?? 'your company';

  async function send() {
    setSending('email');
    try {
      const { invited, results } = await inviteMembers({
        emails: sendable,
        role,
        groupIds,
        message: note.trim() || undefined,
      });
      const notSent = results.filter((r) => r.status !== 'invited');
      if (invited > 0) message.success(`${invited} invitation${invited === 1 ? '' : 's'} sent`);
      if (notSent.length > 0) message.warning(notSent.map((r) => r.message ?? r.email).join(' · '));
      if (invited > 0) {
        onInvited();
        onClose();
      }
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not send the invitations'));
    } finally {
      setSending(null);
    }
  }

  async function copyLinkInstead() {
    setSending('link');
    try {
      const { inviteUrl, results } = await inviteMembers({
        emails: sendable,
        role,
        groupIds,
        message: note.trim() || undefined,
        send: false,
      });
      if (inviteUrl) {
        setLink({ email: sendable[0], url: inviteUrl });
        onInvited();
      } else {
        message.warning(results[0]?.message ?? 'Could not create an invite link');
      }
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not create an invite link'));
    } finally {
      setSending(null);
    }
  }

  const title = (
    <div>
      <div>Invite members to {companyName}</div>
      <Typography.Text type="secondary" className="text-[13px] font-normal">
        They'll get an email link valid for 7 days to set up their account.
      </Typography.Text>
    </div>
  );

  if (link) {
    return (
      <Modal
        open={open}
        title={title}
        onCancel={onClose}
        footer={<Button onClick={onClose}>Done</Button>}
        destroyOnHidden
      >
        <InviteLinkResult email={link.email} role={role} url={link.url} />
      </Modal>
    );
  }

  const people = Math.max(sendable.length, 1);
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onClose}
      width={640}
      destroyOnHidden
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="link"
            icon={<CopyOutlined />}
            className="!px-0"
            disabled={sendable.length !== 1 || sending !== null}
            loading={sending === 'link'}
            onClick={copyLinkInstead}
            title={sendable.length !== 1 ? 'Available for one address at a time' : undefined}
          >
            Copy invite link instead
          </Button>
          <div className="flex gap-2">
            <Button type="default" onClick={onClose}>
              Cancel
            </Button>
            <Button
              icon={<SendOutlined />}
              disabled={sendable.length === 0 || sending !== null}
              loading={sending === 'email'}
              onClick={send}
            >
              {sendable.length > 1 ? `Send ${sendable.length} invitations` : 'Send invitation'}
            </Button>
          </div>
        </div>
      }
    >
      <label htmlFor="invite-emails" className="mb-1 block font-medium">
        Email addresses
      </label>
      <Select
        id="invite-emails"
        mode="tags"
        suffixIcon={null}
        options={[]}
        notFoundContent={null}
        onSearch={(text) => {
          draft.current = text;
        }}
        onBlur={() => {
          // Keep an address that was typed but not confirmed with Enter or a comma.
          if (draft.current.trim()) setEmails((prev) => normalize([...prev, draft.current]));
          draft.current = '';
        }}
        className="w-full"
        value={emails}
        onChange={(values: string[]) => setEmails(normalize(values))}
        tokenSeparators={[',', ';', ' ', '\n']}
        placeholder="name@company.com, or paste a list…"
        tagRender={({ value, closable, onClose: close }) => {
          const result = checks[String(value)];
          const bad = result && SKIPPED.has(result.status);
          return (
            <Tag
              color={bad ? 'red' : undefined}
              closable={closable}
              onClose={close}
              className="!my-0.5"
              title={bad ? result.message : undefined}
            >
              {String(value)}
            </Tag>
          );
        }}
      />
      {skipped.length > 0 && (
        <Typography.Paragraph type="danger" className="!mb-0 !mt-1 text-[13px]" role="status">
          {skipped.length} will be skipped: {skipped.map((r) => r.message ?? r.email).join(' · ')}
        </Typography.Paragraph>
      )}

      <div className="mb-1 mt-4 font-medium" id="invite-role-label">
        Role
      </div>
      <Radio.Group
        value={role}
        onChange={(e) => setRole(e.target.value)}
        aria-labelledby="invite-role-label"
        className="!grid w-full grid-cols-1 gap-2 sm:grid-cols-3"
      >
        {ROLES.map((r) => (
          <Radio
            key={r}
            value={r}
            className={`!m-0 !flex items-start rounded-lg border border-solid p-3 text-sm ${
              role === r ? 'border-blue-600 bg-blue-50' : 'border-gray-200'
            }`}
          >
            <span className="block font-semibold">{ROLE_LABELS[r]}</span>
            <span className="block text-[13px] text-gray-600">{ROLE_DESCRIPTIONS[r]}</span>
          </Radio>
        ))}
      </Radio.Group>

      <label htmlFor="invite-groups" className="mb-1 mt-4 block font-medium">
        Groups <span className="font-normal text-gray-600">(controls restricted categories)</span>
      </label>
      <Select
        id="invite-groups"
        mode="multiple"
        className="w-full"
        value={groupIds}
        onChange={setGroupIds}
        placeholder={groups.length ? 'No groups' : 'No groups yet'}
        optionFilterProp="label"
        options={groups.map((g) => ({ value: g.id, label: g.name }))}
      />

      {preview && (
        <div className="mt-4">
          <AccessPreviewSummary
            preview={preview}
            lead={
              people === 1
                ? 'They will be able to see'
                : `These ${people} people will be able to see`
            }
          />
        </div>
      )}

      <label htmlFor="invite-message" className="mb-1 mt-4 block font-medium">
        Personal message <span className="font-normal text-gray-600">(optional)</span>
      </label>
      <Input.TextArea
        id="invite-message"
        rows={2}
        maxLength={MAX_MESSAGE}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Welcome aboard! Please review the guidelines in your first week."
      />
    </Modal>
  );
}
