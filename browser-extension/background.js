import { STORAGE_KEYS, PENDING_ASK_KEY, normalizeServerUrl } from './lib/config.js';
import { MSG, PORT_NAME, QUICK_PROMPTS, sanitizePageContext } from './lib/protocol.js';
import { listModels } from './lib/client.js';

const MENU = {
  askSelection: 'baanzon-ask-selection',
  summarize: 'baanzon-summarize-page',
  openPanel: 'baanzon-open-panel',
};

function setupMenus() {
  chrome.contextMenus.removeAll(function () {
    chrome.contextMenus.create({ id: MENU.askSelection, title: 'Ask Baanzon about selection', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU.summarize, title: 'Summarize this page with Baanzon', contexts: ['page'] });
    chrome.contextMenus.create({ id: MENU.openPanel, title: 'Open Baanzon side panel', contexts: ['action'] });
  });
}

chrome.runtime.onInstalled.addListener(setupMenus);
chrome.runtime.onStartup.addListener(setupMenus);

async function readSettings() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.serverUrl,
    STORAGE_KEYS.apiKey,
    STORAGE_KEYS.model,
  ]);
  return {
    serverUrl: normalizeServerUrl(stored[STORAGE_KEYS.serverUrl]),
    apiKey: typeof stored[STORAGE_KEYS.apiKey] === 'string' ? stored[STORAGE_KEYS.apiKey] : '',
    model: typeof stored[STORAGE_KEYS.model] === 'string' ? stored[STORAGE_KEYS.model] : '',
  };
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs[0] || null;
}

async function requestTabContext(tabId) {
  const message = { type: MSG.GET_CONTEXT };
  try {
    const response = await chrome.tabs.sendMessage(tabId, message);
    if (response && response.ok) {
      return sanitizePageContext(response.context);
    }
  } catch (_err) {
    // Content script not present yet (e.g. tab opened before install): inject it once.
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content/content.js'] });
    const response = await chrome.tabs.sendMessage(tabId, message);
    if (response && response.ok) {
      return sanitizePageContext(response.context);
    }
  } catch (_err) {
    // Restricted pages (chrome://, PDF viewer, web store) cannot be scripted.
  }
  return null;
}

async function captureTabContext(includeScreenshot) {
  const tab = await getActiveTab();
  if (!tab || typeof tab.id !== 'number') {
    throw new Error('No active tab found.');
  }
  const context = (await requestTabContext(tab.id)) || sanitizePageContext({ title: tab.title, url: tab.url });
  const result = {
    tab: { id: tab.id, title: tab.title || '', url: tab.url || '', favIconUrl: tab.favIconUrl || '' },
    context,
    screenshotDataUrl: '',
  };
  if (includeScreenshot) {
    if (!/^https?:\/\//i.test(tab.url || '')) {
      throw new Error('Screenshots are only available on regular web pages.');
    }
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    result.screenshotDataUrl = typeof dataUrl === 'string' ? dataUrl : '';
  }
  return result;
}

async function queueAsk(prompt, tabId, fallbackContext) {
  let context = await requestTabContext(tabId);
  if (!context && fallbackContext) {
    context = sanitizePageContext(fallbackContext);
  }
  await chrome.storage.session.set({
    [PENDING_ASK_KEY]: { prompt, context, createdAt: Date.now() },
  });
}

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  const tabId = tab && typeof tab.id === 'number' ? tab.id : undefined;
  if (info.menuItemId === MENU.openPanel) {
    if (tabId !== undefined) {
      chrome.sidePanel.open({ tabId }).catch(function () {});
    }
    return;
  }
  if (tabId === undefined) {
    return;
  }
  const openPanel = function () {
    chrome.sidePanel.open({ tabId }).catch(function () {});
  };
  if (info.menuItemId === MENU.askSelection) {
    const prompt = 'Explain this selected text and tell me why it matters.';
    const selection = typeof info.selectionText === 'string' ? info.selectionText.slice(0, 8000) : '';
    queueAsk(prompt, tabId, { title: tab.title, url: tab.url, selection })
      .then(openPanel)
      .catch(function () {});
    return;
  }
  if (info.menuItemId === MENU.summarize) {
    const summarize = QUICK_PROMPTS.find(function (item) {
      return item.id === 'summarize';
    });
    queueAsk(summarize ? summarize.prompt : 'Summarize this page.', tabId, {
      title: tab.title,
      url: tab.url,
    })
      .then(openPanel)
      .catch(function () {});
  }
});

