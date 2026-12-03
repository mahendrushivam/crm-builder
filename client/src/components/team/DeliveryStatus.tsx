import type { ReactNode } from 'react';
import { Tag } from 'antd';
import {
  CheckOutlined,
  ClockCircleOutlined,
  LinkOutlined,
  SendOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { formatRelative } from '../../lib/format';
import type { Invitation } from '../../types';

/** Delivery problems that need an Admin to fix the address (mock 13 "Needs attention"). */
export const FAILED_DELIVERY = ['bounced', 'blocked', 'complained', 'failed'] as const;

export function needsFix(invitation: Invitation): boolean {
  return (
    invitation.state === 'pending' &&
    invitation.delivery !== null &&
    (FAILED_DELIVERY as readonly string[]).includes(invitation.delivery.status)
  );
}

interface DeliveryView {
  tag: ReactNode;
  /** One line under the address explaining where things stand. */
  note: ReactNode;
  tone: 'normal' | 'error';
}

/** How an invitation email is doing, from the outbox status and Brevo webhooks. */
export function deliveryView(invitation: Invitation): DeliveryView {
  const d = invitation.delivery;
  if (!d) {
    return {
      tag: <Tag icon={<LinkOutlined />}>Link only</Tag>,
      note: 'Invite link shared directly, no email sent',
      tone: 'normal',
    };
  }
  switch (d.status) {
    case 'queued':
      return d.attempts > 0
        ? {
            tag: (
              <Tag color="orange" icon={<ClockCircleOutlined />}>
                Queued · retry {Math.min(d.attempts + 1, d.maxAttempts)} of {d.maxAttempts}
              </Tag>
            ),
            note: `${d.lastError ?? 'Sending failed'}${d.nextAttemptAt ? ` · next try ${formatRelative(d.nextAttemptAt)}` : ''}`,
            tone: 'normal',
          }
        : {
            tag: <Tag icon={<ClockCircleOutlined />}>Queued</Tag>,
            note: 'Waiting to be sent',
            tone: 'normal',
          };
    case 'sending':
      return {
        tag: <Tag icon={<ClockCircleOutlined />}>Sending</Tag>,
        note: 'Sending now',
        tone: 'normal',
      };
    case 'sent':
      return {
        tag: (
          <Tag color="blue" icon={<SendOutlined />}>
            Sent
          </Tag>
        ),
        note: 'Sent · awaiting delivery report',
        tone: 'normal',
      };
    case 'deferred':
      return {
        tag: (
          <Tag color="orange" icon={<ClockCircleOutlined />}>
            Delayed
          </Tag>
        ),
        note: d.lastError ?? 'The receiving server asked us to try again later',
        tone: 'normal',
      };
    case 'delivered':
      return {
        tag: (
          <Tag color="green" icon={<CheckOutlined />}>
            Delivered
          </Tag>
        ),
        note: 'Not yet accepted',
        tone: 'normal',
      };
    case 'bounced':
    case 'blocked':
    case 'complained':
    case 'failed': {
      const label = {
        bounced: 'Bounced',
        blocked: 'Blocked',
        complained: 'Marked as spam',
        failed: 'Not sent',
      }[d.status];
      return {
        tag: (
          <Tag color="red" icon={<WarningOutlined />}>
            {label}
          </Tag>
        ),
        note: d.lastError ?? 'The email could not be delivered. Check the address.',
        tone: 'error',
      };
    }
  }
}
