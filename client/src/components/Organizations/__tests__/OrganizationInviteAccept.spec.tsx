import '@testing-library/jest-dom/extend-expect';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import OrganizationInviteAccept from '../OrganizationInviteAccept';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/organizations/:organizationId" element={<OrganizationInviteAccept />} />
        <Route path="/organizations" element={<OrganizationInviteAccept />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('OrganizationInviteAccept', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn() as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('accepts an invitation and shows the organization name and role', async () => {
    const fetchMock = global.fetch as unknown as jest.Mock;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/organizations/org-1/accept') && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                organizationId: 'org-1',
                userId: 'u1',
                role: 'member',
                status: 'active',
              }),
            ),
        });
      }
      if (url.endsWith('/api/organizations/org-1')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({ id: 'org-1', name: 'Acme Corp' })),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        text: () => Promise.resolve(JSON.stringify({ error: 'Organization not found' })),
      });
    });

    renderAt('/organizations/org-1');
    expect(screen.getByTestId('organization-invite')).toHaveTextContent('org-1');

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_organization_invite_accept' }));
    expect(await screen.findByText('com_ui_organization_invite_accepted')).toBeInTheDocument();
    expect(await screen.findByText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByText(/com_ui_organization_invite_role/)).toHaveTextContent('member');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/organizations/org-1/accept'),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(
      screen.getByRole('link', { name: 'com_ui_organization_invite_go_home' }),
    ).toHaveAttribute('href', '/c/new');
  });

  it('shows the server error when acceptance fails', async () => {
    const fetchMock = global.fetch as unknown as jest.Mock;
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      text: () => Promise.resolve(JSON.stringify({ error: 'Invitation is not active' })),
    });

    renderAt('/organizations/org-2');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_organization_invite_accept' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Invitation is not active'),
    );
  });

  it('shows the missing-organization state when no id is in the route', () => {
    renderAt('/organizations');
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_organization_invite_missing');
    expect(
      screen.queryByRole('button', { name: 'com_ui_organization_invite_accept' }),
    ).not.toBeInTheDocument();
  });
});
