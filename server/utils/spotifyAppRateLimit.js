/** OSS stub: no shared app budget tracking in Phase 1. */
function isAppBudgetExhausted() {
  return false;
}

function recordAppApiCall() {}

function noteAppRateLimited() {
  return null;
}

function appBudgetSnapshot() {
  return {};
}

module.exports = {
  isAppBudgetExhausted,
  recordAppApiCall,
  noteAppRateLimited,
  appBudgetSnapshot
};