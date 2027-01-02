const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('update running notice', () => {
  it('uses test-update wording only while a test update is running', async () => {
    const {
      TEST_UPDATE_RUNNING,
      REAL_UPDATE_RUNNING,
      updateRunningNotice,
      showTestUpdateRunningNotice
    } = await import('../auth/src/lib/updateRunningNotice.js');

    assert.equal(showTestUpdateRunningNotice({ testUpdate: true, lastRun: null }), true);
    assert.equal(
      updateRunningNotice({ testUpdate: true, lastRun: { status: 'succeeded', fake: true, ref: 'test' } }),
      TEST_UPDATE_RUNNING
    );
    assert.equal(
      updateRunningNotice({
        testUpdate: false,
        lastRun: { status: 'running', fake: true, ref: 'test' }
      }),
      TEST_UPDATE_RUNNING
    );

    assert.equal(
      showTestUpdateRunningNotice({
        testUpdate: false,
        lastRun: { status: 'succeeded', fake: true, ref: 'test' }
      }),
      false
    );
    assert.equal(
      updateRunningNotice({
        testUpdate: false,
        lastRun: { status: 'succeeded', fake: true, ref: 'test' }
      }),
      REAL_UPDATE_RUNNING
    );
    assert.equal(
      updateRunningNotice({
        testUpdate: false,
        lastRun: { status: 'running', ref: 'v1.0.1' }
      }),
      REAL_UPDATE_RUNNING
    );
    assert.equal(updateRunningNotice({ testUpdate: false, lastRun: null }), REAL_UPDATE_RUNNING);
  });
});
