import { useState } from 'react';
import { Alert, Form, Input, Modal, message } from 'antd';
import { resendInvitation } from '../../api/invitations';
import { getApiErrorMessage } from '../../api/errors';
import type { Invitation } from '../../types';
import { deliveryView } from './DeliveryStatus';

/** "Fix & resend" (mock 13): correct a mistyped address and send a fresh link. */
export function FixResendModal({
  invitation,
  onClose,
  onSent,
}: {
  invitation: Invitation | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const [form] = Form.useForm<{ email: string }>();
  const [sending, setSending] = useState(false);

  async function submit({ email }: { email: string }) {
    if (!invitation) return;
    setSending(true);
    try {
      const next = email.trim().toLowerCase();
      await resendInvitation(invitation.id, next !== invitation.email ? next : undefined);
      message.success(`Invitation sent to ${next}`);
      onSent();
      onClose();
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not resend the invitation'));
    } finally {
      setSending(false);
    }
  }

  const view = invitation ? deliveryView(invitation) : null;
  return (
    <Modal
      open={invitation !== null}
      title="Fix address and resend"
      okText="Resend invitation"
      onOk={() => form.submit()}
      confirmLoading={sending}
      onCancel={onClose}
      destroyOnHidden
    >
      {invitation && (
        <>
          {view?.tone === 'error' && (
            <Alert
              type="warning"
              showIcon
              className="mb-4"
              message={`${invitation.email}: ${view.note}`}
            />
          )}
          <Form
            form={form}
            layout="vertical"
            initialValues={{ email: invitation.email }}
            onFinish={submit}
          >
            <Form.Item
              name="email"
              label="Email address"
              rules={[
                { required: true, message: 'Enter an email address' },
                { type: 'email', message: "That doesn't look like an email address" },
              ]}
              extra="A new link is sent; the old one stops working."
            >
              <Input autoComplete="off" />
            </Form.Item>
          </Form>
        </>
      )}
    </Modal>
  );
}
