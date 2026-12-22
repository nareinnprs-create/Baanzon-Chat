import { useCallback, useEffect, useState } from 'react';
import type { NetworkStatus } from '~/hooks/useNetworkStatus';
import { isSlowNetwork, useNetworkStatus } from '~/hooks/useNetworkStatus';

export const LOW_DATA_STORAGE_KEY = 'baanzon.lowDataMode';
export const LOW_DATA_ATTR = 'data-low-data';
/** Images marked with this attribute (or inside such an element) keep loading in low-data mode. */
export const LOW_DATA_ALLOW_ATTR = 'data-low-data-allow';

const LOW_DATA_STYLE_ID = 'baanzon-low-data-style';
const LOW_DATA_PLACEHOLDER_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const LOW_DATA_STYLE = `
html[${LOW_DATA_ATTR}="true"] [data-heavy-media],
html[${LOW_DATA_ATTR}="true"] iframe[src*="youtube.com"],
html[${LOW_DATA_ATTR}="true"] iframe[src*="youtube-nocookie.com"],
html[${LOW_DATA_ATTR}="true"] iframe[src*="vimeo.com"] { display: none !important; }
html[${LOW_DATA_ATTR}="true"] img[data-low-data-placeholder="true"] { background: #e5e7eb; }
`;

export const getLowDataPreference = (): boolean => {
  try {
    return localStorage.getItem(LOW_DATA_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

export const setLowDataPreference = (enabled: boolean): void => {
  try {
    if (enabled) {
      localStorage.setItem(LOW_DATA_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(LOW_DATA_STORAGE_KEY);
    }
  } catch {
    // Blocked storage: the in-memory React state still applies for this session.
  }
};

const ensureStyle = (): void => {
  if (document.getElementById(LOW_DATA_STYLE_ID) != null) {
    return;
  }
  const style = document.createElement('style');
  style.id = LOW_DATA_STYLE_ID;
  style.textContent = LOW_DATA_STYLE;
  document.head.appendChild(style);
};

const isAllowedImage = (img: HTMLImageElement): boolean =>
  img.hasAttribute(LOW_DATA_ALLOW_ATTR) || img.closest(`[${LOW_DATA_ALLOW_ATTR}]`) != null;

const transformImage = (img: HTMLImageElement, enabled: boolean): void => {
  if (isAllowedImage(img)) {
    return;
  }
  if (!enabled) {
    const stored = img.dataset.lowDataSrc;
    if (stored == null) {
      return;
    }
    const srcset = img.dataset.lowDataSrcset;
    if (srcset != null) {
      img.setAttribute('srcset', srcset);
    }
    img.setAttribute('src', stored);
    delete img.dataset.lowDataSrc;
    delete img.dataset.lowDataSrcset;
    delete img.dataset.lowDataPlaceholder;
    return;
  }
  const current = img.getAttribute('src');
  const stored = img.dataset.lowDataSrc;
  if (stored != null && (current === LOW_DATA_PLACEHOLDER_IMAGE || current === stored)) {
    if (current !== LOW_DATA_PLACEHOLDER_IMAGE) {
      img.setAttribute('src', LOW_DATA_PLACEHOLDER_IMAGE);
    }
    return;
  }
  if (current == null || current.startsWith('data:')) {
    return;
  }
  img.dataset.lowDataSrc = current;
  const srcset = img.getAttribute('srcset');
  if (srcset != null) {
    img.dataset.lowDataSrcset = srcset;
    img.removeAttribute('srcset');
  }
  img.dataset.lowDataPlaceholder = 'true';
  img.setAttribute('src', LOW_DATA_PLACEHOLDER_IMAGE);
};

const transformVideo = (video: HTMLVideoElement, enabled: boolean): void => {
  if (enabled) {
    if (video.dataset.lowDataPreload == null) {
      video.dataset.lowDataPreload = video.getAttribute('preload') ?? '';
    }
    video.removeAttribute('autoplay');
    video.autoplay = false;
    video.setAttribute('preload', 'none');
    try {
      video.pause();
    } catch {
      // Older webviews may not implement pause on unattached elements.
    }
    return;
  }
  const preload = video.dataset.lowDataPreload;
  if (preload == null) {
    return;
  }
  if (preload === '') {
    video.removeAttribute('preload');
  } else {
    video.setAttribute('preload', preload);
  }
  delete video.dataset.lowDataPreload;
};

const applyToTree = (root: ParentNode, enabled: boolean): void => {
  root.querySelectorAll?.('img').forEach((img) => transformImage(img as HTMLImageElement, enabled));
  root
    .querySelectorAll?.('video')
    .forEach((video) => transformVideo(video as HTMLVideoElement, enabled));
};

let observer: MutationObserver | null = null;

const startObserver = (): void => {
  if (
    observer != null ||
    typeof MutationObserver === 'undefined' ||
    typeof document === 'undefined'
  ) {
    return;
  }
  observer = new MutationObserver((mutations) => {
    if (document.documentElement.getAttribute(LOW_DATA_ATTR) !== 'true') {
      return;
    }
    for (const mutation of mutations) {
      if (mutation.type === 'childList') {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) {
            return;
          }
          const element = node as Element;
          if (element.tagName === 'IMG') {
            transformImage(element as HTMLImageElement, true);
          } else if (element.tagName === 'VIDEO') {
            transformVideo(element as HTMLVideoElement, true);
          }
          applyToTree(element, true);
        });
      } else if (mutation.type === 'attributes') {
        const target = mutation.target as Element;
        if (target.tagName === 'IMG') {
          transformImage(target as HTMLImageElement, true);
        } else if (target.tagName === 'VIDEO') {
          transformVideo(target as HTMLVideoElement, true);
        }
      }
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'srcset', 'autoplay'],
  });
};

const stopObserver = (): void => {
  observer?.disconnect();
  observer = null;
};

/**
 * Applies low-data mode to the document: sets `data-low-data="true"`, swaps
 * non-essential `<img>` sources for a 1x1 placeholder (restorable on disable,
 * opt-out with `data-low-data-allow`), pauses videos / drops autoplay, and
 * hides known heavy media embeds. Idempotent; safe to call from any consumer.
 */
export const applyLowDataMode = (enabled: boolean): void => {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (enabled) {
    root.setAttribute(LOW_DATA_ATTR, 'true');
    ensureStyle();
    applyToTree(document, true);
    startObserver();
    return;
  }
  root.removeAttribute(LOW_DATA_ATTR);
  stopObserver();
  applyToTree(document, false);
  document.getElementById(LOW_DATA_STYLE_ID)?.remove();
};

export type LowDataModeState = {
  /** Persisted user preference. */
  preference: boolean;
  /** Browser Save-Data hint. */
  saveData: boolean;
  /** Low-data mode in effect (preference OR Save-Data). */
  active: boolean;
  slowNetwork: boolean;
  network: NetworkStatus;
  setEnabled: (enabled: boolean) => void;
};

/**
 * Persisted low-data preference + network awareness. Automatically activates
 * when the browser sends Save-Data; slow 2G/3G links surface a one-tap prompt
 * in OfflineBanner instead of silently changing the layout.
 */
export function useLowDataMode(): LowDataModeState {
  const network = useNetworkStatus();
  const [preference, setPreference] = useState<boolean>(getLowDataPreference);
  const active = preference || network.saveData;

  useEffect(() => {
    applyLowDataMode(active);
  }, [active]);

  const setEnabled = useCallback((enabled: boolean) => {
    setLowDataPreference(enabled);
    setPreference(enabled);
  }, []);

  return {
    preference,
    saveData: network.saveData,
    active,
    slowNetwork: isSlowNetwork(network),
    network,
    setEnabled,
  };
}
