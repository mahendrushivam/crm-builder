import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CompanyPage } from '../CompanyPage';
import * as companiesApi from '../../api/companies';

vi.mock('../../api/companies');

const mockedCompaniesApi = vi.mocked(companiesApi);

describe('CompanyPage', () => {
  it('renders the company name', async () => {
    mockedCompaniesApi.getCompany.mockResolvedValue({
      id: 1,
      name: 'Acme',
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    render(<CompanyPage />);

    await waitFor(() => expect(screen.getByDisplayValue('Acme')).toBeInTheDocument());
  });

  it('saves an updated company name', async () => {
    mockedCompaniesApi.getCompany.mockResolvedValue({
      id: 1,
      name: 'Acme',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    mockedCompaniesApi.updateCompany.mockResolvedValue({
      id: 1,
      name: 'Acme Corp',
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    render(<CompanyPage />);

    const input = await screen.findByDisplayValue('Acme');
    await userEvent.clear(input);
    await userEvent.type(input, 'Acme Corp');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mockedCompaniesApi.updateCompany).toHaveBeenCalledWith('Acme Corp'));
  });
});
