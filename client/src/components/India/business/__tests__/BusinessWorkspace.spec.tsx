import { request } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import BusinessWorkspace from '../BusinessWorkspace';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    apiBaseUrl: () => 'http://localhost:3080',
    request: {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const api = request as jest.Mocked<typeof request>;

const invoice = {
  id: 'inv1',
  invoiceNumber: 'INV-001',
  date: '2026-12-20',
  customerName: 'Ramesh',
  status: 'sent',
  lineItems: [
    {
      description: 'Cotton kurta',
      qty: 2,
      rate: 500,
      gstRate: 5,
      taxable: 1000,
      gst: 50,
      total: 1050,
    },
  ],
  subtotal: 1000,
  totalGst: 50,
  grandTotal: 1050,
  amountPaid: 0,
  balanceDue: 1050,
  payments: [],
};

function card(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  return heading.closest('section') as HTMLElement;
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();

  api.get.mockImplementation((url: string) => {
    if (url.endsWith('/business/invoices')) return Promise.resolve({ invoices: [invoice] });
    if (url.endsWith('/business/reports')) {
      return Promise.resolve({
        report: {
          sales: { total: 1050, gst: 50, taxable: 1000, count: 1 },
          outstanding: { total: 1050, count: 1, overdue: 0, overdueCount: 0 },
          paid: { total: 0, count: 0 },
        },
      });
    }
    if (url.includes('/business/invoices/inv1/export?format=csv')) {
      return Promise.resolve('invoice,customer\nINV-001,Ramesh');
    }
    if (url.endsWith('/business/customers')) {
      return Promise.resolve({ customers: [{ id: 'cust1', name: 'Ramesh', phone: '9876543210' }] });
    }
    if (url.endsWith('/business/udhaar')) {
      return Promise.resolve({
        ledgers: [
          {
            customerId: 'cust1',
            customerName: 'Ramesh',
            phone: '9876543210',
            balance: 1500,
            totalCredit: 1500,
            totalPaid: 0,
            oldestDueDate: '2026-11-01',
            entries: [
              {
                id: 'e1',
                type: 'credit',
                amount: 1500,
                note: 'Groceries',
                date: '2026-11-01',
                dueAt: '2026-11-10',
                runningBalance: 1500,
              },
            ],
            aging: { '0-30': 0, '31-60': 0, '61-90': 1500, '90+': 0, total: 1500 },
          },
        ],
        totalOutstanding: 1500,
        aging: { '0-30': 0, '31-60': 0, '61-90': 1500, '90+': 0, total: 1500 },
      });
    }
    if (url.endsWith('/business/expenses')) {
      return Promise.resolve({
        expenses: [
          {
            id: 'exp1',
            date: '2026-12-15',
            vendor: 'Sharma Traders',
            category: 'Inventory',
            amount: 2000,
            gstAmount: 100,
            paymentMode: 'upi',
            source: 'manual',
          },
        ],
      });
    }
    if (url.endsWith('/business/cashflow')) {
      return Promise.resolve({
        cashflow: {
          income: 5000,
          expenses: 2000,
          net: 3000,
          gst: { output: 250, input: 100, netPayable: 150 },
          monthlyTrend: [],
          categoryBreakdown: [],
        },
      });
    }
    return Promise.resolve({});
  });
});

