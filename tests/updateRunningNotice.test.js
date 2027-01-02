const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('update running notice', () => {
  it('uses test-update wording only while a test update is running', async () => {
    const {
      TEST_UPDATE_RUNNING,
      UPDATE_RUNNING,
      updateRunningNotice,
      showTestUpdateRunningNotice
    } = await import('../auth/src/lib/updateRunningNotice.js');

    assert.equal(UPDATE_RUNNING, 'Running an update. This page will reload once finished.');
    assert.equal(
      TEST_UPDATE_RUNNING,
      'Running a test update. This page reloads when it finishes. The current version stays installed.'
    );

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
      UPDATE_RUNNING
    );
    assert.equal(
      updateRunningNotice({
        testUpdate: false,
        lastRun: { status: 'running', ref: 'v1.0.1' }
      }),
      UPDATE_RUNNING
    );
    assert.equal(updateRunningNotice({ testUpdate: false, lastRun: null }), UPDATE_RUNNING);
  });
});
