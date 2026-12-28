import { fireEvent, render, screen } from '@testing-library/react';
import MemoryCreateDialog from '../MemoryCreateDialog';

const mockCreateMemory = jest.fn();
const mockShowToast = jest.fn();
const openLabel = 'open';

jest.mock('~/data-provider', () => ({
  useMemoriesQuery: () => ({ data: { memories: [] } }),
  useCreateMemoryMutation: (options: { onSuccess?: () => void; onError?: (e: Error) => void }) => ({
    mutate: (payload: unknown) => {
      mockCreateMemory(payload);
      options.onSuccess?.();
    },
    isLoading: false,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: () => true,
}));

jest.mock('~/utils/memory', () => {
  const actual = jest.requireActual('~/utils/memory');
  return {
    ...actual,
    getMemoryApiErrorMessage: (error: Error, fallback: string) => fallback,
  };
});

jest.mock('@librechat/client', () => ({
  OGDialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  OGDialogTemplate: ({ main, buttons }: { main: React.ReactNode; buttons: React.ReactNode }) => (
    <div>
      {main}
      {buttons}
    </div>
  ),
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  FieldMessage: () => null,
  Label: ({ children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...props}>{children}</label>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Spinner: () => null,
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
  useToastContext: () => ({ showToast: mockShowToast }),
}));

describe('MemoryCreateDialog metadata fields', () => {
  beforeEach(() => {
    mockCreateMemory.mockClear();
    mockShowToast.mockClear();
  });

  it('renders optional metadata fields and sends them on create', () => {
    render(
      <MemoryCreateDialog open onOpenChange={jest.fn()}>
        <button type="button">{openLabel}</button>
      </MemoryCreateDialog>,
    );

    fireEvent.change(screen.getByLabelText('com_ui_key'), { target: { value: 'city' } });
    fireEvent.change(screen.getByLabelText('com_ui_value'), { target: { value: 'Pune' } });
    fireEvent.change(screen.getByLabelText('com_citation_source'), {
      target: { value: 'user' },
    });
    fireEvent.change(screen.getByLabelText('com_ui_confidence'), { target: { value: '0.8' } });
    fireEvent.change(screen.getByLabelText('com_files_expires'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('com_ui_metadata'), {
      target: { value: '{"tags":["home"]}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_create_memory' }));

    expect(mockCreateMemory).toHaveBeenCalledWith({
      key: 'city',
      value: 'Pune',
      source: 'user',
      confidence: 0.8,
      expiresInDays: 7,
      metadata: { tags: ['home'] },
    });
  });

  it('merges the project field into metadata.projectId on create', () => {
    render(
      <MemoryCreateDialog open onOpenChange={jest.fn()}>
        <button type="button">{openLabel}</button>
      </MemoryCreateDialog>,
    );

    fireEvent.change(screen.getByLabelText('com_ui_key'), { target: { value: 'apollo_note' } });
    fireEvent.change(screen.getByLabelText('com_ui_value'), {
      target: { value: 'ships in March' },
    });
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'apollo' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_create_memory' }));

    expect(mockCreateMemory).toHaveBeenCalledWith({
      key: 'apollo_note',
      value: 'ships in March',
      metadata: { projectId: 'apollo' },
    });
  });

  it('shows an error and does not create when metadata JSON is invalid', () => {
    render(
      <MemoryCreateDialog open onOpenChange={jest.fn()}>
        <button type="button">{openLabel}</button>
      </MemoryCreateDialog>,
    );

    fireEvent.change(screen.getByLabelText('com_ui_key'), { target: { value: 'city' } });
    fireEvent.change(screen.getByLabelText('com_ui_value'), { target: { value: 'Pune' } });
    fireEvent.change(screen.getByLabelText('com_ui_metadata'), { target: { value: '{bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_create_memory' }));

    expect(mockCreateMemory).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', message: expect.stringContaining('Metadata') }),
    );
  });
});
