import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeUpdatePercent,
  formatReleaseDate,
  formatVersionTag,
  parseInlineSegments,
  parseReleaseNotesBlocks,
  shouldAutoShowUpdateDialog,
} from './update-logic.ts';

test('自动弹窗判定尊重已忽略版本与本会话关闭状态', () => {
  assert.equal(
    shouldAutoShowUpdateDialog({ hasUpdate: true, ignored: false, latestVersion: '0.0.3', phase: 'available' }, null),
    true,
  );
  assert.equal(
    shouldAutoShowUpdateDialog({ hasUpdate: true, ignored: true, latestVersion: '0.0.3', phase: 'available' }, null),
    false,
  );
  assert.equal(
    shouldAutoShowUpdateDialog({ hasUpdate: true, ignored: false, latestVersion: '0.0.3', phase: 'available' }, '0.0.3'),
    false,
  );
  assert.equal(
    shouldAutoShowUpdateDialog({ hasUpdate: false, ignored: false, latestVersion: '0.0.2', phase: 'up_to_date' }, null),
    false,
  );
});

test('版本号、日期与下载百分比格式化正确处理边界值', () => {
  assert.equal(formatVersionTag('0.0.2'), 'v0.0.2');
  assert.equal(formatVersionTag('V0.0.3'), 'v0.0.3');
  assert.equal(formatVersionTag(''), '—');
  assert.equal(formatReleaseDate('2026-12-08T10:20:30Z'), '2026-12-08');
  assert.equal(formatReleaseDate(null), '');
  assert.equal(computeUpdatePercent(50, 100), 50);
  assert.equal(computeUpdatePercent(200, 100), 100);
  assert.equal(computeUpdatePercent(10, 0), null);
});

test('Release Notes 解析支持标题/列表/粗体/行内代码且原样保留 HTML 字符防 XSS', () => {
  const md = [
    '## TianShell v0.0.3 升级说明',
    '',
    '### 新增功能',
    '- **自动更新**：支持 `TianShell-Setup.exe` 一键下载安装',
    '- <script>alert(1)</script> 保留纯文本',
    '常规段落说明',
  ].join('\n');

  const blocks = parseReleaseNotesBlocks(md);
  assert.equal(blocks.length, 5);
  assert.deepEqual(blocks[0], { kind: 'heading', level: 2, text: 'TianShell v0.0.3 升级说明' });
  assert.deepEqual(blocks[1], { kind: 'heading', level: 3, text: '新增功能' });
  assert.equal(blocks[2].kind, 'list-item');
  if (blocks[2].kind === 'list-item') {
    assert.deepEqual(blocks[2].segments, [
      { kind: 'bold', text: '自动更新' },
      { kind: 'text', text: '：支持 ' },
      { kind: 'code', text: 'TianShell-Setup.exe' },
      { kind: 'text', text: ' 一键下载安装' },
    ]);
  }
  assert.deepEqual(parseInlineSegments('<img onerror=alert(1)>'), [
    { kind: 'text', text: '<img onerror=alert(1)>' },
  ]);
  assert.equal(blocks[4].kind, 'paragraph');
});
