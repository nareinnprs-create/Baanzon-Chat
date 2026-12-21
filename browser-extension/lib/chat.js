import { STORAGE_KEYS, PENDING_ASK_KEY, serverLabel } from './config.js';
import {
  MSG,
  PORT_NAME,
  QUICK_PROMPTS,
  buildRequestMessages,
  composeTextWithContext,
  hasPageContext,
  truncate,
} from './protocol.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mountChat(root) {
  const state = {
    settings: { serverUrl: '', apiKey: '', model: '' },
    models: [],
    context: null,
    screenshotDataUrl: '',
    history: [],
    busy: false,
    port: null,
  };

  const app = el('div', 'chat-app');
  const header = el('header', 'chat-header');
  const title = el('div', 'chat-title', 'Baanzon Chat');
  const settingsBtn = el('button', '', 'Settings');
  settingsBtn.type = 'button';
  settingsBtn.setAttribute('aria-label', 'Open Baanzon settings');
  const clearBtn = el('button', '', 'Clear');
  clearBtn.type = 'button';
  header.append(title, clearBtn, settingsBtn);

  const toolbar = el('div', 'chat-toolbar');
  const modelSelect = el('select');
  modelSelect.setAttribute('aria-label', 'Agent');
  const refreshBtn = el('button', '', 'Refresh agents');
  refreshBtn.type = 'button';
  toolbar.append(modelSelect, refreshBtn);

  const contextBar = el('div', 'chat-context');
  contextBar.setAttribute('aria-live', 'polite');

  const messagesEl = el('div', 'chat-messages');
  messagesEl.setAttribute('role', 'log');
  messagesEl.setAttribute('aria-live', 'polite');
  messagesEl.setAttribute('aria-label', 'Conversation');
  const empty = el('div', 'chat-empty', 'Ask a question, or use a quick prompt to chat about this page.');
  messagesEl.append(empty);

  const promptsEl = el('div', 'chat-prompts');
  const actionsEl = el('div', 'chat-actions');
  const pageBtn = el('button', '', 'Attach page');
  pageBtn.type = 'button';
  const shotBtn = el('button', '', 'Attach screenshot');
  shotBtn.type = 'button';
  actionsEl.append(pageBtn, shotBtn);

  const form = el('form', 'chat-form');
  const input = el('textarea');
  input.rows = 2;
  input.placeholder = 'Ask Baanzon…';
  input.setAttribute('aria-label', 'Message');
  const sendBtn = el('button', '', 'Send');
  sendBtn.type = 'submit';
  const stopBtn = el('button', '', 'Stop');
  stopBtn.type = 'button';
  stopBtn.hidden = true;
  form.append(input, sendBtn, stopBtn);

  const status = el('div', 'chat-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  app.append(header, toolbar, contextBar, messagesEl, promptsEl, actionsEl, form, status);
  root.append(app);

  function setStatus(text, kind) {
    status.textContent = text || '';
    status.className = `chat-status${kind ? ` ${kind}` : ''}`;
  }

  function renderContext() {
    contextBar.replaceChildren();
    const label = el('span', '', 'Context:');
    contextBar.append(label);
    if (hasPageContext(state.context)) {
      const titleChip = el('span', 'chip', state.context.title || 'Untitled page');
      titleChip.title = state.context.title || '';
      contextBar.append(titleChip);
      if (state.context.selection) {
        const selChip = el('span', 'chip', `Selection: ${truncate(state.context.selection, 60)}`);
        contextBar.append(selChip);
      }
      if (state.context.url) {
        const urlChip = el('span', 'chip', truncate(state.context.url.replace(/^https?:\/\//, ''), 48));
        urlChip.title = state.context.url;
        contextBar.append(urlChip);
      }
      const remove = el('button', '', 'Remove');
      remove.type = 'button';
      remove.addEventListener('click', () => {
        state.context = null;
        state.screenshotDataUrl = '';
        renderContext();
      });
      contextBar.append(remove);
    } else {
      contextBar.append(el('span', 'chip', 'none'));
    }
    if (state.screenshotDataUrl) {
      contextBar.append(el('span', 'chip', 'Screenshot attached'));
    }
  }

  function scrollToEnd() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addMessage(role, text, meta) {
    if (empty.parentNode) empty.remove();
    const bubble = el('div', `msg ${role}`);
    if (meta) bubble.append(el('span', 'msg-meta', meta));
    bubble.append(document.createTextNode(text));
    messagesEl.append(bubble);
    scrollToEnd();
    return bubble;
  }

  function renderModels() {
    modelSelect.replaceChildren();
    if (state.models.length === 0) {
      const opt = new Option(state.settings.model ? `Saved agent: ${state.settings.model}` : 'No agents loaded', state.settings.model || '');
      modelSelect.append(opt);
    } else {
      for (const model of state.models) {
        const label = model.name && model.name !== model.id ? `${model.name} (${model.id})` : model.id;
        modelSelect.append(new Option(label, model.id));
      }
      if (state.settings.model && state.models.some((m) => m.id === state.settings.model)) {
        modelSelect.value = state.settings.model;
      }
    }
    modelSelect.disabled = state.busy || state.models.length === 0;
  }

  async function loadModels() {
    if (!state.settings.apiKey) {
      state.models = [];
      renderModels();
      setStatus('Add your Baanzon agent API key in Settings to start.', 'error');
      return;
    }
    setStatus('Loading agents…');
    try {
      const response = await chrome.runtime.sendMessage({ type: MSG.LIST_MODELS });
      if (!response || !response.ok) {
        throw new Error((response && response.error) || 'Could not load agents.');
      }
      state.models = response.models || [];
      if (state.models.length > 0 && !state.models.some((m) => m.id === state.settings.model)) {
        state.settings.model = state.models[0].id;
        await chrome.storage.local.set({ [STORAGE_KEYS.model]: state.settings.model });
      }
      renderModels();
      setStatus(state.models.length ? '' : 'No remote agents are available for this API key.', state.models.length ? '' : 'error');
    } catch (error) {
      state.models = [];
      renderModels();
      setStatus(error.message || 'Could not load agents.', 'error');
    }
  }

  async function loadSettings() {
    const stored = await chrome.storage.local.get([STORAGE_KEYS.serverUrl, STORAGE_KEYS.apiKey, STORAGE_KEYS.model]);
    state.settings = {
      serverUrl: stored[STORAGE_KEYS.serverUrl] || '',
      apiKey: stored[STORAGE_KEYS.apiKey] || '',
      model: stored[STORAGE_KEYS.model] || '',
    };
    title.textContent = `Baanzon Chat · ${serverLabel(state.settings.serverUrl)}`;
    await loadModels();
  }

  function setBusy(busy) {
    state.busy = busy;
    sendBtn.disabled = busy;
    stopBtn.hidden = !busy;
    pageBtn.disabled = busy;
    shotBtn.disabled = busy;
    refreshBtn.disabled = busy;
    modelSelect.disabled = busy || state.models.length === 0;
    input.disabled = busy;
  }

  function stop() {
    if (state.port) {
      state.port.disconnect();
      state.port = null;
    }
    setBusy(false);
    setStatus('Stopped.');
  }

  async function attachPage(includeScreenshot) {
    try {
      const response = await chrome.runtime.sendMessage({ type: MSG.GET_TAB_CONTEXT, includeScreenshot });
      if (!response || !response.ok) {
        throw new Error((response && response.error) || 'Could not read this page.');
      }
      state.context = response.context || null;
      if (includeScreenshot && response.screenshotDataUrl) {
        state.screenshotDataUrl = response.screenshotDataUrl;
      }
      renderContext();
      setStatus(includeScreenshot && !response.screenshotDataUrl ? 'Page attached, but the screenshot was empty.' : '');
      return true;
    } catch (error) {
      setStatus(error.message || 'Could not read this page.', 'error');
      return false;
    }
  }

  function send(question) {
    const text = truncate(question, 8000).trim();
    if (!text || state.busy) return;
    if (!state.settings.apiKey) {
      setStatus('Add your Baanzon agent API key in Settings first.', 'error');
      settingsBtn.focus();
      return;
    }
    const model = modelSelect.value || state.settings.model;
    if (!model) {
      setStatus('Choose an agent first.', 'error');
      modelSelect.focus();
      return;
    }
    const requestMessages = buildRequestMessages(state.history, text, state.context, {
      screenshotDataUrl: state.screenshotDataUrl,
    });
    const contextNote = hasPageContext(state.context) ? 'with page context' : '';
    addMessage('user', composeTextWithContext(text, state.context) + (state.screenshotDataUrl ? '\n[screenshot attached]' : ''), contextNote || undefined);
    const replyBubble = addMessage('assistant', '…');
    const replyText = document.createTextNode('');
    replyBubble.replaceChildren(el('span', 'msg-meta', model), replyText);
    input.value = '';
    state.screenshotDataUrl = '';
    renderContext();
    setBusy(true);
    setStatus('Thinking…');

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const port = chrome.runtime.connect({ name: PORT_NAME });
    state.port = port;
    let reply = '';
    let finished = false;

    port.onMessage.addListener((message) => {
      if (!message || message.requestId !== requestId) return;
      if (message.type === MSG.CHAT_DELTA && typeof message.text === 'string') {
        reply += message.text;
        replyText.nodeValue = reply;
        scrollToEnd();
      } else if (message.type === MSG.CHAT_DONE) {
        finished = true;
        if (!reply && typeof message.text === 'string') reply = message.text;
        replyText.nodeValue = reply || '(empty response)';
        state.history.push({ role: 'user', content: composeTextWithContext(text, state.context) });
        state.history.push({ role: 'assistant', content: reply });
        state.port = null;
        port.disconnect();
        setBusy(false);
        setStatus('');
        scrollToEnd();
      } else if (message.type === MSG.CHAT_ERROR) {
        finished = true;
        replyBubble.remove();
        addMessage('error', message.message || 'Request failed.');
        state.port = null;
        port.disconnect();
        setBusy(false);
        setStatus('');
      }
    });
    port.onDisconnect.addListener(() => {
      if (!finished && state.port === port) {
        state.port = null;
        if (!reply) replyBubble.remove();
        setBusy(false);
        setStatus('Connection closed before the answer finished.', 'error');
      }
    });
    port.postMessage({ type: MSG.CHAT_START, requestId, messages: requestMessages, model });
  }

  async function handlePendingAsk() {
    const stored = await chrome.storage.session.get(PENDING_ASK_KEY);
    const pending = stored[PENDING_ASK_KEY];
    if (!pending || typeof pending.prompt !== 'string') return;
    if (Date.now() - Number(pending.createdAt || 0) > 120000) {
      await chrome.storage.session.remove(PENDING_ASK_KEY);
      return;
    }
    await chrome.storage.session.remove(PENDING_ASK_KEY);
    if (pending.context) {
      state.context = pending.context;
      renderContext();
    }
    send(pending.prompt);
  }

  for (const quick of QUICK_PROMPTS) {
    const chip = el('button', 'prompt-chip', quick.label);
    chip.type = 'button';
    chip.addEventListener('click', async () => {
      if (state.busy) return;
      if (quick.needsPage || quick.needsSelection) {
        if (!hasPageContext(state.context)) {
          const ok = await attachPage(false);
          if (!ok) return;
        }
        if (quick.needsSelection && !(state.context && state.context.selection)) {
          setStatus('Select some text on the page first, then choose this prompt.', 'error');
          return;
        }
      }
      send(quick.prompt);
    });
    promptsEl.append(chip);
  }

  pageBtn.addEventListener('click', () => void attachPage(false));
  shotBtn.addEventListener('click', async () => {
    setStatus('Capturing screenshot…');
    const ok = await attachPage(true);
    if (ok) setStatus('Page and screenshot attached.');
  });
  refreshBtn.addEventListener('click', () => void loadModels());
  clearBtn.addEventListener('click', () => {
    stop();
    state.history = [];
    messagesEl.replaceChildren(empty);
    setStatus('Conversation cleared.');
  });
  settingsBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: MSG.OPEN_OPTIONS });
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send(input.value);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send(input.value);
    }
  });
  stopBtn.addEventListener('click', stop);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[STORAGE_KEYS.serverUrl] || changes[STORAGE_KEYS.apiKey] || changes[STORAGE_KEYS.model])) {
      if (!state.busy) void loadSettings();
    }
    if (area === 'session' && changes[PENDING_ASK_KEY] && changes[PENDING_ASK_KEY].newValue) {
      void handlePendingAsk();
    }
  });

  renderContext();
  setBusy(false);
  void loadSettings().then(handlePendingAsk);
}
