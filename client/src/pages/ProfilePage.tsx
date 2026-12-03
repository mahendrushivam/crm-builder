import { useState } from 'react';
import { Form, Input, message } from 'antd';
import { updateProfile } from '../api/auth';
import { getApiErrorMessage, getApiErrorStatus } from '../api/errors';
import { useAuth } from '../auth/useAuth';
import { Button, Card, PageHeader, RoleBadge } from '../ui';
import { usePageTitle } from '../layout/pageTitleContext';
import { ROLE_DESCRIPTIONS } from '../lib/format';

interface NameFormValues {
  name: string;
}

interface AccountFormValues {
  email?: string;
  newPassword?: string;
  currentPassword: string;
}

export function ProfilePage() {
  usePageTitle('My profile');
  const { user, updateUser } = useAuth();
  const [nameForm] = Form.useForm<NameFormValues>();
  const [form] = Form.useForm<AccountFormValues>();
  const [savingName, setSavingName] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleName(values: NameFormValues) {
    setSavingName(true);
    try {
      updateUser(await updateProfile({ name: values.name.trim() }));
      message.success('Name saved');
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not save your name'));
    } finally {
      setSavingName(false);
    }
  }

  async function handleSubmit(values: AccountFormValues) {
    setSubmitting(true);
    try {
      const updated = await updateProfile({
        email: values.email && values.email !== user?.email ? values.email : undefined,
        newPassword: values.newPassword || undefined,
        currentPassword: values.currentPassword,
      });
      updateUser(updated);
      message.success(
        values.newPassword ? 'Saved. Other devices have been signed out.' : 'Profile updated',
      );
      form.resetFields(['currentPassword', 'newPassword']);
    } catch (error) {
      message.error(
        getApiErrorStatus(error) === 401
          ? 'Your current password is incorrect'
          : getApiErrorMessage(error, 'Failed to update profile'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="My profile"
        description="How you appear to your team, and how you sign in."
      />
      <div className="flex max-w-md flex-col gap-4">
        <Card title="Your name" size="small">
          <Form
            layout="vertical"
            form={nameForm}
            initialValues={{ name: user?.name ?? '' }}
            onFinish={handleName}
            disabled={savingName}
            requiredMark={false}
          >
            <Form.Item
              name="name"
              label="Full name"
              extra="Shown to your team instead of your email address."
              rules={[
                { required: true, whitespace: true, message: 'Please enter your name' },
                { max: 120, message: 'Name must be at most 120 characters' },
              ]}
            >
              <Input autoComplete="name" />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={savingName}>
              Save name
            </Button>
          </Form>
          {user && (
            <div className="mt-4 flex items-center gap-2 text-[13px] text-gray-600">
              Role: <RoleBadge role={user.role} /> {ROLE_DESCRIPTIONS[user.role]}
            </div>
          )}
        </Card>

        <Card title="Email and password" size="small">
          <Form
            layout="vertical"
            form={form}
            initialValues={{ email: user?.email }}
            onFinish={handleSubmit}
            disabled={submitting}
          >
            <Form.Item name="email" label="Email">
              <Input autoComplete="email" />
            </Form.Item>
            <Form.Item
              name="newPassword"
              label="New password"
              extra="Changing it signs you out on other devices."
            >
              <Input.Password
                autoComplete="new-password"
                placeholder="Leave blank to keep current"
              />
            </Form.Item>
            <Form.Item
              name="currentPassword"
              label="Current password"
              rules={[{ required: true, message: 'Current password is required' }]}
            >
              <Input.Password autoComplete="current-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={submitting}>
              Save
            </Button>
          </Form>
        </Card>
      </div>
    </div>
  );
}
