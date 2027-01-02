const VOTE_BUMP_FIRST_THRESHOLD_MIN = 1;
const VOTE_BUMP_FIRST_THRESHOLD_MAX = 1000;
const VOTE_BUMP_GROWTH_MIN = 1.1;
const VOTE_BUMP_GROWTH_MAX = 100;
const VOTE_BUMP_MAX_STEPS_MIN = 1;
const VOTE_BUMP_MAX_STEPS_MAX = 10;

function clampVoteBumpFirstThreshold(value) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return VOTE_BUMP_FIRST_THRESHOLD_MIN;
  return Math.min(
    VOTE_BUMP_FIRST_THRESHOLD_MAX,
    Math.max(VOTE_BUMP_FIRST_THRESHOLD_MIN, n)
  );
}

function clampVoteBumpGrowth(value) {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return 3.3;
  const clamped = Math.min(VOTE_BUMP_GROWTH_MAX, Math.max(VOTE_BUMP_GROWTH_MIN, n));
  return Math.round(clamped * 10) / 10;
}

function formatVoteBumpGrowth(value) {
  return clampVoteBumpGrowth(value).toFixed(1);
}

function clampVoteBumpMaxSteps(value) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return VOTE_BUMP_MAX_STEPS_MIN;
  return Math.min(VOTE_BUMP_MAX_STEPS_MAX, Math.max(VOTE_BUMP_MAX_STEPS_MIN, n));
}

function validateVoteBumpConfigKey(key, value) {
  if (key === 'vote_bump_first_threshold') {
    const n = parseInt(value, 10);
    if (
      !Number.isFinite(n) ||
      n < VOTE_BUMP_FIRST_THRESHOLD_MIN ||
      n > VOTE_BUMP_FIRST_THRESHOLD_MAX
    ) {
      return {
        ok: false,
        error: `First threshold must be between ${VOTE_BUMP_FIRST_THRESHOLD_MIN} and ${VOTE_BUMP_FIRST_THRESHOLD_MAX}.`,
        code: 'invalid_vote_bump_first_threshold'
      };
    }
    return { ok: true };
  }

  if (key === 'vote_bump_growth') {
    const n = parseFloat(value);
    if (!Number.isFinite(n) || n < VOTE_BUMP_GROWTH_MIN || n > VOTE_BUMP_GROWTH_MAX) {
      return {
        ok: false,
        error: `Growth must be between ${VOTE_BUMP_GROWTH_MIN} and ${VOTE_BUMP_GROWTH_MAX}.`,
        code: 'invalid_vote_bump_growth'
      };
    }
    return { ok: true };
  }

  if (key === 'vote_bump_max_steps') {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n) || n < VOTE_BUMP_MAX_STEPS_MIN || n > VOTE_BUMP_MAX_STEPS_MAX) {
      return {
        ok: false,
        error: `Max steps must be between ${VOTE_BUMP_MAX_STEPS_MIN} and ${VOTE_BUMP_MAX_STEPS_MAX}.`,
        code: 'invalid_vote_bump_max_steps'
      };
    }
    return { ok: true };
  }

  return null;
}

module.exports = {
  VOTE_BUMP_FIRST_THRESHOLD_MIN,
  VOTE_BUMP_FIRST_THRESHOLD_MAX,
  VOTE_BUMP_GROWTH_MIN,
  VOTE_BUMP_GROWTH_MAX,
  VOTE_BUMP_MAX_STEPS_MIN,
  VOTE_BUMP_MAX_STEPS_MAX,
  clampVoteBumpFirstThreshold,
  clampVoteBumpGrowth,
  formatVoteBumpGrowth,
  clampVoteBumpMaxSteps,
  validateVoteBumpConfigKey
};
