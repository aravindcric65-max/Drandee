const { AsyncLocalStorage } = require('async_hooks');

const queryStore = new AsyncLocalStorage();

function isProfilerEnabled() {
  return (
    process.env.NODE_ENV === 'development' ||
    process.env.ENABLE_QUERY_COUNTER === 'true'
  );
}

function recordQueryExecution(durationMs, text) {
  const ctx = queryStore.getStore();
  if (!ctx) return;
  ctx.count += 1;
  ctx.totalDbMs += durationMs;
  if (ctx.queries.length < 25) {
    const snippet = typeof text === 'string'
      ? text.replace(/\s+/g, ' ').trim().slice(0, 90)
      : 'prepared';
    ctx.queries.push({ durationMs: Math.round(durationMs * 10) / 10, snippet });
  }
}

function wrapPoolWithProfiler(pool) {
  if (!pool || pool.__drandeeProfilerWrapped || typeof pool.query !== 'function') {
    return pool;
  }
  const originalQuery = pool.query.bind(pool);
  pool.query = function profiledQuery(...args) {
    if (!isProfilerEnabled()) {
      return originalQuery(...args);
    }
    const start = process.hrtime.bigint();
    const queryText = typeof args[0] === 'string' ? args[0] : args[0]?.text;
    const maybePromise = originalQuery(...args);
    if (maybePromise && typeof maybePromise.then === 'function') {
      return maybePromise.then(
        (res) => {
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          recordQueryExecution(durationMs, queryText);
          return res;
        },
        (err) => {
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          recordQueryExecution(durationMs, queryText);
          throw err;
        }
      );
    }
    return maybePromise;
  };
  pool.__drandeeProfilerWrapped = true;
  return pool;
}

function queryProfilerMiddleware(req, res, next) {
  if (!isProfilerEnabled()) {
    return next();
  }
  const ctx = {
    count: 0,
    totalDbMs: 0,
    queries: [],
  };
  res.on('finish', () => {
    if (ctx.count > 10) {
      console.warn(
        `[SQL_COUNT_WARN] ${req.method} ${req.originalUrl} executed ${ctx.count} queries (${ctx.totalDbMs.toFixed(1)}ms)`
      );
    }
  });
  return queryStore.run(ctx, () => next());
}

function getRequestQueryStats() {
  return queryStore.getStore() || null;
}

module.exports = {
  wrapPoolWithProfiler,
  queryProfilerMiddleware,
  getRequestQueryStats,
  isProfilerEnabled,
};
