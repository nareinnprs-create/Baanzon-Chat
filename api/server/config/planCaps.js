/**
 * Daily image caps per plan.
 *
 * Kept here rather than inside the generate route because two callers read it:
 * the route that enforces the cap and the pricing meter that displays it. A
 * meter with its own copy of this table drifts the first time a cap changes.
 */
const IMAGE_DAILY_CAPS = {
  free: 5,
  lite: 15,
  pro: 75,
  enterprise: 300,
};

/** Cap for a plan name; unknown plans fall back to free. */
function imageCapFor(plan) {
  return (IMAGE_DAILY_CAPS[String(plan).toLowerCase()] ?? IMAGE_DAILY_CAPS.free);
}

module.exports = { IMAGE_DAILY_CAPS, imageCapFor };
