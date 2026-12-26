import {
  createCitationLookupAdapter,
  createOriginalityProviderAdapter,
  isValidDoi,
  normalizeDoi,
} from './index';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

describe('citation lookup adapter (E6)', () => {
  it('normalizes DOIs and reports NOT_CONFIGURED without env', async () => {
    expect(normalizeDoi('https://doi.org/10.1000/xyz')).toBe('10.1000/xyz');
    expect(normalizeDoi('doi: 10.1000/xyz')).toBe('10.1000/xyz');
    expect(isValidDoi('10.1000/xyz')).toBe(true);
    expect(isValidDoi('not-a-doi')).toBe(false);

    const fetchImpl = jest.fn();
    const adapter = createCitationLookupAdapter({
      env: {},
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(adapter.configured).toBe(false);
    expect(adapter.provider).toBe('none');
    const result = await adapter.lookup('10.1000/xyz');
    expect(result).toMatchObject({
      status: 'NOT_CONFIGURED',
      provider: 'none',
      doi: '10.1000/xyz',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects invalid DOIs when configured', async () => {
    const fetchImpl = jest.fn();
    const adapter = createCitationLookupAdapter({
      env: { RESEARCH_CITATION_PROVIDER: 'crossref' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const result = await adapter.lookup('bad');
    expect(result.status).toBe('INVALID_DOI');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('looks up Crossref metadata deterministically', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        message: {
          DOI: '10.1000/xyz',
          title: ['A Study'],
          author: [{ given: 'Asha', family: 'Rao' }, { name: 'Consortium' }],
          issued: { 'date-parts': [[2024, 5]] },
          'container-title': ['Indian Journal'],
          URL: 'https://doi.org/10.1000/xyz',
        },
      }),
    );
    const adapter = createCitationLookupAdapter({
      env: { RESEARCH_CITATION_PROVIDER: 'crossref', RESEARCH_CITATION_MAILTO: 'team@example.com' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const result = await adapter.lookup('https://doi.org/10.1000/xyz');
    expect(result.status).toBe('OK');
    expect(result.citation).toEqual({
      doi: '10.1000/xyz',
      title: 'A Study',
      authors: ['Asha Rao', 'Consortium'],
      year: 2024,
      journal: 'Indian Journal',
      url: 'https://doi.org/10.1000/xyz',
      provider: 'crossref',
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.crossref.org/works/10.1000%2Fxyz?mailto=team%40example.com',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('looks up OpenAlex metadata and falls back on HTTP/network failures', async () => {
    const okFetch = jest.fn(async () =>
      jsonResponse({
        doi: 'https://doi.org/10.2000/abc',
        title: 'OpenAlex Paper',
        authorships: [{ author: { display_name: 'Vikram Iyer' } }],
        publication_year: 2023,
        primary_location: { source: { display_name: 'Journal of Things' } },
      }),
    );
    const adapter = createCitationLookupAdapter({
      env: { RESEARCH_CITATION_PROVIDER: 'openalex' },
      fetchImpl: okFetch as unknown as typeof fetch,
    });
    const ok = await adapter.lookup('10.2000/abc');
    expect(ok.status).toBe('OK');
    expect(ok.citation).toMatchObject({
      doi: '10.2000/abc',
      title: 'OpenAlex Paper',
      authors: ['Vikram Iyer'],
      year: 2023,
      journal: 'Journal of Things',
      provider: 'openalex',
    });

    const httpFail = createCitationLookupAdapter({
      env: { RESEARCH_CITATION_PROVIDER: 'crossref' },
      fetchImpl: jest.fn(async () => jsonResponse({}, 503)) as unknown as typeof fetch,
    });
    const failed = await httpFail.lookup('10.1000/xyz');
    expect(failed).toMatchObject({
      status: 'UNAVAILABLE',
      fallback: { doi: '10.1000/xyz', url: 'https://doi.org/10.1000/xyz' },
      reason: 'Citation provider returned HTTP 503.',
    });

    const throwing = createCitationLookupAdapter({
      env: { RESEARCH_CITATION_PROVIDER: 'crossref' },
      fetchImpl: jest.fn(async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });
    const offline = await throwing.lookup('10.1000/xyz');
    expect(offline).toMatchObject({ status: 'UNAVAILABLE', reason: 'offline' });
  });
});

describe('originality provider adapter (E6)', () => {
  it('reports NOT_CONFIGURED unless provider, URL and key are set', async () => {
    const fetchImpl = jest.fn();
    const adapter = createOriginalityProviderAdapter({
      env: { ORIGINALITY_PROVIDER: 'turnitin' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(adapter.configured).toBe(false);
    const result = await adapter.check('some thesis text');
    expect(result.status).toBe('NOT_CONFIGURED');
    expect(result.provider).toBe('turnitin');
    expect(result.disclaimer).toContain('No external plagiarism/originality provider');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('calls the configured provider endpoint and maps the response', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        similarityPercent: 12.5,
        score: 87.5,
        report_url: 'https://report.example/1',
      }),
    );
    const adapter = createOriginalityProviderAdapter({
      env: {
        ORIGINALITY_PROVIDER: 'external-check',
        ORIGINALITY_API_URL: 'https://api.example/check',
        ORIGINALITY_API_KEY: 'secret',
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(adapter.configured).toBe(true);
    const result = await adapter.check('thesis body');
    expect(result).toMatchObject({
      status: 'OK',
      provider: 'external-check',
      similarityPercent: 12.5,
      score: 87.5,
      reportUrl: 'https://report.example/1',
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.example/check',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ provider: 'external-check', text: 'thesis body' }),
        headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
      }),
    );
  });

  it('returns UNAVAILABLE on HTTP errors or network exceptions', async () => {
    const httpFail = createOriginalityProviderAdapter({
      env: { ORIGINALITY_API_URL: 'https://api.example/check', ORIGINALITY_API_KEY: 'secret' },
      fetchImpl: jest.fn(async () => jsonResponse({}, 500)) as unknown as typeof fetch,
    });
    expect(await httpFail.check('text')).toMatchObject({
      status: 'UNAVAILABLE',
      provider: 'external',
      reason: 'Originality provider returned HTTP 500.',
    });
    const offline = createOriginalityProviderAdapter({
      env: { ORIGINALITY_API_URL: 'https://api.example/check', ORIGINALITY_API_KEY: 'secret' },
      fetchImpl: jest.fn(async () => {
        throw new Error('dns fail');
      }) as unknown as typeof fetch,
    });
    expect(await offline.check('text')).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'dns fail',
    });
  });
});
