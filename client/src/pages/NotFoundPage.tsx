import { Card } from 'antd';
import { usePageTitle } from '../layout/pageTitleContext';
import { PATHS } from '../layout/navigation';
import { EmptyState, LinkButton } from '../ui';

export function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <Card>
      <EmptyState
        message="Page not found"
        description="The page you're looking for doesn't exist or has moved."
        action={<LinkButton to={PATHS.home}>Go to Home</LinkButton>}
      />
    </Card>
  );
}
