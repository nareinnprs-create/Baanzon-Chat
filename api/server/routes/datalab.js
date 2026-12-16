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

const dashboards = () => mongoose.connection.db.collection('datalab_dashboards');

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
