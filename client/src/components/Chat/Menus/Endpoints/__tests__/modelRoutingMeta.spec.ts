import {
  costLatencyLabel,
  fallbackChainLabels,
  normalizeEffort,
  resolveRouteMeta,
  routeBadgeLabel,
  toReasoningEffort,
} from '../modelRoutingMeta';

describe('modelRoutingMeta', () => {
  it('normalizes effort and maps auto to undefined reasoning_effort', () => {
    expect(normalizeEffort('')).toBe('auto');
    expect(normalizeEffort('auto')).toBe('auto');
    expect(normalizeEffort('none')).toBe('auto');
    expect(normalizeEffort('HIGH')).toBe('high');
    expect(toReasoningEffort('auto')).toBeUndefined();
    expect(toReasoningEffort('low')).toBe('low');
    expect(toReasoningEffort('medium')).toBe('medium');
    expect(toReasoningEffort('high')).toBe('high');
  });

  it('resolves lane badges and fallback chains for public models and aliases', () => {
    expect(routeBadgeLabel(resolveRouteMeta('baanzon-reasoning'))).toBe('Reasoning');
    expect(routeBadgeLabel(resolveRouteMeta('baanzon-code'))).toBe('Code');
    expect(routeBadgeLabel(resolveRouteMeta('baanzon-swift'))).toBe('Fast');
    expect(routeBadgeLabel(resolveRouteMeta('baanzon-vision'))).toBe('Vision');
    expect(routeBadgeLabel(resolveRouteMeta('baanzon-intelligence'))).toBe('Auto');
    expect(routeBadgeLabel(resolveRouteMeta('auto'))).toBe('Auto');
    expect(routeBadgeLabel(resolveRouteMeta(''))).toBe('Auto');
    expect(resolveRouteMeta('baanzon-flash')?.slug).toBe('baanzon-intelligence');
    expect(fallbackChainLabels(resolveRouteMeta('baanzon-code'))).toEqual([
      'Baanzon Code',
      'Baanzon Intelligence',
    ]);
    expect(costLatencyLabel(resolveRouteMeta('baanzon-swift'))).toContain('low cost');
  });

  it('returns null metadata for non-Baanzon models', () => {
    expect(resolveRouteMeta('gpt-5')).toBeNull();
  });
});
