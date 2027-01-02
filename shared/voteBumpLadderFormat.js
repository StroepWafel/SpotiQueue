/**
 * Compact ± label for admin bump-ladder preview cells (± plus at most 4 characters).
 * Examples: ±3, ±1.2k, ±139k, ±2.3M, ±1.1B, ±2.3T
 */

const BUMP_LADDER_TIERS = [
  { div: 1e12, suffix: 'T', min: 1e12 },
  { div: 1e9, suffix: 'B', min: 1e9 },
  { div: 1e6, suffix: 'M', min: 1e6 },
  { div: 1e3, suffix: 'k', min: 1e3 }
]

function isWholeNumber(n) {
  return Math.abs(n - Math.round(n)) < 1e-9
}

/** Suffix counts toward the 4-character budget (e.g. 1.2k, 139k, 2.3M). */
function formatBumpScaledBody(scaled, suffix) {
  if (scaled < 10) {
    const tenths = Math.round(scaled * 10) / 10
    if (isWholeNumber(tenths)) {
      return `${Math.round(tenths)}${suffix}`
    }
    return `${tenths.toFixed(1)}${suffix}`
  }

  return `${Math.round(scaled)}${suffix}`
}

function formatVoteBumpLadderVotes(raw) {
  const v = Math.abs(Math.round(Number(raw)))
  if (!Number.isFinite(v) || v === 0) return '±0'

  if (v < 1000) {
    return `±${v}`
  }

  let tierIndex = BUMP_LADDER_TIERS.findIndex((tier) => v >= tier.min)
  if (tierIndex < 0) {
    return `±${v}`
  }

  while (tierIndex >= 0) {
    const tier = BUMP_LADDER_TIERS[tierIndex]
    const body = formatBumpScaledBody(v / tier.div, tier.suffix)
    if (body.length <= 4) {
      return `±${body}`
    }
    tierIndex -= 1
  }

  return `±${v}`
}

export { formatVoteBumpLadderVotes, formatBumpScaledBody };
