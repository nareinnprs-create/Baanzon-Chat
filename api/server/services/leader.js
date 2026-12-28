const { logger: defaultLogger } = require('@librechat/data-schemas');

/**
 * Leader-guarded timer helper for in-process background jobs (B-03).
 *
 * `isLeader` comes from `@librechat/api`'s cluster LeaderElection: with Redis
 * enabled it returns true on exactly one replica, and without Redis it always
 * returns true so single-process deployments keep running every timer.
 * Each tick re-checks leadership so a replica that loses the lease stops
 * executing jobs on the next interval.
 */
function defaultIsLeader() {
  try {
    const { isLeader } = require('@librechat/api');
    if (typeof isLeader === 'function') {
      return isLeader();
    }
  } catch {
    // fall through to single-process behavior
  }
  return Promise.resolve(true);
}

function resolveLogger(logger) {
  return logger ?? defaultLogger ?? console;
}

/**
 * @param {object} options
 * @param {string} options.name - Job name for logs.
 * @param {number} options.intervalMs - Tick interval in milliseconds.
 * @param {() => Promise<void>|void} options.run - Job body, executed only on the leader.
 * @param {() => Promise<boolean>} [options.isLeader] - Leadership check.
 * @param {boolean} [options.runOnStart=true] - Run one tick immediately.
 * @param {object} [options.logger] - Logger override.
 */
function startLeaderTimer({
  name,
  intervalMs,
  run,
  isLeader,
  runOnStart = true,
  logger,
}) {
  if (!(intervalMs > 0)) {
    throw new Error(`startLeaderTimer(${name}): intervalMs must be positive`);
  }
  const log = resolveLogger(logger);
  const checkLeader = isLeader ?? defaultIsLeader;
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) {
      return;
    }
    running = true;
    try {
      if (!(await checkLeader())) {
        return;
      }
      await run();
    } catch (error) {
      log.warn?.(`[leader] ${name} tick failed`, { error: error?.message ?? String(error) });
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  if (runOnStart) {
    void tick();
  }

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    tick,
    isRunning: () => !stopped,
  };
}

/**
 * Runs `run` only when this process is the leader. Returns true when it ran.
 */
async function runIfLeader(name, run, { isLeader, logger } = {}) {
  const log = resolveLogger(logger);
  const checkLeader = isLeader ?? defaultIsLeader;
  let leader = false;
  try {
    leader = await checkLeader();
  } catch (error) {
    log.warn?.(`[leader] ${name} leadership check failed`, {
      error: error?.message ?? String(error),
    });
    return false;
  }
  if (!leader) {
    return false;
  }
  await run();
  return true;
}

module.exports = { startLeaderTimer, runIfLeader, defaultIsLeader };
