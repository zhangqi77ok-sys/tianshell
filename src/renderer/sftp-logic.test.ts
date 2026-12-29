import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeChunkPlan,
  deletePrompt,
  editorSaveBlock,
  failedLoadEffect,
  filterTransferTasks,
  formatEta,
  formatSpeed,
  keepEditorOpen,
  chmodPrompt,
  parseOctalMode,
  planUploads,
  remoteChildPath,
  remoteSubPath,
  shortenPathMiddle,
  shouldRefreshOnUploadDone,
  summarizeTransfers,
} from './sftp-logic.ts';

test('删除符号链接不会说成递归删除目录', () => {
  const link = deletePrompt('symlink', 'link');
  assert.match(link.title, /链接/);
  assert.match(link.body, /不会删除它指向的/);
  const dir = deletePrompt('dir', 'logs');
  assert.match(dir.body, /递归删除/);
  const file = deletePrompt('file', 'a.txt');
  assert.match(file.body, /文件会从远端删除/);
});

test('符号链接的权限框说明改的是目标', () => {
  assert.match(chmodPrompt('symlink'), /指向的文件/);
  assert.match(chmodPrompt('symlink'), /不是链接本身/);
  assert.doesNotMatch(chmodPrompt('file'), /链接/);
  assert.match(chmodPrompt('dir'), /八进制/);
});

test('只预览了前一段的文件不能写回', () => {
  assert.equal(editorSaveBlock(false), null);
  assert.match(editorSaveBlock(true) ?? '', /截掉/);
});

test('目录跳转失败时留下已经列出的文件', () => {
  assert.equal(failedLoadEffect(true), 'keep');
  assert.equal(failedLoadEffect(false), 'show-error');
});

test('未确认放弃时，编辑器保持打开', () => {
  assert.equal(keepEditorOpen(true, false), true);
  assert.equal(keepEditorOpen(true, true), false);
  assert.equal(keepEditorOpen(false, false), false);
});

test('上传路径停在当前目录里', () => {
  assert.equal(remoteChildPath('/var/log', 'app.log'), '/var/log/app.log');
  assert.equal(remoteChildPath('/', 'a.txt'), '/a.txt');
  assert.equal(remoteChildPath('/tmp/', 'a.txt'), '/tmp/a.txt');
  assert.equal(remoteChildPath('/tmp', '../etc/passwd'), null);
  assert.equal(remoteChildPath('/tmp', 'a/b'), null);
  assert.equal(remoteChildPath('/tmp', '.'), null);
  assert.equal(remoteChildPath('/tmp', ''), null);
});

test('上传计划放行任意大小文件，拒绝坏名字和重名，并指出会覆盖的文件', () => {
  const plan = planUploads('/data', ['keep.txt', 'old.txt'], [
    { name: 'new.txt', size: 12 },
    { name: 'old.txt', size: 4 },
    { name: 'big.iso', size: 5 * 1024 * 1024 * 1024 },
    { name: '../x', size: 1 },
    { name: 'new.txt', size: 3 },
  ]);
  assert.deepEqual(plan.send.map((item) => item.path), ['/data/new.txt', '/data/old.txt', '/data/big.iso']);
  assert.deepEqual(plan.send.map((item) => item.sourceIndex), [0, 1, 2]);
  assert.deepEqual(plan.overwrite, ['old.txt']);
  assert.equal(plan.skipped.length, 2);
  assert.match(plan.skipped[0].reason, /非法字符|\.\./);
  assert.match(plan.skipped[1].reason, /重名/);
});

test('文件夹上传保留层级结构并拒绝 .. 路径逃逸', () => {
  assert.equal(remoteSubPath('/var/www', 'dist/assets/app.js'), '/var/www/dist/assets/app.js');
  assert.equal(remoteSubPath('/', 'src\\index.ts'), '/src/index.ts');
  assert.equal(remoteSubPath('/var/www', 'dist/../../etc/passwd'), null);
  const plan = planUploads('/opt', ['dist'], [
    { name: 'app.js', relativePath: 'dist/js/app.js', size: 1024 },
    { name: 'evil.txt', relativePath: 'dist/../evil.txt', size: 12 },
  ]);
  assert.equal(plan.send.length, 1);
  assert.equal(plan.send[0].path, '/opt/dist/js/app.js');
  assert.equal(plan.send[0].ensureParent, true);
  assert.deepEqual(plan.overwrite, ['dist']);
  assert.equal(plan.skipped.length, 1);
});

