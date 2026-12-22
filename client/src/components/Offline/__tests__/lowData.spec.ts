import {
  LOW_DATA_ALLOW_ATTR,
  LOW_DATA_ATTR,
  LOW_DATA_STORAGE_KEY,
  applyLowDataMode,
  getLowDataPreference,
  setLowDataPreference,
} from '~/components/Offline/lowData';

const PLACEHOLDER_PREFIX = 'data:image/gif;base64';

const flushMutations = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('low-data mode', () => {
  beforeEach(() => {
    localStorage.clear();
    applyLowDataMode(false);
    document.body.innerHTML = '';
  });

  afterEach(() => {
    applyLowDataMode(false);
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('persists the preference in localStorage', () => {
    expect(getLowDataPreference()).toBe(false);

    setLowDataPreference(true);
    expect(localStorage.getItem(LOW_DATA_STORAGE_KEY)).toBe('1');
    expect(getLowDataPreference()).toBe(true);

    setLowDataPreference(false);
    expect(localStorage.getItem(LOW_DATA_STORAGE_KEY)).toBeNull();
    expect(getLowDataPreference()).toBe(false);
  });

  it('swaps heavy images for a placeholder and restores them when disabled', () => {
    document.body.innerHTML =
      '<img id="hero" src="https://cdn.example.com/hero.jpg" srcset="hero-2x.jpg 2x" alt="hero" />';
    const img = document.getElementById('hero') as HTMLImageElement;

    applyLowDataMode(true);

    expect(document.documentElement.getAttribute(LOW_DATA_ATTR)).toBe('true');
    expect(img.getAttribute('src')).toContain(PLACEHOLDER_PREFIX);
    expect(img.getAttribute('srcset')).toBeNull();
    expect(img.dataset.lowDataPlaceholder).toBe('true');
    expect(document.getElementById('baanzon-low-data-style')).not.toBeNull();

    applyLowDataMode(false);

    expect(document.documentElement.getAttribute(LOW_DATA_ATTR)).toBeNull();
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/hero.jpg');
    expect(img.getAttribute('srcset')).toBe('hero-2x.jpg 2x');
    expect(img.dataset.lowDataSrc).toBeUndefined();
    expect(document.getElementById('baanzon-low-data-style')).toBeNull();
  });

  it('leaves images marked with data-low-data-allow untouched', () => {
    document.body.innerHTML = `<img id="keep" ${LOW_DATA_ALLOW_ATTR} src="https://cdn.example.com/keep.jpg" />`;
    const img = document.getElementById('keep') as HTMLImageElement;

    applyLowDataMode(true);

    expect(img.getAttribute('src')).toBe('https://cdn.example.com/keep.jpg');
  });

  it('pauses videos, removes autoplay, drops preload and restores preload on disable', () => {
    document.body.innerHTML =
      '<video id="clip" autoplay preload="auto" src="https://cdn.example.com/clip.mp4"></video>';
    const video = document.getElementById('clip') as HTMLVideoElement;
    const pause = jest.spyOn(video, 'pause').mockImplementation(() => undefined);

    applyLowDataMode(true);

    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(video.autoplay).toBe(false);
    expect(video.getAttribute('preload')).toBe('none');
    expect(pause).toHaveBeenCalled();

    applyLowDataMode(false);
    expect(video.getAttribute('preload')).toBe('auto');
  });

  it('transforms images and videos inserted after enabling via MutationObserver', async () => {
    applyLowDataMode(true);

    const img = document.createElement('img');
    img.setAttribute('src', 'https://cdn.example.com/late.jpg');
    const video = document.createElement('video');
    video.setAttribute('autoplay', '');
    video.setAttribute('preload', 'metadata');
    const pause = jest.spyOn(video, 'pause').mockImplementation(() => undefined);
    document.body.append(img, video);

    await flushMutations();

    expect(img.getAttribute('src')).toContain(PLACEHOLDER_PREFIX);
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(video.getAttribute('preload')).toBe('none');
    expect(pause).toHaveBeenCalled();
  });
});
