(function () {
  if (globalThis.__baanzonContentLoaded) return;
  globalThis.__baanzonContentLoaded = true;

  const VERSION = 1;
  const MAX_SELECTION = 8000;
  const MAX_DESCRIPTION = 500;

  function readContext() {
    const meta = document.querySelector('meta[name="description"]');
    return {
      title: document.title,
      url: location.href,
      selection: (getSelection() ? getSelection().toString() : '').trim().slice(0, MAX_SELECTION),
      description: (meta && meta.content ? meta.content : '').trim().slice(0, MAX_DESCRIPTION),
    };
  }

  function handleMessage(message) {
    if (!message || typeof message !== 'object') return null;
    switch (message.type) {
      case 'BAANZON_PING':
        return { ok: true, version: VERSION };
      case 'BAANZON_GET_CONTEXT':
        return { ok: true, context: readContext() };
      default:
        return null;
    }
  }

  globalThis.__baanzonContent = { readContext, handleMessage };

  if (globalThis.chrome && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      const response = handleMessage(message);
      if (response) sendResponse(response);
      return false;
    });
  }
})();
