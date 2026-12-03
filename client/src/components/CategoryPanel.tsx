import { Card, Typography } from 'antd';
import {
  ClockCircleOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  FormOutlined,
  InboxOutlined,
  LockOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import type { Category, GuidelineSummary } from '../types';

export type LibraryView = 'overdue' | 'archived' | 'drafts';

interface CategoryPanelProps {
  categories: Category[];
  selectedCategoryId?: number;
  view?: LibraryView;
  summary?: GuidelineSummary;
  totalPublished: number;
  canSeeArchived: boolean;
  canSeeDrafts: boolean;
  canManage: boolean;
  onSelectCategory: (id: number | undefined) => void;
  onSelectView: (view: LibraryView | undefined) => void;
  onManage: () => void;
}

function Item({
  active,
  icon,
  label,
  count,
  countTone,
  hint,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  /** Extra words for screen readers, e.g. "restricted". */
  hint?: string;
  count?: number | null;
  countTone?: 'danger';
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 py-2 text-left text-[13.5px] ${
          active
            ? 'bg-[#f0f5ff] font-semibold text-[#2f54eb]'
            : 'bg-transparent text-gray-800 hover:bg-gray-50'
        }`}
      >
        <span aria-hidden="true">{icon}</span>
        <span className="min-w-0 flex-1 truncate">
          {label}
          {hint && <span className="sr-only"> ({hint})</span>}
        </span>
        {count !== undefined && count !== null && (
          <span
            className={`text-xs ${countTone === 'danger' && count > 0 ? 'text-red-700' : 'text-gray-600'}`}
          >
            {count}
          </span>
        )}
      </button>
    </li>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <Typography.Text
      type="secondary"
      className="block px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider"
    >
      {children}
    </Typography.Text>
  );
}

/** Left-hand navigation of the library: categories and saved views (mock 02). */
export function CategoryPanel({
  categories,
  selectedCategoryId,
  view,
  summary,
  totalPublished,
  canSeeArchived,
  canSeeDrafts,
  canManage,
  onSelectCategory,
  onSelectView,
  onManage,
}: CategoryPanelProps) {
  const archivedTotal = categories.reduce((sum, c) => sum + (c.archivedCount ?? 0), 0);

  return (
    <Card
      size="small"
      className="w-full lg:w-[220px] lg:flex-none"
      styles={{ body: { padding: 8 } }}
    >
      <nav aria-label="Guideline categories">
        <SectionLabel>Categories</SectionLabel>
        <ul className="m-0 list-none p-0">
          <Item
            active={!selectedCategoryId && !view}
            icon={<FolderOpenOutlined />}
            label="All guidelines"
            count={totalPublished}
            onClick={() => {
              onSelectCategory(undefined);
              onSelectView(undefined);
            }}
          />
          {categories.map((category) => (
            <Item
              key={category.id}
              active={selectedCategoryId === category.id && !view}
              icon={category.visibility === 'restricted' ? <LockOutlined /> : <FolderOutlined />}
              label={category.name}
              hint={category.visibility === 'restricted' ? 'restricted' : undefined}
              count={category.guidelineCount}
              onClick={() => {
                onSelectView(undefined);
                onSelectCategory(category.id);
              }}
            />
          ))}
        </ul>
        <SectionLabel>Views</SectionLabel>
        <ul className="m-0 list-none p-0">
          {canSeeDrafts && (
            <Item
              active={view === 'drafts'}
              icon={<FormOutlined />}
              label="Drafts"
              count={summary?.drafts}
              onClick={() => onSelectView('drafts')}
            />
          )}
          <Item
            active={view === 'overdue'}
            icon={<ClockCircleOutlined />}
            label="Review overdue"
            count={summary?.reviewOverdue}
            countTone="danger"
            onClick={() => onSelectView('overdue')}
          />
          {canSeeArchived && (
            <Item
              active={view === 'archived'}
              icon={<InboxOutlined />}
              label="Archived"
              count={archivedTotal}
              onClick={() => onSelectView('archived')}
            />
          )}
        </ul>
        {canManage && (
          <div className="mt-1 border-0 border-t border-solid border-gray-100 pt-1">
            <ul className="m-0 list-none p-0">
              <Item
                active={false}
                icon={<SettingOutlined />}
                label="Manage categories"
                onClick={onManage}
              />
            </ul>
          </div>
        )}
      </nav>
    </Card>
  );
}
