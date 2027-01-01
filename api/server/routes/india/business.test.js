const mockCreateBusinessHandlers = jest.fn();
const mockCreateDeepResearchLlm = jest.fn();
const mockCreateOcrAdapter = jest.fn();
const mockRequireJwtAuth = jest.fn((req, _res, next) => next());

jest.mock(
  '@librechat/api',
  () => ({
    createBusinessHandlers: (...args) => mockCreateBusinessHandlers(...args),
    createDeepResearchLlm: (...args) => mockCreateDeepResearchLlm(...args),
    createOcrAdapter: (...args) => mockCreateOcrAdapter(...args),
  }),
  { virtual: true },
);

jest.mock('~/server/middleware/requireJwtAuth', () => mockRequireJwtAuth);
jest.mock('~/server/middleware/config/app', () => (req, _res, next) => next());

jest.mock('~/models', () => ({
  createIndiaRecord: jest.fn(),
  listIndiaRecords: jest.fn(),
  getIndiaRecord: jest.fn(),
  updateIndiaRecord: jest.fn(),
  deleteIndiaRecord: jest.fn(),
}));

const HANDLER_NAMES = [
  'whatsappCopilot',
  'listInvoices',
  'createInvoice',
  'getInvoice',
  'updateInvoice',
  'recordPayment',
  'exportInvoice',
  'exportGstCsv',
  'exportAccountingCsv',
  'exportGstr1Json',
  'exportGstr3bJson',
  'syncInvoiceAccounting',
  'submitEInvoice',
  'accountingWebhook',
  'recordConsent',
  'listConsents',
  'getReports',
  'listCustomers',
  'createCustomer',
  'listUdhaar',
  'createUdhaarEntry',
  'generateReminders',
  'listExpenses',
  'createExpense',
  'createExpenseFromBill',
  'getCashflow',
];

const EXPECTED_ROUTES = [
  ['post', '/whatsapp-copilot', 'whatsappCopilot'],
  ['get', '/invoices', 'listInvoices'],
  ['post', '/invoices', 'createInvoice'],
  ['get', '/invoices/:id', 'getInvoice'],
  ['patch', '/invoices/:id', 'updateInvoice'],
  ['post', '/invoices/:id/payment', 'recordPayment'],
  ['get', '/invoices/:id/export', 'exportInvoice'],
  ['post', '/invoices/:id/sync-accounting', 'syncInvoiceAccounting'],
  ['post', '/invoices/:id/submit-einvoice', 'submitEInvoice'],
  ['post', '/accounting/webhook', 'accountingWebhook'],
  ['get', '/reports/gst.csv', 'exportGstCsv'],
  ['get', '/reports/gstr1.json', 'exportGstr1Json'],
  ['get', '/reports/gstr3b.json', 'exportGstr3bJson'],
  ['get', '/reports/accounting.csv', 'exportAccountingCsv'],
  ['get', '/reports', 'getReports'],
  ['get', '/customers', 'listCustomers'],
  ['post', '/customers', 'createCustomer'],
  ['get', '/udhaar', 'listUdhaar'],
  ['post', '/udhaar/entries', 'createUdhaarEntry'],
  ['post', '/udhaar/reminders', 'generateReminders'],
  ['get', '/expenses', 'listExpenses'],
  ['post', '/expenses', 'createExpense'],
  ['post', '/expenses/from-bill', 'createExpenseFromBill'],
  ['get', '/cashflow', 'getCashflow'],
  ['get', '/consents', 'listConsents'],
  ['post', '/consents', 'recordConsent'],
];

describe('india business route wiring', () => {
  const envKeys = [
    'OPRAIZ_BASEURL',
    'OPRAIZ_API_KEY',
    'BUSINESS_MODEL',
    'UPI_VPA',
    'BUSINESS_NAME',
    'OCR_API_URL',
    'OCR_API_KEY',
  ];
  const originalEnv = {};
  let handlers;
  let capturedDeps;

  beforeEach(() => {
    jest.resetModules();
    handlers = Object.fromEntries(HANDLER_NAMES.map((name) => [name, jest.fn()]));
    capturedDeps = undefined;
    mockCreateBusinessHandlers.mockReset().mockImplementation((deps) => {
      capturedDeps = deps;
      return handlers;
    });
    mockCreateDeepResearchLlm.mockReset().mockReturnValue({ complete: jest.fn() });
    mockCreateOcrAdapter.mockReset().mockReturnValue({ configured: false, mode: 'mock' });
    for (const key of envKeys) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
  });

  it('wires the India record store, mock OCR mode and JWT auth', () => {
    const db = require('~/models');
    const router = require('./business');

    expect(mockCreateOcrAdapter).toHaveBeenCalledWith({
      url: undefined,
      apiKey: undefined,
      env: process.env,
    });
    expect(mockCreateDeepResearchLlm).not.toHaveBeenCalled();
    expect(capturedDeps).toMatchObject({
      store: {
        createIndiaRecord: db.createIndiaRecord,
        listIndiaRecords: db.listIndiaRecords,
        getIndiaRecord: db.getIndiaRecord,
        updateIndiaRecord: db.updateIndiaRecord,
        deleteIndiaRecord: db.deleteIndiaRecord,
      },
      llm: undefined,
      ocr: { configured: false, mode: 'mock' },
      upiVpa: undefined,
      businessName: undefined,
      env: process.env,
    });
    expect(router.stack.some((layer) => layer.handle === mockRequireJwtAuth)).toBe(true);
  });

  it('configures the Opraiz LLM, OCR and UPI from env', () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    process.env.BUSINESS_MODEL = 'custom-model';
    process.env.UPI_VPA = 'shop@upi';
    process.env.BUSINESS_NAME = 'Sharma Traders';
    process.env.OCR_API_URL = 'https://ocr.example/extract';
    process.env.OCR_API_KEY = 'ocr-key';

    require('./business');

    expect(mockCreateDeepResearchLlm).toHaveBeenCalledWith({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'key',
      model: 'custom-model',
    });
    expect(mockCreateOcrAdapter).toHaveBeenCalledWith({
      url: 'https://ocr.example/extract',
      apiKey: 'ocr-key',
      env: process.env,
    });
    expect(capturedDeps.llm).toEqual({ complete: expect.any(Function) });
    expect(capturedDeps.upiVpa).toBe('shop@upi');
    expect(capturedDeps.businessName).toBe('Sharma Traders');
  });

  it('registers every contract route on the returned handler', () => {
    const router = require('./business');
    const routes = router.stack
      .filter((layer) => layer.route)
      .map((layer) => ({
        path: layer.route.path,
        methods: Object.keys(layer.route.methods),
        handlers: layer.route.stack.map((entry) => entry.handle),
      }));

    expect(routes).toHaveLength(EXPECTED_ROUTES.length);
    for (const [method, path, handlerName] of EXPECTED_ROUTES) {
      const route = routes.find((entry) => entry.path === path && entry.methods.includes(method));
      expect(route).toBeDefined();
      expect(route.handlers).toContain(handlers[handlerName]);
    }
  });
});
