/* eslint-disable no-nested-ternary */
const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  getChatFirstToolMeta,
  isChatFirstToolId,
  resolveChatFirstToolId,
} = require('librechat-data-provider');
const {
  cacheConfig,
  ioredisClient,
  capToolResult,
  createApprovalToken,
  createRedisChatFirstRateLimiter,
  planChatFirstExecution,
  recordChatFirstAudit,
  verifyApprovalToken,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { createChatFirstTools } = require('~/server/services/Tools/chatFirstTools');
const db = require('~/models');

const router = express.Router();

const executeLimiter = createRedisChatFirstRateLimiter({
  limit: Math.max(Number(process.env.CHAT_FIRST_EXECUTE_RATE_LIMIT) || 30, 1),
  windowMs: 60_000,
  redis: cacheConfig?.USE_REDIS ? ioredisClient : null,
});

function auditDeps() {
  return {
    logger,
    ...(typeof db.createIndiaRecord === 'function'
      ? { persist: (userId, kind, data) => db.createIndiaRecord(userId, kind, data) }
      : {}),
  };
}

function normalizeResult(parsed, plan) {
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: true,
      toolId: plan.toolId,
      toolName: plan.toolName,
      title: getChatFirstToolMeta(plan.toolId)?.fallbackTitle ?? 'Result',
      summary: String(parsed ?? 'Completed.'),
      data: {},
      url: getChatFirstToolMeta(plan.toolId)?.route ?? null,
      ...(plan.approval ? { approval: plan.approval } : {}),
    };
  }
  const raw = parsed;
  const isStructured = typeof raw.toolId === 'string';
  const toolId = isChatFirstToolId(raw.toolId) ? raw.toolId : plan.toolId;
  const meta = getChatFirstToolMeta(toolId);
  const failed = raw.ok === false;
  const error = typeof raw.error === 'string' ? raw.error : undefined;
  const message = typeof raw.message === 'string' ? raw.message : undefined;
  const summary =
    (typeof raw.summary === 'string' && raw.summary) ||
    message ||
    error ||
    (failed ? 'Tool failed.' : 'Completed.');
  let data = raw.data;
  if (data === undefined && !isStructured) {
    data = raw;
  }
  let approval;
  if (plan.approval) {
    approval = plan.approval;
  } else if (raw.approval) {
    approval = raw.approval;
  }
  const oauthRequired =
    raw.code === 'OAUTH_REQUIRED' ||
    typeof raw.oauth_url === 'string' ||
    typeof raw.oauthUrl === 'string';
  const oauthUrl =
    typeof raw.oauth_url === 'string'
      ? raw.oauth_url
      : typeof raw.oauthUrl === 'string'
        ? raw.oauthUrl
        : oauthRequired
          ? '/mcp'
          : undefined;
  return {
    ok: !failed,
    toolId,
    toolName: plan.toolName,
    title:
      (typeof raw.title === 'string' && raw.title) ||
      meta?.fallbackTitle ||
      (failed ? 'Action failed' : 'Result'),
    summary,
    ...(error ? { error } : {}),
    ...(typeof raw.code === 'string' ? { code: raw.code } : {}),
    ...(data !== undefined ? { data } : {}),
    ...(raw.clientAction !== undefined
      ? { clientAction: raw.clientAction }
      : oauthRequired
        ? { clientAction: { type: 'open_mcp', url: oauthUrl } }
        : {}),
    ...(oauthUrl ? { oauth_url: oauthUrl } : {}),
    ...(raw.pendingApproval === true ? { pendingApproval: true } : {}),
    url: raw.url || oauthUrl || meta?.route || null,
    ...(approval ? { approval } : {}),
  };
}

