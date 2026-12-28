const axios = require('axios');
const { logAxiosError } = require('@librechat/api');
const { EModelEndpoint } = require('librechat-data-provider');

const DEFAULT_RETRY_DELAY_MS = 250;

/**
 * @typedef {Object} RetrieveOptions
 * @property {string} thread_id - The ID of the thread to retrieve.
 * @property {string} run_id - The ID of the run to retrieve.
 * @property {number} [timeout] - Optional timeout for the API call.
 * @property {number} [maxRetries] - Optional maximum number of retries for transient failures.
 * @property {number} [retryDelayMs] - Base backoff delay between retries (tests/ops tuning).
 * @property {OpenAIClient} openai - Configuration and credentials for OpenAI API access.
 */

function isRetryableError(error) {
  if (!error?.response) {
    // Network error, timeout or connection reset.
    return true;
  }
  const status = error.response.status;
  return status === 429 || status >= 500;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Asynchronously retrieves data from an API endpoint based on provided thread and run IDs.
 * Retries transient failures (network errors, 429, 5xx) up to `maxRetries` times.
 *
 * @param {RetrieveOptions} options - The options for the retrieve operation.
 * @returns {Promise<Object>} The data retrieved from the API.
 */
async function retrieveRun({
  thread_id,
  run_id,
  timeout,
  maxRetries = 0,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  openai,
}) {
  const appConfig = openai.req.config;
  const { apiKey, baseURL, httpAgent, organization } = openai;
  let url = `${baseURL}/threads/${thread_id}/runs/${run_id}`;

  let headers = {
    Authorization: `Bearer ${apiKey}`,
    'OpenAI-Beta': 'assistants=v1',
  };

  if (organization) {
    headers['OpenAI-Organization'] = organization;
  }

  /** @type {TAzureConfig | undefined} */
  const azureConfig = appConfig.endpoints?.[EModelEndpoint.azureOpenAI];

  if (azureConfig && azureConfig.assistants) {
    delete headers.Authorization;
    headers = { ...headers, ...openai._options.defaultHeaders };
    const queryParams = new URLSearchParams(openai._options.defaultQuery).toString();
    url = `${url}?${queryParams}`;
  }

  const axiosConfig = {
    headers: headers,
    timeout: timeout,
  };

  if (httpAgent) {
    axiosConfig.httpAgent = httpAgent;
    axiosConfig.httpsAgent = httpAgent;
  }

  const retries =
    typeof maxRetries === 'number' && Number.isFinite(maxRetries) && maxRetries > 0
      ? Math.floor(maxRetries)
      : 0;
  let attempt = 0;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const response = await axios.get(url, axiosConfig);
      return response.data;
    } catch (error) {
      if (attempt < retries && isRetryableError(error)) {
        attempt += 1;
        const delay = Math.max(0, retryDelayMs) * 2 ** (attempt - 1);
        if (delay > 0) {
          await sleep(delay);
        }
        continue;
      }
      const message = '[retrieveRun] Failed to retrieve run data:';
      throw new Error(logAxiosError({ message, error }));
    }
  }
}

module.exports = { retrieveRun, isRetryableError };
