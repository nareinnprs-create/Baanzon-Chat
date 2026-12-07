import React from 'react';
import '@testing-library/jest-dom';
import { dataService } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PhoneRequired from '../PhoneRequired';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('librechat-data-provider', () => ({
  ...jest.requireActual('librechat-data-provider'),
  dataService: { updatePhone: jest.fn() },
}));

const updatePhone = dataService.updatePhone as jest.Mock;

function renderGate() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PhoneRequired onDone={jest.fn()} onSignOut={jest.fn()} />
    </QueryClientProvider>,
  );
}

describe('PhoneRequired', () => {
  beforeEach(() => {
    updatePhone.mockReset();
    /** Pin the region so the dial code does not follow the jsdom locale. */
    Object.defineProperty(window.navigator, 'language', {
      value: 'en-IN',
      configurable: true,
    });
  });

  /**
   * The regression this guards: the screen used a raw fetch with no
   * Authorization header, so the route answered "No auth token" for every
   * Google-created account and the gate could never be passed.
   */
  it('submits through the authenticated data-service', async () => {
    updatePhone.mockResolvedValue({ message: 'Phone number updated' });
    const onDone = jest.fn();
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <PhoneRequired onDone={onDone} onSignOut={jest.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText('com_auth_phone'), {
      target: { value: '7305466695' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_auth_continue' }));

    await waitFor(() => {
      expect(updatePhone).toHaveBeenCalledWith({ phone: '+917305466695' });
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('surfaces the server message when the number is taken', async () => {
    updatePhone.mockRejectedValue({
      response: { data: { message: 'This phone number is already in use.' } },
    });
    renderGate();

    fireEvent.change(screen.getByLabelText('com_auth_phone'), {
      target: { value: '7305466695' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_auth_continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This phone number is already in use.',
    );
  });

  it('rejects a number that is too short before calling the server', () => {
    renderGate();

    fireEvent.change(screen.getByLabelText('com_auth_phone'), { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_auth_continue' }));

    expect(updatePhone).not.toHaveBeenCalled();
  });
});