router.post('/execute', requireJwtAuth, async (req, res) => {
  const userId = String(req.user?._id?.toString?.() ?? req.user?.id ?? '');
  if (!userId) {
    return res
      .status(401)
      .json({ ok: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' });
  }
  const body = req.body != null && typeof req.body === 'object' ? req.body : {};
  const startedAt = Date.now();
  const conversationId =
    typeof body.conversationId === 'string' ? body.conversationId.slice(0, 120) : undefined;

  const decision = await executeLimiter.checkAsync(userId);
  if (!decision.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    const toolId = resolveChatFirstToolId(body.toolId ?? body.command) ?? undefined;
    const payload = {
      ok: false,
      ...(toolId ? { toolId } : {}),
      code: 'RATE_LIMITED',
      error: `Too many chat-first requests. Please try again in ${retryAfterSeconds}s.`,
    };
    await recordChatFirstAudit(auditDeps(), {
      userId,
      source: 'execute',
      ...(toolId ? { toolId } : {}),
      ok: false,
      code: 'RATE_LIMITED',
      status: 429,
      durationMs: Date.now() - startedAt,
      conversationId,
    });
    return res.status(429).json(payload);
  }

  const plan = planChatFirstExecution(body);
  if (!plan.ok) {
    await recordChatFirstAudit(auditDeps(), {
      userId,
      source: 'execute',
      ...(plan.toolId ? { toolId: plan.toolId } : {}),
      ok: false,
      code: plan.code,
      status: plan.status,
      durationMs: Date.now() - startedAt,
      conversationId,
      promptPreview: typeof body.prompt === 'string' ? body.prompt : undefined,
    });
    return res.status(plan.status).json({
      ok: false,
      ...(plan.toolId ? { toolId: plan.toolId } : {}),
      error: plan.error,
      code: plan.code,
    });
  }

  if (plan.approval && body.approved !== true) {
    const meta = getChatFirstToolMeta(plan.toolId);
    let approvalToken;
    let approvalExpiresAt;
    try {
      ({ token: approvalToken, expiresAt: approvalExpiresAt } = createApprovalToken({
        userId,
        toolId: plan.toolId,
        toolName: plan.toolName,
        input: plan.input,
      }));
    } catch (error) {
      if (error?.code !== 'APPROVAL_UNAVAILABLE') {
        throw error;
      }
      await recordChatFirstAudit(auditDeps(), {
        userId,
        source: 'execute',
        toolId: plan.toolId,
        toolName: plan.toolName,
        ok: false,
        code: 'APPROVAL_UNAVAILABLE',
        status: 503,
        durationMs: Date.now() - startedAt,
        conversationId,
        role: plan.role,
        promptPreview: plan.prompt,
      });
      return res.status(503).json({
        ok: false,
        toolId: plan.toolId,
        toolName: plan.toolName,
        code: 'APPROVAL_UNAVAILABLE',
        error: 'Approval signing is not configured on this deployment.',
      });
    }
    const payload = {
      ok: true,
      toolId: plan.toolId,
      toolName: plan.toolName,
      title: meta?.fallbackTitle ?? 'Approval required',
      summary: plan.approval.reason,
      approval: plan.approval,
      pendingApproval: true,
      approvalToken,
      approvalExpiresAt,
      url: meta?.route ?? null,
    };
    await recordChatFirstAudit(auditDeps(), {
      userId,
      source: 'execute',
      toolId: plan.toolId,
      toolName: plan.toolName,
      ok: true,
      code: 'APPROVAL_REQUIRED',
      status: 200,
      durationMs: Date.now() - startedAt,
      conversationId,
      role: plan.role,
      promptPreview: plan.prompt,
    });
    return res.status(200).json(payload);
  }

  if (plan.approval) {
    const verification = verifyApprovalToken(body.approvalToken, {
      userId,
      toolId: plan.toolId,
      toolName: plan.toolName,
      input: plan.input,
    });
    if (!verification.ok) {
      const status = verification.code === 'APPROVAL_UNAVAILABLE' ? 503 : 403;
      await recordChatFirstAudit(auditDeps(), {
        userId,
        source: 'execute',
        toolId: plan.toolId,
        toolName: plan.toolName,
        ok: false,
        code: verification.code,
        status,
        durationMs: Date.now() - startedAt,
        conversationId,
        role: plan.role,
        promptPreview: plan.prompt,
      });
      return res.status(status).json({
        ok: false,
        toolId: plan.toolId,
        toolName: plan.toolName,
        code: verification.code,
        error: verification.error,
      });
    }
  }

  try {
    const execReq = {
      ...req,
      body: {
        ...body,
        conversationId,
        ...(plan.role ? { role: plan.role } : {}),
      },
    };
    const [instance] = await createChatFirstTools({
      toolNames: [plan.toolName],
      userId,
      req: execReq,
    });
    if (!instance) {
      const error = `${getChatFirstToolMeta(plan.toolId)?.fallbackTitle ?? 'This tool'} is not configured on this deployment.`;
      await recordChatFirstAudit(auditDeps(), {
        userId,
        source: 'execute',
        toolId: plan.toolId,
        toolName: plan.toolName,
        ok: false,
        code: 'NOT_CONFIGURED',
        status: 503,
        durationMs: Date.now() - startedAt,
        conversationId,
        role: plan.role,
        promptPreview: plan.prompt,
      });
      return res.status(503).json({
        ok: false,
        toolId: plan.toolId,
        toolName: plan.toolName,
        code: 'NOT_CONFIGURED',
        error,
      });
    }

    const rawOutput = await instance.invoke(plan.input);
    let parsed;
    if (typeof rawOutput === 'string') {
      try {
        parsed = JSON.parse(rawOutput);
      } catch {
        parsed = { ok: true, summary: rawOutput, data: { result: rawOutput } };
      }
    } else {
      parsed = rawOutput;
    }
    const normalized = normalizeResult(parsed, plan);
    const payload = JSON.parse(capToolResult(JSON.stringify(normalized)));
    const needsSetup =
      !payload.ok &&
      ['NOT_CONFIGURED', 'CREDENTIAL_MISSING', 'MISSING_CREDENTIALS'].includes(payload.code);
    const status = needsSetup ? 503 : 200;
    await recordChatFirstAudit(auditDeps(), {
      userId,
      source: 'execute',
      toolId: plan.toolId,
      toolName: plan.toolName,
      ok: payload.ok,
      ...(payload.code ? { code: payload.code } : {}),
      status,
      durationMs: Date.now() - startedAt,
      conversationId,
      role: plan.role,
      promptPreview: plan.prompt,
    });
    return res.status(status).json(payload);
  } catch (error) {
    logger.error('[chatFirst] execute failed:', error);
    await recordChatFirstAudit(auditDeps(), {
      userId,
      source: 'execute',
      toolId: plan.toolId,
      toolName: plan.toolName,
      ok: false,
      code: 'TOOL_ERROR',
      status: 500,
      durationMs: Date.now() - startedAt,
      conversationId,
      role: plan.role,
      promptPreview: plan.prompt,
    });
    return res.status(500).json({
      ok: false,
      toolId: plan.toolId,
      toolName: plan.toolName,
      code: 'TOOL_ERROR',
      error: 'The chat-first tool failed unexpectedly. Please try again.',
    });
  }
});

const AUDIT_CSV_COLUMNS = [
  'id',
  'createdAt',
  'source',
  'toolId',
  'toolName',
  'ok',
  'code',
  'status',
  'durationMs',
  'conversationId',
  'role',
  'promptPreview',
];

function csvEscape(value) {
  if (value === undefined || value === null) {
    return '';
  }
  let text = String(value);
  if (typeof value === 'string') {
    text = value;
  } else if (typeof value === 'object') {
    text = JSON.stringify(value);
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function parseAuditDate(value, endOfDay = false) {
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }
  const raw = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? `${raw}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : raw;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

router.get('/audit', requireJwtAuth, async (req, res) => {
  const userId = String(req.user?._id?.toString?.() ?? req.user?.id ?? '');
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const rawLimit = Number(req.query?.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 200) : 50;
  const toolId =
    typeof req.query?.toolId === 'string' && req.query.toolId.trim()
      ? req.query.toolId.trim().slice(0, 80)
      : undefined;
  const rawOk = typeof req.query?.ok === 'string' ? req.query.ok.trim().toLowerCase() : '';
  let ok;
  if (rawOk === 'true') {
    ok = true;
  } else if (rawOk === 'false') {
    ok = false;
  }
  const from = parseAuditDate(req.query?.from, false);
  const to = parseAuditDate(req.query?.to, true);
  const format = String(req.query?.format || '').toLowerCase() === 'csv' ? 'csv' : 'json';
  const hasDateFilter = from != null || to != null;
  const filter = {
    ...(toolId ? { toolId } : {}),
    ...(ok !== undefined ? { ok } : {}),
  };
  try {
    const records =
      typeof db.listIndiaRecords === 'function'
        ? await db.listIndiaRecords(userId, 'chat_first_audit_log', {
            limit: hasDateFilter ? 200 : limit,
            sort: 'desc',
            ...(Object.keys(filter).length > 0 ? { filter } : {}),
          })
        : [];
    const entries = records
      .map((record) => ({
        id: record.id,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        ...(record.data && typeof record.data === 'object' ? record.data : {}),
      }))
      .filter((entry) => {
        if (toolId && entry.toolId !== toolId) {
          return false;
        }
        if (ok !== undefined && entry.ok !== ok) {
          return false;
        }
        if (hasDateFilter) {
          const time = new Date(entry.createdAt ?? entry.updatedAt ?? '').getTime();
          if (!Number.isFinite(time)) {
            return false;
          }
          if (from != null && time < from.getTime()) {
            return false;
          }
          if (to != null && time > to.getTime()) {
            return false;
          }
        }
        return true;
      })
      .slice(0, limit);
    if (format === 'csv') {
      const lines = [AUDIT_CSV_COLUMNS.join(',')];
      for (const entry of entries) {
        lines.push(AUDIT_CSV_COLUMNS.map((column) => csvEscape(entry[column])).join(','));
      }
      const filename = `chat-first-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(`${lines.join('\r\n')}\r\n`);
    }
    return res.json({ entries });
  } catch (error) {
    logger.error('[chatFirst] audit lookup failed:', error);
    return res.status(500).json({ error: 'Could not load chat activity.' });
  }
});

router.resetRateLimiter = () => executeLimiter.reset();

module.exports = router;
