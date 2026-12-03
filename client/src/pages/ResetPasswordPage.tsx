import { useState } from 'react';
import { Form, Input, Typography, Alert } from 'antd';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { resetPassword } from '../api/auth';
import { Button, Card } from '../ui';

interface ResetPasswordFormValues {
  password: string;
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(values: ResetPasswordFormValues) {
    setError(null);
    setSubmitting(true);
    try {
      await resetPassword(token, values.password);
      navigate('/login');
    } catch {
      setError('This reset link is invalid or has expired.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-screen items-center justify-center bg-gray-50">
      <Card className="w-full max-w-sm">
        <Typography.Title level={3} className="mb-6 text-center">
          Reset password
        </Typography.Title>
        {!token && (
          <Alert type="error" message="Missing reset token." className="mb-4" showIcon />
        )}
        {error && <Alert type="error" message={error} className="mb-4" showIcon />}
        <Form layout="vertical" onFinish={handleSubmit} disabled={submitting || !token}>
          <Form.Item
            name="password"
            label="New password"
            rules={[
              { required: true, message: 'Password is required' },
              { min: 8, message: 'Password must be at least 8 characters' },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" block loading={submitting}>
              Reset password
            </Button>
          </Form.Item>
        </Form>
        <div className="text-center">
          <Link to="/login">Back to login</Link>
        </div>
      </Card>
    </div>
  );
}
