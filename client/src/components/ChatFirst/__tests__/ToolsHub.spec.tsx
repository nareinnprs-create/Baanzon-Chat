import { RecoilRoot } from 'recoil';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import ToolsHub from '../ToolsHub';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('ToolsHub', () => {
  beforeEach(() => {
    localStorage.clear();
    mockNavigate.mockReset();
  });

  it('searches tools, filters categories and opens a workspace', () => {
    render(
      <MemoryRouter>
        <RecoilRoot>
          <ToolsHub />
        </RecoilRoot>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('tools-hub-tool-study')).toBeInTheDocument();
    expect(screen.getByTestId('tools-hub-tool-office')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('tools-hub-search'), { target: { value: 'invoice' } });
    expect(screen.queryByTestId('tools-hub-tool-study')).not.toBeInTheDocument();
    expect(screen.getByTestId('tools-hub-tool-office')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tools-hub-use-office'));
    expect(mockNavigate).toHaveBeenCalledWith('/c/new');
  });

  it('selects a role mode and shows recommended tools', () => {
    render(
      <MemoryRouter>
        <RecoilRoot>
          <ToolsHub />
        </RecoilRoot>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('tools-hub-role-student'));
    expect(screen.getByTestId('tools-hub-role-student')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Recommended for Student')).toBeInTheDocument();
    expect(screen.getByTestId('tools-hub-recommended-study')).toBeInTheDocument();
    expect(localStorage.getItem('baanzon.chatFirst.role')).toContain('student');
  });
});
