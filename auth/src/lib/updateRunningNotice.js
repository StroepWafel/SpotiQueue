export const TEST_UPDATE_RUNNING =
  'Running a test update. This page reloads when it finishes. The current version stays installed.'

export const UPDATE_RUNNING =
  'Running an update. This page will reload once finished.'

export function isTestUpdateRun(run) {
  return !!(run && (run.fake || run.ref === 'test'))
}

/** Test-update wording is only for a test that is actually running. */
export function showTestUpdateRunningNotice({ testUpdate, lastRun } = {}) {
  if (testUpdate) return true
  return lastRun?.status === 'running' && isTestUpdateRun(lastRun)
}

export function updateRunningNotice(opts) {
  return showTestUpdateRunningNotice(opts) ? TEST_UPDATE_RUNNING : UPDATE_RUNNING
}
