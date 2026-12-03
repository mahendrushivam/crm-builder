import { useEffect, useState } from 'react';
import { Form, Input, message } from 'antd';
import { getCompany, updateCompany } from '../api/companies';
import type { Company } from '../types';
import { Button, Card, PageHeader } from '../ui';
import { usePageTitle } from '../layout/pageTitleContext';

interface CompanyFormValues {
  name: string;
}

export function CompanyPage() {
  usePageTitle('Settings');
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm<CompanyFormValues>();

  useEffect(() => {
    getCompany()
      .then((data) => {
        setCompany(data);
        form.setFieldsValue({ name: data.name });
      })
      .finally(() => setLoading(false));
  }, [form]);

  async function handleSubmit(values: CompanyFormValues) {
    setSubmitting(true);
    try {
      const updated = await updateCompany(values.name);
      setCompany(updated);
      message.success('Company updated');
    } catch {
      message.error('Failed to update company');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Company settings"
        description="Your company's name as your team sees it."
      />
      <Card loading={loading} className="max-w-md">
        {company && (
          <Form layout="vertical" form={form} onFinish={handleSubmit} disabled={submitting}>
            <Form.Item
              name="name"
              label="Company name"
              rules={[{ required: true, message: 'Company name is required' }]}
            >
              <Input />
            </Form.Item>
            <Form.Item>
              <Button type="primary" htmlType="submit" loading={submitting}>
                Save
              </Button>
            </Form.Item>
          </Form>
        )}
      </Card>
    </div>
  );
}
