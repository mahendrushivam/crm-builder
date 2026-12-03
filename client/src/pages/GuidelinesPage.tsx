import { useEffect, useState } from 'react';
import { Alert, Card, Input, Segmented, Select, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { getApiErrorMessage } from '../api/errors';
import {
  useAcknowledgeGuideline,
  useCategories,
  useCompany,
  useGuidelineSummary,
  useGuidelines,
  useInvalidateGuidelines,
} from '../api/queries';
import { usePermission } from '../auth/usePermission';
import { CategoryPanel, type LibraryView } from '../components/CategoryPanel';
import { GuidelinesTable } from '../components/GuidelinesTable';
import { ManageCategoriesModal } from '../components/ManageCategoriesModal';
import { UploadGuidelineDrawer } from '../components/UploadGuidelineDrawer';
import { useGuidelineActions } from '../components/useGuidelineActions';
import { usePageTitle } from '../layout/pageTitleContext';
import { useIsMobile } from '../layout/useIsMobile';
import { Button, EmptyState, PageHeader } from '../ui';

const DEFAULT_PAGE_SIZE = 20;

type AckFilter = 'all' | 'needs-ack';

export function GuidelinesPage() {
  usePageTitle('Guidelines');
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const { data: company } = useCompany();
  const { data: summary } = useGuidelineSummary();
  const { data: categories = [] } = useCategories();
  const invalidate = useInvalidateGuidelines();
  const acknowledge = useAcknowledgeGuideline();
  const actions = useGuidelineActions();
  // Editors can add guidelines only to categories whose editor groups they're in (M5).
  const canCreate = usePermission('guidelines.create') && categories.some((c) => c.canEdit);
  const canSeeArchived = usePermission('guidelines.viewArchived');
  const canManageCategories = usePermission('categories.manage');
  const canSeeDrafts = usePermission('guidelines.edit');
  const [managingCategories, setManagingCategories] = useState(false);

  // URL is the source of truth (shareable, back-button friendly).
  const search = params.get('search') ?? '';
  const categoryId = Number(params.get('category')) || undefined;
  const legacyOverdue = params.get('filter') === 'overdue'; // M1 links used ?filter=overdue
  const rawView = params.get('view') ?? (legacyOverdue ? 'overdue' : null);
  const view: LibraryView | undefined =
    rawView === 'overdue' || (rawView === 'archived' && canSeeArchived) || (rawView === 'drafts' && canSeeDrafts)
      ? rawView
      : undefined;
  const ackFilter: AckFilter =
    params.get('filter') === 'needs-ack' && view !== 'archived' && view !== 'drafts' ? 'needs-ack' : 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const drawerOpen = params.get('new') === '1' && canCreate;

  const [searchInput, setSearchInput] = useState(search);
  useEffect(() => setSearchInput(search), [search]);

  const { data, isFetching, isLoading } = useGuidelines({
    search: search || undefined,
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    needsMyAck: ackFilter === 'needs-ack' || undefined,
    reviewOverdue: view === 'overdue' || undefined,
    categoryId,
    status: view === 'archived' ? 'archived' : view === 'drafts' ? 'drafts' : undefined,
  });

  function updateParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setParams(next);
  }

  async function handleAcknowledge(id: number) {
    try {
      await acknowledge.mutateAsync(id);
      message.success('Acknowledged');
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Failed to acknowledge guideline'));
    }
  }

  const selectedCategory = categories.find((c) => c.id === categoryId);
  const totalPublished = categories.reduce((sum, c) => sum + c.guidelineCount, 0);
  const hasFilters = Boolean(search) || ackFilter !== 'all' || Boolean(categoryId) || Boolean(view);

  const emptyState =
    view === 'archived' ? (
      <EmptyState message="Nothing archived" description="Archived guidelines appear here and can be restored." />
    ) : view === 'drafts' ? (
      <EmptyState
        message="No drafts"
        description="Drafts of new guidelines and new versions you can work on appear here."
      />
    ) : hasFilters ? (
      <EmptyState
        message="No guidelines match"
        description="Try a different search, category or filter."
        action={
          <Button
            type="default"
            onClick={() => updateParams({ search: null, filter: null, category: null, view: null, page: null })}
          >
            Clear filters
          </Button>
        }
      />
    ) : (
      <EmptyState
        message="No guidelines uploaded yet"
        description={
          canCreate
            ? 'Upload your first policy so your team can read and acknowledge it.'
            : 'When guidelines are shared with you, they appear here.'
        }
        action={
          canCreate ? (
            <Button icon={<PlusOutlined />} onClick={() => updateParams({ new: '1' })}>
              New guideline
            </Button>
          ) : undefined
        }
      />
    );

  const heading =
    view === 'archived'
      ? 'Archived'
      : view === 'overdue'
        ? 'Review overdue'
        : view === 'drafts'
          ? 'Drafts'
          : (selectedCategory?.name ?? 'Guidelines');

  return (
    <div>
      <PageHeader
        title="Guidelines"
        description={
          canManageCategories
            ? `Policies and documents for everyone at ${company?.name ?? 'your company'}.`
            : `${summary?.total ?? 0} guideline${summary?.total === 1 ? '' : 's'} shared with you at ${company?.name ?? 'your company'}.`
        }
        actions={
          canCreate ? (
            <Button icon={<PlusOutlined />} onClick={() => updateParams({ new: '1' })}>
              New guideline
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col items-start gap-4 lg:flex-row">
        {!isMobile && (
          <CategoryPanel
            categories={categories}
            selectedCategoryId={categoryId}
            view={view}
            summary={summary}
            totalPublished={totalPublished}
            canSeeArchived={canSeeArchived}
            canSeeDrafts={canSeeDrafts}
            canManage={canManageCategories}
            onSelectCategory={(id) => updateParams({ category: id ? String(id) : null, page: null })}
            onSelectView={(next) => updateParams({ view: next ?? null, filter: null, page: null })}
            onManage={() => setManagingCategories(true)}
          />
        )}

        <Card styles={{ body: { padding: 0 } }} className="w-full min-w-0 flex-1 overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-0 border-b border-solid border-gray-100 p-3">
            {!isMobile && <Typography.Text strong>{heading}</Typography.Text>}
            <Input.Search
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              onSearch={(value) => updateParams({ search: value.trim(), page: null })}
              allowClear
              placeholder="Search title or description"
              aria-label="Search guidelines"
              className={isMobile ? 'w-full' : '!w-64'}
            />
            {isMobile && (
              <Select
                value={view ? `view:${view}` : categoryId ? `category:${categoryId}` : 'all'}
                onChange={(value: string) => {
                  const [kind, id] = value.split(':');
                  updateParams({
                    category: kind === 'category' ? id : null,
                    view: kind === 'view' ? id : null,
                    page: null,
                  });
                }}
                aria-label="Category or view"
                className="w-full"
                options={[
                  { value: 'all', label: 'All guidelines' },
                  ...categories.map((c) => ({ value: `category:${c.id}`, label: c.name })),
                  ...(canSeeDrafts ? [{ value: 'view:drafts', label: 'Drafts' }] : []),
                  { value: 'view:overdue', label: 'Review overdue' },
                  ...(canSeeArchived ? [{ value: 'view:archived', label: 'Archived' }] : []),
                ]}
              />
            )}
            {view !== 'archived' && view !== 'drafts' && (
              <Segmented<AckFilter>
                value={ackFilter}
                onChange={(value) => updateParams({ filter: value === 'all' ? null : value, page: null })}
                options={[
                  { value: 'all', label: 'All' },
                  {
                    value: 'needs-ack',
                    label: `Needs my acknowledgment${summary ? ` (${summary.pending})` : ''}`,
                  },
                ]}
              />
            )}
            {data && (
              <Typography.Text type="secondary" className="ml-auto" aria-live="polite">
                {data.total} {data.total === 1 ? 'guideline' : 'guidelines'}
              </Typography.Text>
            )}
          </div>
          {view === 'archived' && (
            <Alert
              type="info"
              showIcon
              banner
              message="Archived guidelines are hidden from your team. Restore one to make it visible again."
            />
          )}
          <div className={isMobile ? 'px-3' : ''}>
            <GuidelinesTable
              guidelines={data?.items ?? []}
              loading={isLoading || (isFetching && !data)}
              memberCount={data?.memberCount ?? null}
              total={data?.total ?? 0}
              page={page}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={(next) => updateParams({ page: next === 1 ? null : String(next) })}
              onAcknowledge={handleAcknowledge}
              onAction={actions.run}
              compact={isMobile}
              archivedView={view === 'archived'}
              emptyState={emptyState}
            />
          </div>
        </Card>
      </div>

      <UploadGuidelineDrawer
        open={drawerOpen}
        defaultCategoryId={categoryId}
        onClose={() => updateParams({ new: null })}
        onUploaded={() => {
          invalidate();
          updateParams({ new: null, page: null, filter: null, search: null, view: null });
        }}
      />
      <ManageCategoriesModal
        open={managingCategories}
        categories={categories}
        onClose={() => setManagingCategories(false)}
      />
      {actions.modals}
    </div>
  );
}
