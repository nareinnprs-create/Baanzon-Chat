const express = require('express');
const mongoose = require('mongoose');
const {
  createDataLabHandlers,
  createDataLabPythonRunner,
  createMongoDataLabStore,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');

/**
 * Data Lab routes. Dashboard CRUD, share links, limits and the Python sandbox
 * bridge live in `packages/api/src/datalab`; this file wires them and keeps the
 * natural-language `/query` adapter that talks to Cloudflare Workers AI.
 */
const router = express.Router();
const handlers = createDataLabHandlers({
  store: createMongoDataLabStore(mongoose),
  runPython: createDataLabPythonRunner(),
});

const QUERY_MODEL = process.env.DATALAB_QUERY_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const QUERY_OPERATORS = ['contains', 'equals', 'greaterThan', 'lessThan'];
const QUERY_MODES = ['cumulative', 'percent'];
const QUERY_CHARTS = ['line', 'bar', 'pie'];

/** Read-only share links are public by design; the token is the capability. */
router.get('/shared/:token', handlers.getSharedDashboard);

router.use(requireJwtAuth);

/**
 * Natural-language view change: the text model turns a question into a
 * filter/derive/sort/chart spec which is validated against the real columns
 * before the client applies it. Nothing the model says is trusted verbatim.
 */
router.post('/query', async (req, res) => {
  const { query, columns, sampleRows } = req.body ?? {};
  if (
    typeof query !== 'string' ||
    query.trim() === '' ||
    !Array.isArray(columns) ||
    columns.length === 0
  ) {
    return res.status(400).json({ error: 'query and columns are required' });
  }
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!account || !token) {
    return res.status(503).json({ error: 'Data Lab query is not configured' });
  }
  const colSummary = columns.slice(0, 40).map((column) => ({
    key: String(column.key),
    label: String(column.label ?? column.key),
    type: String(column.type ?? 'string'),
  }));
  const rowsSample = Array.isArray(sampleRows) ? sampleRows.slice(0, 20) : [];
  const prompt = [
    'You translate a question about a table into a JSON view change.',
    `Available columns: ${JSON.stringify(colSummary)}`,
    `Sample rows: ${JSON.stringify(rowsSample)}`,
    'Reply with ONLY a JSON object: {"filters":[{"column":"<key>","operator":"contains|equals|greaterThan|lessThan","value":"<text>"}],"derived":[{"column":"<key>","mode":"cumulative|percent"}],"sort":{"column":"<key>","direction":"asc|desc"},"chartKind":"line|bar|pie","explanation":"<one short sentence>"}',
    'Use empty arrays and null when the question does not ask for that. Only use column keys from the list.',
    `Question: ${query.trim().slice(0, 500)}`,
  ].join('\n');
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          model: QUERY_MODEL,
          messages: [
            { role: 'system', content: 'You output strict JSON only.' },
            { role: 'user', content: prompt },
          ],
        }),
      },
    );
    if (!response.ok) {
      return res.status(502).json({ error: 'The query model is unavailable' });
    }
    const payload = await response.json();
    const raw = String(payload?.choices?.[0]?.message?.content ?? '');
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return res.status(422).json({ error: 'The model did not return a view' });
    }
    let spec;
    try {
      spec = JSON.parse(jsonMatch[0]);
    } catch {
      return res.status(422).json({ error: 'The model returned invalid JSON' });
    }
    const keys = new Set(colSummary.map((column) => column.key));
    const labels = new Map(colSummary.map((column) => [column.key, column.label]));
    const numericKeys = new Set(
      colSummary.filter((column) => column.type === 'number').map((column) => column.key),
    );
    const filters = (Array.isArray(spec.filters) ? spec.filters : [])
      .filter(
        (filter) =>
          filter &&
          keys.has(String(filter.column)) &&
          QUERY_OPERATORS.includes(filter.operator) &&
          filter.value !== undefined &&
          filter.value !== null &&
          String(filter.value).trim() !== '',
      )
      .slice(0, 5)
      .map((filter) => ({
        column: String(filter.column),
        operator: filter.operator,
        value: String(filter.value),
      }));
    const derived = (Array.isArray(spec.derived) ? spec.derived : [])
      .filter(
        (item) => item && numericKeys.has(String(item.column)) && QUERY_MODES.includes(item.mode),
      )
      .slice(0, 3)
      .map((item) => ({
        key: `derived_${item.column}_${item.mode}`,
        label: `${labels.get(String(item.column)) ?? item.column} (${item.mode})`,
        column: String(item.column),
        mode: item.mode,
      }));
    const sort =
      spec.sort &&
      keys.has(String(spec.sort.column)) &&
      ['asc', 'desc'].includes(spec.sort.direction)
        ? { key: String(spec.sort.column), direction: spec.sort.direction }
        : null;
    const chartKind = QUERY_CHARTS.includes(spec.chartKind) ? spec.chartKind : null;
    const explanation = typeof spec.explanation === 'string' ? spec.explanation.slice(0, 200) : '';
    return res.json({ filters, derived, sort, chartKind, explanation });
  } catch {
    return res.status(502).json({ error: 'The query model did not answer' });
  }
});

router.get('/dashboards', handlers.listDashboards);
router.post('/dashboards', handlers.createDashboard);
router.get('/dashboards/:id', handlers.getDashboard);
router.delete('/dashboards/:id', handlers.deleteDashboard);
router.post('/dashboards/:id/share', handlers.shareDashboard);
router.delete('/dashboards/:id/share', handlers.unshareDashboard);
router.post('/python', handlers.runPython);

module.exports = router;