describe('BusinessWorkspace', () => {
  it('generates a WhatsApp copilot message', async () => {
    render(<BusinessWorkspace />);

    fireEvent.change(screen.getByLabelText('Customer message or brief'), {
      target: { value: 'Is the blue kurta in stock?' },
    });
    api.post.mockResolvedValueOnce({
      ok: true,
      intent: 'reply',
      language: 'en',
      tone: 'friendly',
      text: 'Yes, the blue kurta is in stock!',
      safety: { safe: true, flags: [] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate message' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/whatsapp-copilot',
        expect.objectContaining({
          intent: 'reply',
          language: 'en',
          message: 'Is the blue kurta in stock?',
        }),
      ),
    );
    expect((await screen.findAllByText('Yes, the blue kurta is in stock!')).length).toBeGreaterThan(
      0,
    );
  });

  it('creates invoices, records payments and exports CSV', async () => {
    render(<BusinessWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Billing' }));

    expect(await screen.findByText('INV-001')).toBeInTheDocument();
    expect(screen.getAllByText(/₹1,050/).length).toBeGreaterThan(0);

    const createCard = card('Create invoice');
    fireEvent.change(within(createCard).getByLabelText('Customer name'), {
      target: { value: 'Suresh' },
    });
    fireEvent.change(within(createCard).getByLabelText('Item 1 description'), {
      target: { value: 'Silk saree' },
    });
    fireEvent.change(within(createCard).getByLabelText('Rate (₹)'), { target: { value: '2000' } });
    api.post.mockResolvedValueOnce({ invoice: { id: 'inv2' } });
    fireEvent.click(within(createCard).getByRole('button', { name: 'Create invoice' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/invoices',
        expect.objectContaining({
          customerName: 'Suresh',
          lineItems: [{ description: 'Silk saree', qty: 1, rate: 2000, gstRate: 18 }],
        }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    expect(await screen.findByRole('heading', { name: 'Invoice INV-001' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Amount (₹)'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Method'), { target: { value: 'upi' } });
    fireEvent.change(screen.getByLabelText('Reference'), { target: { value: 'UPI123' } });
    api.post.mockResolvedValueOnce({
      invoice: { ...invoice, amountPaid: 500, balanceDue: 550 },
      payment: { id: 'pay1', amount: 500, method: 'upi' },
      outstanding: 550,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/invoices/inv1/payment',
        { amount: 500, method: 'upi', reference: 'UPI123' },
      ),
    );
    expect(await screen.findByText(/Payment recorded/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/invoices/inv1/export?format=csv',
      ),
    );
    expect(await screen.findByText(/invoice,customer/)).toBeInTheDocument();
  });

  it('manages udhaar customers, entries and reminders', async () => {
    render(<BusinessWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Udhaar' }));

    expect(await screen.findByText(/Credit ₹1,500/)).toBeInTheDocument();
    expect(screen.getAllByText(/₹1,500/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Sita' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9999999999' } });
    api.post.mockResolvedValueOnce({ customer: { id: 'cust2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add customer' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/customers',
        expect.objectContaining({ name: 'Sita', phone: '9999999999' }),
      ),
    );

    fireEvent.change(screen.getByLabelText('Customer'), { target: { value: 'cust1' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'payment' } });
    fireEvent.change(screen.getByLabelText('Amount (₹)'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Paid cash' } });
    api.post.mockResolvedValueOnce({ entry: { id: 'e2' }, ledger: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Save entry' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/udhaar/entries',
        expect.objectContaining({
          customerId: 'cust1',
          type: 'payment',
          amount: 500,
          note: 'Paid cash',
        }),
      ),
    );

    api.post.mockResolvedValueOnce({
      ok: true,
      reminder: {
        text: 'Namaste Ramesh, please pay ₹1,500.',
        customerName: 'Ramesh',
        upi: { upiUri: 'upi://pay?pa=test@upi' },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reminder' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/udhaar/reminders',
        { customerId: 'cust1', language: 'en' },
      ),
    );
    expect(await screen.findByText('Namaste Ramesh, please pay ₹1,500.')).toBeInTheDocument();
  });

  it('tracks expenses, extracts from a bill and shows cashflow', async () => {
    render(<BusinessWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Expenses & Cashflow' }));

    expect(await screen.findByText('Sharma Traders')).toBeInTheDocument();
    expect(screen.getByText('₹3,000.00')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Vendor'), { target: { value: 'Reliance Mart' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Supplies' } });
    fireEvent.change(screen.getByLabelText('Amount (₹)'), { target: { value: '800' } });
    api.post.mockResolvedValueOnce({ expense: { id: 'exp2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/expenses',
        expect.objectContaining({ vendor: 'Reliance Mart', amount: 800, category: 'Supplies' }),
      ),
    );

    fireEvent.change(screen.getByLabelText('Bill text'), {
      target: { value: 'Gupta Stationery\nDate: 20/12/2026\nTotal: 450' },
    });
    api.post.mockResolvedValueOnce({
      expense: { id: 'exp3', vendor: 'Gupta Stationery', amount: 450 },
      parsed: { vendor: 'Gupta Stationery', amount: 450 },
      ocr: { configured: false, mode: 'mock' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Extract from bill' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/business/expenses/from-bill',
        { text: 'Gupta Stationery\nDate: 20/12/2026\nTotal: 450' },
      ),
    );
    expect(await screen.findByText('Expense created from bill.')).toBeInTheDocument();
    expect(screen.getAllByText(/Gupta Stationery/).length).toBeGreaterThan(0);
  });
});
