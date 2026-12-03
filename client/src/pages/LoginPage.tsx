import { useState } from 'react';
import { Form, Input, Typography, Alert } from 'antd';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { getApiErrorMessage, getApiErrorStatus } from '../api/errors';
import { Button, Card } from '../ui';

interface LoginFormValues {
  email: string;
  password: string;
}

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const destination = from && from.startsWith('/') && !from.startsWith('//') ? from : '/';
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to={destination} replace />;
  }

  async function handleSubmit(values: LoginFormValues) {
    setError(null);
    setSubmitting(true);
    try {
      await login(values.email, values.password);
      navigate(destination, { replace: true });
    } catch (error) {
      // A 429 means rate-limited and a 403 a deactivated account, not wrong credentials.
      const status = getApiErrorStatus(error);
      setError(
        status === 429
          ? getApiErrorMessage(error, 'Too many login attempts. Please try again later.')
          : status === 403
            ? getApiErrorMessage(error, 'This account has been deactivated.')
            : 'Invalid email or password',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-screen items-center justify-center bg-gray-50">
      <Card className="w-full max-w-sm">
        <Typography.Title level={3} className="mb-6 text-center">
          CRM Builder
        </Typography.Title>
        {error && <Alert type="error" message={error} className="mb-4" showIcon />}
        <Form layout="vertical" onFinish={handleSubmit} disabled={submitting}>
          <Form.Item
            name="email"
            label="Email"
            rules={[{ required: true, message: 'Email is required' }]}
          >
            <Input autoComplete="email" />
          </Form.Item>
          <Form.Item
            name="password"
            label="Password"
            rules={[{ required: true, message: 'Password is required' }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" block loading={submitting}>
              Log in
            </Button>
          </Form.Item>
        </Form>
        <div className="flex items-center justify-between">
          <Link to="/signup">Create a company</Link>
          <Link to="/forgot-password">Forgot password?</Link>
        </div>
      </Card>
    </div>
  );
}
