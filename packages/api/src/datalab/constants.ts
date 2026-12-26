/** Hard caps shared by the Data Lab routes, store and Python bridge. */
export const DATA_LAB_MAX_DASHBOARDS = 50;
export const DATA_LAB_MAX_ROWS = 5000;
export const DATA_LAB_MAX_COLUMNS = 100;
export const DATA_LAB_MAX_NAME = 80;
export const DATA_LAB_MAX_FILTERS = 20;
export const DATA_LAB_MAX_DERIVED = 10;
/** Largest table file the client will parse locally (10 MiB). */
export const DATA_LAB_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DATA_LAB_MAX_CODE_LENGTH = 20_000;
export const DATA_LAB_CHART_KINDS = ['line', 'bar', 'pie'] as const;
export const DATA_LAB_SHARE_MODES = ['live', 'snapshot'] as const;
export const DATA_LAB_QUERY_OPERATORS = ['contains', 'equals', 'greaterThan', 'lessThan'] as const;
export const DATA_LAB_QUERY_MODES = ['cumulative', 'percent'] as const;

/** Share tokens are base64url strings generated server-side; anything else is rejected. */
export const DATA_LAB_SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
