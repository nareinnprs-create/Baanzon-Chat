const express = require('express');
const mongoose = require('mongoose');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');

/**
 * Saved Data Lab views ("dashboards"): a named table snapshot plus the view
 * state (filters, derived series, chart kind) that produced it. One collection,
 * owner-scoped, capped so a user cannot grow it without bound.
 */
const router = express.Router();
router.use(requireJwtAuth);

const MAX_DASHBOARDS = 50;
const MAX_ROWS = 5000;
const MAX_NAME = 80;
const QUERY_MODEL = process.env.DATALAB_QUERY_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const QUERY_OPERATORS = ['contains', 'equals', 'greaterThan', 'lessThan'];
const QUERY_MODES = ['cumulative', 'percent'];
const QUERY_CHARTS = ['line', 'bar', 'pie'];

const dashboards = () => mongoose.connection.db.collection('datalab_dashboards');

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

const summary = (doc) => ({
  id: String(doc._id),
  name: doc.name,
  createdAt: doc.createdAt,
  rowCount: doc.table?.rows?.length ?? 0,
  columnCount: doc.table?.columns?.length ?? 0,
});

router.get('/dashboards', async (req, res) => {
  try {
    const rows = await dashboards()
      .find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(MAX_DASHBOARDS)
      .toArray();
    return res.json({ dashboards: rows.map(summary) });
  } catch {
    return res.status(500).json({ error: 'Failed to list dashboards' });
  }
});

router.post('/dashboards', async (req, res) => {
  const { name, table, filters, derived, chartKind } = req.body ?? {};
  if (typeof name !== 'string' || name.trim() === '' || name.trim().length > MAX_NAME) {
    return res.status(400).json({ error: `name must be 1-${MAX_NAME} characters` });
  }
  if (
    table == null ||
    !Array.isArray(table.columns) ||
    !Array.isArray(table.rows) ||
    table.columns.length === 0
  ) {
    return res.status(400).json({ error: 'table with columns and rows is required' });
  }
  try {
    const count = await dashboards().countDocuments({ userId: req.user.id });
    if (count >= MAX_DASHBOARDS) {
      return res.status(409).json({ error: `At most ${MAX_DASHBOARDS} saved views` });
    }
    const doc = {
      userId: req.user.id,
      name: name.trim(),
      table: { columns: table.columns, rows: table.rows.slice(0, MAX_ROWS) },
      filters: Array.isArray(filters) ? filters : [],
      derived: Array.isArray(derived) ? derived : [],
      chartKind: typeof chartKind === 'string' ? chartKind : 'line',
      createdAt: new Date(),
    };
    const inserted = await dashboards().insertOne(doc);
    return res.status(201).json({ dashboard: summary({ ...doc, _id: inserted.insertedId }) });
  } catch {
    return res.status(500).json({ error: 'Failed to save dashboard' });
  }
});

router.get('/dashboards/:id', async (req, res) => {
  try {
    const doc = await dashboards().findOne({
      _id: new mongoose.Types.ObjectId(req.params.id),
      userId: req.user.id,
    });
    if (!doc) {
      return res.status(404).json({ error: 'Dashboard not found' });
    }
    return res.json({
      id: String(doc._id),
      name: doc.name,
      table: doc.table,
      filters: doc.filters ?? [],
      derived: doc.derived ?? [],
      chartKind: doc.chartKind ?? 'line',
    });
  } catch {
    return res.status(404).json({ error: 'Dashboard not found' });
  }
});

router.delete('/dashboards/:id', async (req, res) => {
  try {
    const result = await dashboards().deleteOne({
      _id: new mongoose.Types.ObjectId(req.params.id),
      userId: req.user.id,
    });
    return res.json({ deleted: result.deletedCount === 1 });
  } catch {
    return res.json({ deleted: false });
  }
});

module.exports = router;
