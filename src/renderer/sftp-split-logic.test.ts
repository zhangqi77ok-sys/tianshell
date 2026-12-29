import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSftpHostState, resolveSplitVisibility } from './sftp-split-logic.ts';

test('仅在线 SSH 会话可操作文件', () => {
  const session = { sessionId: 's', alias: 'demo', username: 'dev', closed: false, kind: 'ssh' } as const;
  assert.equal(resolveSftpHostState(null).canSftp, false);
  assert.equal(resolveSftpHostState({ ...session, kind: 'local' }).canSftp, false);
  assert.equal(resolveSftpHostState({ ...session, closed: true }).canSftp, false);
  assert.equal(resolveSftpHostState(session).canSftp, true);
});

test('分屏设置跨视图保留，只有终端视图允许并排展示', () => {
  for (const sftpSideSplit of [true, false]) {
    for (const currentView of ['monitor', 'sftp', 'terminal'] as const) {
      const view = resolveSplitVisibility({ currentView, sftpSideSplit });
      assert.equal(view.isSplitActive, sftpSideSplit);
      assert.equal(view.showMonitor, currentView === 'monitor');
      assert.equal(view.showTerminal, currentView === 'terminal');
      assert.equal(view.showSftp, currentView === 'sftp' || (currentView === 'terminal' && sftpSideSplit));
    }
  }
});