chrome.commands.onCommand.addListener(function (command) {
  if (command !== 'open-side-panel') {
    return;
  }
  getActiveTab()
    .then(function (tab) {
      if (tab && typeof tab.id === 'number') {
        return chrome.sidePanel.open({ tabId: tab.id });
      }
      return undefined;
    })
    .catch(function () {});
});

function respondAsync(promise, sendResponse) {
  promise
    .then(function (value) {
      sendResponse(value);
    })
    .catch(function (error) {
      sendResponse({ ok: false, error: error && error.message ? error.message : 'Request failed.' });
    });
  return true;
}

chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
  if (!message || typeof message !== 'object') {
    return undefined;
  }
  if (message.type === MSG.GET_TAB_CONTEXT) {
    return respondAsync(
      captureTabContext(Boolean(message.includeScreenshot)).then(function (data) {
        return { ok: true, ...data };
      }),
      sendResponse,
    );
  }
  if (message.type === MSG.LIST_MODELS) {
    const pending = readSettings().then(function (settings) {
      return listModels(settings).then(function (models) {
        return { ok: true, models };
      });
    });
    return respondAsync(pending, sendResponse);
  }
  if (message.type === MSG.OPEN_SIDE_PANEL) {
    const pending = getActiveTab().then(function (tab) {
      if (!tab || typeof tab.id !== 'number') {
        throw new Error('No active tab found.');
      }
      return chrome.sidePanel.open({ tabId: tab.id }).then(function () {
        return { ok: true };
      });
    });
    return respondAsync(pending, sendResponse);
  }
  if (message.type === MSG.OPEN_OPTIONS) {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return undefined;
  }
  return undefined;
});

chrome.runtime.onConnect.addListener(function (port) {
  if (port.name !== PORT_NAME) {
    return;
  }
  let controller = null;
  let activeRequestId = null;
  port.onDisconnect.addListener(function () {
    if (controller) {
      controller.abort();
      controller = null;
    }
    activeRequestId = null;
  });
  port.onMessage.addListener(function (message) {
    if (!message || message.type !== MSG.CHAT_START) {
      return;
    }
    if (controller) {
      controller.abort();
    }
    controller = new AbortController();
    const requestId = message.requestId;
    activeRequestId = requestId;
    const post = function (payload) {
      if (activeRequestId !== requestId) {
        return;
      }
      try {
        port.postMessage({ ...payload, requestId });
      } catch (_err) {
        // Port closed by the UI.
      }
    };
    readSettings()
      .then(function (settings) {
        const model = typeof message.model === 'string' && message.model ? message.model : settings.model;
        const messages = Array.isArray(message.messages) ? message.messages : [];
        return import('./lib/client.js').then(function (client) {
          return client.streamChatCompletion({
            serverUrl: settings.serverUrl,
            apiKey: settings.apiKey,
            model,
            messages,
            signal: controller.signal,
            onDelta: function (text) {
              post({ type: MSG.CHAT_DELTA, text });
            },
          });
        });
      })
      .then(function (text) {
        post({ type: MSG.CHAT_DONE, text });
      })
      .catch(function (error) {
        if (error && error.name === 'AbortError') {
          return;
        }
        post({
          type: MSG.CHAT_ERROR,
          message: error && error.message ? error.message : 'Request failed.',
        });
      })
      .finally(function () {
        if (activeRequestId === requestId) {
          controller = null;
        }
      });
  });
});
