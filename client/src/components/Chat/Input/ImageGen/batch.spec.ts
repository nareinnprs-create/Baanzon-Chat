import { runVariations } from './batch';

describe('runVariations', () => {
  it('runs one request per variation', async () => {
    const request = jest.fn().mockResolvedValue('image');

    const outcome = await runVariations(4, request);

    expect(request).toHaveBeenCalledTimes(4);
    expect(outcome).toEqual({ produced: ['image', 'image', 'image', 'image'], failed: 0 });
  });

  it('keeps the successes when some variations fail', async () => {
    let call = 0;
    const request = jest.fn(async () => {
      call += 1;
      if (call === 2) {
        throw new Error('limit reached');
      }
      return `image-${call}`;
    });

    const outcome = await runVariations(4, request);

    expect(outcome.produced).toEqual(['image-1', 'image-3', 'image-4']);
    expect(outcome.failed).toBe(1);
    expect(outcome.firstError?.message).toBe('limit reached');
  });

  it('reports every failure when nothing rendered', async () => {
    const request = jest.fn().mockRejectedValue(new Error('provider down'));

    const outcome = await runVariations(2, request);

    expect(outcome.produced).toEqual([]);
    expect(outcome.failed).toBe(2);
    expect(outcome.firstError?.message).toBe('provider down');
  });

  it('does not call the endpoint for a zero-variation batch', async () => {
    const request = jest.fn();

    const outcome = await runVariations(0, request);

    expect(request).not.toHaveBeenCalled();
    expect(outcome.failed).toBe(0);
  });
});
