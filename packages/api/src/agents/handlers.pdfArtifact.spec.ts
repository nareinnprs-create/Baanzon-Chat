import { buildPdfArtifactResult } from './handlers';

describe('buildPdfArtifactResult', () => {
  it('returns a document content block with base64 PDF source', () => {
    const base64 = Buffer.from('%PDF-1.4 test').toString('base64');
    const result = buildPdfArtifactResult('call_pdf', 'report.pdf', 13, base64);

    expect(result.status).toBe('success');
    expect(result.content).toBe('Document: report.pdf (13 bytes, application/pdf)');
    expect(result.artifact).toEqual({
      content: [
        {
          type: 'document',
          source: {
            type: 'base64',
            media_type: 'application/pdf',
            data: base64,
          },
        },
      ],
    });
  });
});
