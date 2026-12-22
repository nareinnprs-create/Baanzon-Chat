import type { IndiaStore, IndiaStoreRecord } from './errors';
import {
  INDIA_TEMPLATES,
  applyIndiaTemplate,
  getIndiaTemplate,
  listIndiaTemplates,
  renderIndiaTemplate,
} from './templates';

function makeStore() {
  const rows = new Map<string, Required<IndiaStoreRecord>>();
  let seq = 0;
  const store: IndiaStore = {
    async createIndiaRecord(userId, kind, data) {
      seq += 1;
      const id = `rec${seq}`;
      const row = {
        id,
        user: userId,
        kind,
        data: { ...data },
        createdAt: '2026-12-22T00:00:00.000Z',
        updatedAt: '2026-12-22T00:00:00.000Z',
      };
      rows.set(id, row);
      return { ...row, data: { ...row.data } };
    },
    async listIndiaRecords(userId, kind) {
      return [...rows.values()]
        .filter((row) => row.user === userId && row.kind === kind)
        .map((row) => ({ ...row, data: { ...row.data } }));
    },
    async getIndiaRecord(userId, kind, id) {
      const row = rows.get(id);
      return row && row.user === userId && row.kind === kind
        ? { ...row, data: { ...row.data } }
        : null;
    },
    async updateIndiaRecord() {
      return null;
    },
    async deleteIndiaRecord() {
      return false;
    },
  };
  return { store, rows };
}

describe('India templates library (H1)', () => {
  it('ships at least 25 curated templates with complete metadata', () => {
    expect(INDIA_TEMPLATES.length).toBeGreaterThanOrEqual(25);
    const ids = INDIA_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of INDIA_TEMPLATES) {
      expect(template.title).toBeTruthy();
      expect(template.category).toBeTruthy();
      expect(template.role).toBeTruthy();
      expect(template.description).toBeTruthy();
      expect(template.tags.length).toBeGreaterThan(0);
      expect(template.fields.length).toBeGreaterThan(0);
      expect(template.body).toContain('{{');
      for (const field of template.fields) {
        expect(template.body).toContain(`{{${field.key}}}`);
      }
    }
  });

  it('covers every required category and role pack', () => {
    const categories = new Set(INDIA_TEMPLATES.map((template) => template.category));
    expect(categories).toEqual(
      new Set([
        'student',
        'medical',
        'engineering',
        'research',
        'founder',
        'sme',
        'upsc',
        'placement',
      ]),
    );
    const byId = new Map(INDIA_TEMPLATES.map((template) => [template.id, template]));
    expect(byId.has('sme-gst-invoice')).toBe(true);
    expect(byId.has('sme-quotation')).toBe(true);
    expect(byId.has('sme-udhaar-reminder')).toBe(true);
    expect(byId.has('founder-dpr')).toBe(true);
    expect(byId.has('founder-business-plan')).toBe(true);
    expect(byId.has('research-thesis-chapter')).toBe(true);
    expect(byId.has('research-literature-matrix')).toBe(true);
    expect(byId.has('research-ethics-application')).toBe(true);
    expect(byId.has('upsc-gs-answer')).toBe(true);
    expect(byId.has('state-pcs-answer')).toBe(true);
    expect(byId.has('placement-resume')).toBe(true);
    expect(byId.has('placement-cover-letter')).toBe(true);
    expect(byId.has('medical-case-presentation')).toBe(true);
  });

  it('lists, filters by category/role and searches by query', () => {
    const sme = listIndiaTemplates({ category: 'sme' }).templates;
    expect(sme.length).toBeGreaterThanOrEqual(5);
    expect(sme.every((template) => template.category === 'sme')).toBe(true);

    const founder = listIndiaTemplates({ role: 'founder' }).templates;
    expect(founder.length).toBeGreaterThanOrEqual(3);
    expect(founder.every((template) => template.role === 'Founder')).toBe(true);

    const gst = listIndiaTemplates({ q: 'gst invoice' }).templates;
    expect(gst.map((template) => template.id)).toContain('sme-gst-invoice');

    expect(listIndiaTemplates({ q: 'zzz-no-match' }).templates).toEqual([]);
    expect(listIndiaTemplates().templates).toHaveLength(INDIA_TEMPLATES.length);
  });

  it('gets a template by id and rejects unknown ids', () => {
    const { template } = getIndiaTemplate('student-assignment');
    expect(template.title).toContain('Assignment');
    expect(() => getIndiaTemplate('nope')).toThrow(expect.objectContaining({ status: 404 }));
  });

  it('renders placeholders, strips leftovers and validates required fields', () => {
    const { template } = getIndiaTemplate('student-exam-revision');
    const { rendered, fields } = renderIndiaTemplate(template, {
      studentName: ' Asha ',
      exam: 'NEET',
      daysLeft: 20,
      subjects: 'Physics, Chemistry, Biology',
      dailyHours: 6,
    });
    expect(fields.studentName).toBe('Asha');
    expect(rendered).toContain('Student: Asha');
    expect(rendered).toContain('Exam: NEET');
    expect(rendered).toContain('Days left: 20');
    expect(rendered).toContain('Study hours per day: 6');
    expect(rendered).not.toMatch(/\{\{|\}\}/);

    expect(() => renderIndiaTemplate(template, { studentName: 'Asha', exam: 'NEET' })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    try {
      renderIndiaTemplate(template, {});
    } catch (err) {
      expect((err as Error).message).toContain('daysLeft');
      expect((err as { details?: { missing?: string[] } }).details?.missing).toContain(
        'studentName',
      );
    }
  });

  it('applies a template and persists the application', async () => {
    const { store, rows } = makeStore();
    const result = await applyIndiaTemplate({
      db: store,
      userId: 'u1',
      templateId: 'sme-gst-invoice',
      body: {
        fields: {
          businessName: 'Shree Traders',
          gstin: '27ABCDE1234F1Z5',
          invoiceNumber: 'INV-001',
          invoiceDate: '2026-12-22',
          buyerName: 'Patel Stores',
          buyerGstin: '27FGHIJ5678K1Z2',
          items: 'Rice 10kg x 2 @ 1200',
          taxRate: 5,
        },
      },
    });
    expect(result.ok).toBe(true);
    expect(result.rendered).toContain('Seller: Shree Traders');
    expect(result.rendered).toContain('Tax rate: 5%');
    expect(result.rendered).not.toContain('{{');
    expect(result.application).toMatchObject({
      templateId: 'sme-gst-invoice',
      title: 'GST Tax Invoice',
      category: 'sme',
      role: 'SME Owner',
    });
    expect(result.application.fields.taxRate).toBe('5');
    expect(rows.size).toBe(1);
    const stored = [...rows.values()][0];
    expect(stored.kind).toBe('india_template_apply');
    expect(stored.data.rendered).toBe(result.rendered);

    await expect(
      applyIndiaTemplate({
        db: store,
        userId: 'u1',
        templateId: 'sme-gst-invoice',
        body: { fields: { businessName: 'Only one' } },
      }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      applyIndiaTemplate({
        db: store,
        userId: 'u1',
        templateId: 'sme-gst-invoice',
        body: { fields: ['bad'] },
      }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      applyIndiaTemplate({ db: store, userId: 'u1', templateId: 'unknown' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
