import { STORAGE_KEYS, normalizeServerUrl } from '../lib/config.js';
import { MSG } from '../lib/protocol.js';

const form = document.getElementById('settings-form');
const serverInput = document.getElementById('server-url');
const apiKeyInput = document.getElementById('api-key');
const modelSelect = document.getElementById('model');
const status = document.getElementById('status');

function setStatus(text, kind) {
  status.textContent = text;
  status.className = kind || '';
}

async function loadModels(preferred) {
  modelSelect.replaceChildren(new Option('Loading agents…', ''));
  const response = await chrome.runtime.sendMessage({ type: MSG.LIST_MODELS });
  modelSelect.replaceChildren();
  if (!response || !response.ok) {
    modelSelect.append(new Option('Save an API key to load agents', ''));
    if (preferred) modelSelect.append(new Option(preferred, preferred, true, true));
    return false;
  }
  const models = response.models || [];
  if (models.length === 0) {
    modelSelect.append(new Option('No remote agents available', ''));
  }
  for (const model of models) {
    const label = model.name && model.name !== model.id ? `${model.name} (${model.id})` : model.id;
    modelSelect.append(new Option(label, model.id));
  }
  if (preferred && models.some((m) => m.id === preferred)) modelSelect.value = preferred;
  return true;
}

async function init() {
  const stored = await chrome.storage.local.get([STORAGE_KEYS.serverUrl, STORAGE_KEYS.apiKey, STORAGE_KEYS.model]);
  serverInput.value = stored[STORAGE_KEYS.serverUrl] || '';
  apiKeyInput.value = stored[STORAGE_KEYS.apiKey] || '';
  const preferred = stored[STORAGE_KEYS.model] || '';
  if (apiKeyInput.value) {
    await loadModels(preferred);
  } else {
    modelSelect.replaceChildren(new Option('Add an API key first', ''));
  }
}

document.getElementById('test').addEventListener('click', async () => {
  try {
    serverInput.value = normalizeServerUrl(serverInput.value);
  } catch (error) {
    setStatus(error.message, 'error');
    return;
  }
  await chrome.storage.local.set({
    [STORAGE_KEYS.serverUrl]: serverInput.value,
    [STORAGE_KEYS.apiKey]: apiKeyInput.value.trim(),
  });
  setStatus('Testing connection…', '');
  const ok = await loadModels(modelSelect.value);
  if (ok) {
    await chrome.storage.local.set({ [STORAGE_KEYS.model]: modelSelect.value || '' });
    setStatus('Connected. Agents loaded.', 'ok');
  } else {
    setStatus('Could not load agents. Check the server URL and API key.', 'error');
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  let serverUrl;
  try {
    serverUrl = normalizeServerUrl(serverInput.value);
  } catch (error) {
    setStatus(error.message, 'error');
    serverInput.focus();
    return;
  }
  await chrome.storage.local.set({
    [STORAGE_KEYS.serverUrl]: serverUrl,
    [STORAGE_KEYS.apiKey]: apiKeyInput.value.trim(),
    [STORAGE_KEYS.model]: modelSelect.value || '',
  });
  serverInput.value = serverUrl;
  setStatus('Settings saved.', 'ok');
});

void init();
