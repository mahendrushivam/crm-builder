import { useState } from 'react';
import { Form, Input, Typography, Alert } from 'antd';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { getApiErrorMessage } from '../api/errors';
import { Button, Card } from '../ui';

interface SignupFormValues {
  companyName: string;
  name?: string;
  email: string;
  password: string;
}

export function SignupPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(values: SignupFormValues) {
    setError(null);
    setSubmitting(true);
    try {
      await register(
        values.companyName,
        values.email,
        values.password,
        values.name?.trim() || undefined,
      );
      navigate('/');
    } catch (error) {
      setError(
        getApiErrorMessage(
          error,
          'Could not create your account. The email may already be in use.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-screen items-center justify-center bg-gray-50">
      <Card className="w-full max-w-sm">
        <Typography.Title level={3} className="mb-6 text-center">
          Create your company
        </Typography.Title>
        {error && <Alert type="error" message={error} className="mb-4" showIcon />}
        <Form layout="vertical" onFinish={handleSubmit} disabled={submitting}>
          <Form.Item
            name="companyName"
            label="Company name"
            rules={[{ required: true, message: 'Company name is required' }]}
          >
            <Input autoComplete="organization" />
          </Form.Item>
          <Form.Item
            name="name"
            label="Your name"
            rules={[{ max: 120, message: 'Name must be at most 120 characters' }]}
          >
            <Input autoComplete="name" />
          </Form.Item>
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
            rules={[
              { required: true, message: 'Password is required' },
              { min: 8, message: 'Password must be at least 8 characters' },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" block loading={submitting}>
              Sign up
            </Button>
          </Form.Item>
        </Form>
        <div className="text-center">
          <Link to="/login">Already have an account? Log in</Link>
        </div>
      </Card>
    </div>
  );
}
