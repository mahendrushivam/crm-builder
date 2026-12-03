import { useState } from 'react';
import { Alert, Form, Input, Modal, Result, Skeleton, Typography, message } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { declineInvitation, lookupInvitation } from '../api/invitations';
import { getApiErrorMessage, getApiErrorStatus } from '../api/errors';
import { useAuth } from '../auth/useAuth';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, formatRelative } from '../lib/format';
import { Button, Card, LinkButton, PasswordStrength, RoleBadge, UserAvatar } from '../ui';

interface AcceptFormValues {
  name: string;
  password: string;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <main className="w-full max-w-md">{children}</main>
    </div>
  );
}

function Ended({
  title,
  subTitle,
  status = 'info',
}: {
  title: string;
  subTitle: string;
  status?: 'info' | 'success' | 'warning';
}) {
  return (
    <Shell>
      <Card>
        <Result
          status={status}
          title={title}
          subTitle={subTitle}
          extra={<LinkButton to="/login">Go to sign in</LinkButton>}
        />
      </Card>
    </Shell>
  );
}

/** Mock 10: the invitee sets their own name and password. Admins never handle passwords. */
export function AcceptInvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { user, acceptInvitation } = useAuth();
  const [form] = Form.useForm<AcceptFormValues>();
  const password = Form.useWatch('password', form) ?? '';
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [declined, setDeclined] = useState(false);

  const lookup = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => lookupInvitation(token),
    retry: false,
    staleTime: Infinity,
  });

  if (declined) {
    return (
      <Ended
        title="Invitation declined"
        subTitle="No account was created. You can close this page."
      />
    );
  }
  if (lookup.isLoading) {
    return (
      <Shell>
        <Card>
          <Skeleton active />
        </Card>
      </Shell>
    );
  }
  if (lookup.error || !lookup.data) {
    return getApiErrorStatus(lookup.error) === 404 ? (
      <Ended
        title="This invitation link isn't valid"
        subTitle="It may have been replaced by a newer link. Ask the person who invited you to send it again."
      />
    ) : (
      <Ended
        title="Something went wrong"
        subTitle="We couldn't load this invitation. Please try again in a moment."
      />
    );
  }

  const invite = lookup.data;
  if (invite.status === 'accepted') {
    return (
      <Ended
        status="success"
        title="You've already joined"
        subTitle={`This invitation to ${invite.companyName} has been used. Sign in to continue.`}
      />
    );
  }
  if (invite.status === 'expired') {
    return (
      <Ended
        status="warning"
        title="This invitation has expired"
        subTitle={`Ask an admin at ${invite.companyName} to resend it. Invitations are valid for 7 days.`}
      />
    );
  }
  if (invite.status !== 'pending') {
    return (
      <Ended
        title="This invitation is no longer valid"
        subTitle={`Ask an admin at ${invite.companyName} for a new one.`}
      />
    );
  }

  async function handleSubmit(values: AcceptFormValues) {
    setError(null);
    setSubmitting(true);
    try {
      await acceptInvitation(token, values.name.trim(), values.password);
      message.success(`Welcome to ${invite.companyName}!`);
      navigate('/', { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not create your account. Please try again.'));
      setSubmitting(false);
    }
  }

  function confirmDecline() {
    Modal.confirm({
      title: `Decline the invitation to ${invite.companyName}?`,
      content: 'The link stops working. Nothing is created.',
      okText: 'Decline',
      okButtonProps: { danger: true },
      onOk: async () => {
        await declineInvitation(token);
        setDeclined(true);
      },
    });
  }

  const inviter = invite.status === 'pending' ? invite.invitedBy : null;
  return (
    <Shell>
      <Card>
        <div className="mb-5 flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid h-11 w-11 flex-none place-items-center rounded-xl text-lg font-bold text-white"
            style={{ background: 'linear-gradient(135deg,#2f54eb,#722ed1)' }}
          >
            {invite.companyName.charAt(0).toUpperCase()}
          </span>
          <div>
            <Typography.Text type="secondary" className="text-[13px]">
              You've been invited to
            </Typography.Text>
            <Typography.Title level={1} className="!m-0 !text-[22px] !font-semibold !leading-7">
              {invite.companyName}
            </Typography.Title>
          </div>
        </div>

        {inviter && (
          <div className="mb-5 flex gap-3 rounded-lg border border-solid border-gray-200 bg-gray-50 p-3">
            <UserAvatar email={inviter.email} name={inviter.name} />
            <div className="min-w-0 text-[13px]">
              <div>
                <strong>{inviter.name}</strong> invited you as{' '}
                {invite.role === 'viewer' ? 'a' : 'an'} <RoleBadge role={invite.role} />
                {invite.groups.length > 0 && (
                  <>
                    {' '}
                    in <strong>{invite.groups.join(', ')}</strong>
                  </>
                )}
              </div>
              <div className="mt-1 text-gray-600">{ROLE_DESCRIPTIONS[invite.role]}</div>
              {invite.message && (
                <div className="mt-1 italic text-gray-700">“{invite.message}”</div>
              )}
            </div>
          </div>
        )}

        {user && (
          <Alert
            type="info"
            showIcon
            className="mb-4"
            message={`You're signed in as ${user.email}. Joining signs you in as ${invite.email} instead.`}
          />
        )}
        {error && <Alert type="error" showIcon className="mb-4" message={error} />}

        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
          disabled={submitting}
          requiredMark={false}
        >
          <Form.Item label="Work email">
            <Input
              value={invite.email}
              disabled
              prefix={<LockOutlined aria-hidden="true" />}
              aria-label="Work email"
            />
          </Form.Item>
          <Form.Item
            name="name"
            label="Full name"
            rules={[
              { required: true, whitespace: true, message: 'Please enter your name' },
              { max: 120, message: 'Name must be at most 120 characters' },
            ]}
          >
            <Input autoComplete="name" />
          </Form.Item>
          <Form.Item
            name="password"
            label="Create password"
            rules={[
              { required: true, message: 'Please choose a password' },
              { min: 8, message: 'Password must be at least 8 characters' },
            ]}
            extra={<PasswordStrength password={password} />}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
            Join {invite.companyName}
          </Button>
        </Form>

        <Typography.Paragraph type="secondary" className="!mb-0 !mt-4 text-center text-[13px]">
          Invitation expires {formatRelative(invite.expiresAt)} · Not you?{' '}
          <Button type="link" size="small" className="!p-0 !text-[13px]" onClick={confirmDecline}>
            Decline
          </Button>
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary" className="!mb-0 !mt-1 text-center text-xs">
          You'll join as {ROLE_LABELS[invite.role]}. An admin can change this later.
        </Typography.Paragraph>
      </Card>
    </Shell>
  );
}