test('分片计划、速率/ETA 格式化与精准刷新过滤正确生效', () => {
  const chunks = computeChunkPlan(35 * 1024 * 1024, 16 * 1024 * 1024, [16 * 1024 * 1024]);
  assert.deepEqual(chunks, [
    { offset: 0, size: 16 * 1024 * 1024 },
    { offset: 32 * 1024 * 1024, size: 3 * 1024 * 1024 },
  ]);
  assert.equal(formatSpeed(250 * 1024 * 1024), '250 MB/s');
  assert.equal(formatSpeed(1.5 * 1024 * 1024 * 1024), '1.5 GB/s');
  assert.equal(formatEta(500 * 1024 * 1024, 100 * 1024 * 1024), '剩余 5s');
  assert.equal(formatEta(125 * 1024 * 1024, 1024 * 1024), '剩余 2m5s');

  assert.equal(
    shouldRefreshOnUploadDone({ sessionId: 's1', direction: 'upload', status: 'done', remotePath: '/data/a.bin' }, 's1', '/data'),
    true,
  );
  assert.equal(
    shouldRefreshOnUploadDone({ sessionId: 's2', direction: 'upload', status: 'done', remotePath: '/data/a.bin' }, 's1', '/data'),
    false,
  );
  assert.equal(
    shouldRefreshOnUploadDone({ sessionId: 's1', direction: 'upload', status: 'done', remotePath: '/other/a.bin' }, 's1', '/data'),
    false,
  );

  const sample = [
    { direction: 'download' as const, status: 'running', speedBps: 50_000_000 },
    { direction: 'upload' as const, status: 'running', speedBps: 30_000_000 },
    { direction: 'download' as const, status: 'done' },
  ];
  assert.equal(filterTransferTasks(sample, 'all').length, 3);
  assert.equal(filterTransferTasks(sample, 'download').length, 2);
  assert.equal(filterTransferTasks(sample, 'upload').length, 1);
  assert.deepEqual(summarizeTransfers(sample), {
    total: 3,
    running: 2,
    downloads: 2,
    uploads: 1,
    totalSpeedBps: 80_000_000,
  });
  const short = shortenPathMiddle('C:\\Users\\Administrator\\Documents\\Projects\\TianShellDownloads', 36);
  assert.ok(short.length <= 36 && short.includes('...') && short.endsWith('Downloads'));
});

test('权限只接受三位或四位八进制', () => {
  assert.equal(parseOctalMode('755'), 0o755);
  assert.equal(parseOctalMode('0644'), 0o644);
  assert.equal(parseOctalMode('7555'), 0o7555);
  assert.equal(parseOctalMode('000'), 0);
  assert.equal(parseOctalMode('999'), null);
  assert.equal(parseOctalMode('75'), null);
  assert.equal(parseOctalMode(''), null);
  assert.equal(parseOctalMode('75555'), null);
});

test('传输列表筛选、聚合统计与路径中间省略行为准确', () => {
  const sample = [
    { id: '1', direction: 'download' as const, status: 'running' as const, speedBps: 50 * 1024 * 1024 },
    { id: '2', direction: 'upload' as const, status: 'running' as const, speedBps: 30 * 1024 * 1024 },
    { id: '3', direction: 'download' as const, status: 'done' as const, speedBps: 999 },
    { id: '4', direction: 'upload' as const, status: 'error' as const, speedBps: 0 },
  ];
  assert.equal(filterTransferTasks(sample, 'all').length, 4);
  assert.deepEqual(filterTransferTasks(sample, 'download').map((t) => t.id), ['1', '3']);
  assert.deepEqual(filterTransferTasks(sample, 'upload').map((t) => t.id), ['2', '4']);

  const sum = summarizeTransfers(sample);
  assert.deepEqual(sum, {
    total: 4,
    running: 2,
    downloads: 2,
    uploads: 2,
    totalSpeedBps: 80 * 1024 * 1024,
  });

  assert.equal(shortenPathMiddle('D:\\Downloads', 40), 'D:\\Downloads');
  const longPath = 'C:\\Users\\Administrator\\Documents\\Workspaces\\TianShell\\Downloads';
  const shortened = shortenPathMiddle(longPath, 36);
  assert.ok(shortened.includes('...'));
  assert.ok(shortened.startsWith('C:\\Users\\'));
  assert.ok(shortened.endsWith('Downloads'));
  assert.ok(shortened.length <= 36);
});
