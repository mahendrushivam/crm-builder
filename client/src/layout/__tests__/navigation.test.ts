import { describe, expect, it } from 'vitest';
import { activeNavKey, buildBreadcrumbs } from '../navigation';

describe('activeNavKey', () => {
  it.each([
    ['/', 'home'],
    ['/company/guidelines', 'guidelines'],
    ['/company/guidelines/12', 'guidelines'],
    ['/company/team', 'team'],
    ['/profile', 'profile'],
    ['/nope', ''],
  ])('%s → %s', (path, key) => {
    expect(activeNavKey(path)).toBe(key);
  });
});

describe('buildBreadcrumbs', () => {
  it('builds company › section crumbs', () => {
    expect(buildBreadcrumbs('/company/guidelines', 'Acme Inc', null)).toEqual([
      { label: 'Acme Inc', path: '/' },
      { label: 'Guidelines' },
    ]);
  });

  it('links the section and appends the page title on detail pages', () => {
    expect(buildBreadcrumbs('/company/guidelines/4', 'Acme Inc', 'Data Protection Policy')).toEqual(
      [
        { label: 'Acme Inc', path: '/' },
        { label: 'Guidelines', path: '/company/guidelines' },
        { label: 'Data Protection Policy' },
      ],
    );
  });

  it('falls back while the company is loading', () => {
    expect(buildBreadcrumbs('/', undefined, null)).toEqual([
      { label: 'Company', path: '/' },
      { label: 'Home' },
    ]);
  });
});
