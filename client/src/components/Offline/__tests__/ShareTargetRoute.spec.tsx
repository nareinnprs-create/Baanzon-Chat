import React, { useContext } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { AuthContext } from '~/hooks/AuthContext';
import ShareTargetRoute from '~/components/Offline/ShareTargetRoute';

const mockAuth = { isAuthenticated: true, isAuthReady: true };

jest.mock('~/hooks/AuthContext', () => {
  const ReactModule = jest.requireActual('react');
  return {
    AuthContext: ReactModule.createContext(undefined),
    AuthContextProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useAuthContext: () => mockAuth,
  };
});

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

const renderRoute = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/share" element={<ShareTargetRoute />} />
        <Route path="/login" element={<LocationProbe />} />
        <Route path="/c/new" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );

describe('ShareTargetRoute', () => {
  beforeEach(() => {
    mockAuth.isAuthenticated = true;
    mockAuth.isAuthReady = true;
  });

  it('previews shared content and dismisses to a new chat', () => {
    renderRoute('/share?title=Hello&text=World&url=https%3A%2F%2Fexample.com');

    expect(screen.getByTestId('share-target-preview')).toHaveTextContent(
      'Hello World https://example.com',
    );

    fireEvent.click(screen.getByTestId('share-target-dismiss'));
    expect(screen.getByTestId('location')).toHaveTextContent('/c/new');
  });

  it('redirects unauthenticated visitors to login with redirect_to preserving the shared query', () => {
    mockAuth.isAuthenticated = false;
    renderRoute('/share?title=Hello&text=World');

    const location = screen.getByTestId('location').textContent ?? '';
    expect(location.startsWith('/login?')).toBe(true);
    const redirectTo = new URLSearchParams(location.split('?')[1]).get('redirect_to');
    expect(redirectTo).toBe('/share?title=Hello&text=World');
  });

  it('waits for auth readiness before deciding', () => {
    mockAuth.isAuthReady = false;
    renderRoute('/share?text=Hello');

    expect(screen.getByRole('status')).toHaveTextContent('Loading...');
    expect(screen.queryByTestId('share-target')).not.toBeInTheDocument();
  });

  it('falls back to a new chat when no share params are present', () => {
    renderRoute('/share');
    expect(screen.getByTestId('location')).toHaveTextContent('/c/new');
  });

  it('works when already inside an auth context', () => {
    const Existing = () => {
      const value = useContext(AuthContext);
      return value == null ? null : <ShareTargetRoute />;
    };
    render(
      <MemoryRouter initialEntries={['/share?text=Inside']}>
        <AuthContext.Provider value={{ isAuthenticated: true, isAuthReady: true } as never}>
          <Routes>
            <Route path="/share" element={<Existing />} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('share-target-preview')).toHaveTextContent('Inside');
  });
});
