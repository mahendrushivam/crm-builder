import { useState } from 'react';
import { Form, Input, Typography, Alert } from 'antd';
import { Link } from 'react-router-dom';
import { forgotPassword } from '../api/auth';
import { Button, Card } from '../ui';

interface ForgotPasswordFormValues {
  email: string;
}

export function ForgotPasswordPage() {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(values: ForgotPasswordFormValues) {
    setSubmitting(true);
    try {
      await forgotPassword(values.email);
    } finally {
      setSubmitting(false);
      setSubmitted(true);
    }
  }

  return (
    <div className="flex h-screen items-center justify-center bg-gray-50">
      <Card className="w-full max-w-sm">
        <Typography.Title level={3} className="mb-6 text-center">
          Forgot password
        </Typography.Title>
        {submitted ? (
          <Alert
            type="success"
            showIcon
            message="If an account with that email exists, a reset link has been sent."
          />
        ) : (
          <Form layout="vertical" onFinish={handleSubmit} disabled={submitting}>
            <Form.Item
              name="email"
              label="Email"
              rules={[{ required: true, message: 'Email is required' }]}
            >
              <Input autoComplete="email" />
            </Form.Item>
            <Form.Item>
              <Button type="primary" htmlType="submit" block loading={submitting}>
                Send reset link
              </Button>
            </Form.Item>
          </Form>
        )}
        <div className="text-center">
          <Link to="/login">Back to login</Link>
        </div>
      </Card>
    </div>
  );
}
