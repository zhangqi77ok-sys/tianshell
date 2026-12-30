import assert from 'node:assert/strict';
import { test } from 'node:test';
import xterm from '@xterm/xterm';
import { createArrowRepeat, createTerminalOutput } from './terminal-output.ts';
import {
  acceptLiveMetrics,
  broadcastRecipients,
  claimSingleFlight,
  editorWriteGuard,
  clearScreenInput,
  quickCommandInput,
  historyAfterFailedRefresh,
  historyEmptyText,
  inputDelivery,
  isCurrentGeneration,
  LINK_DOWN_NOTICE_GAP_MS,
  shouldNotifyLinkDown,
  keystrokeRecipients,
  nextFindIndex,
  pasteNeedsConfirm,
  applyFontChoice,
  buildGroupTree,
  canMoveGroupToParent,
  canMoveHostToGroup,
  collectSnippetCategories,
  computeGroupReorder,
  computeGroupSearchAutoExpand,
  computeHostSelection,
  filterFontOptions,
  filterQuickOps,
  getGroupSubtreeIds,
  hostsNeedingGroupMove,
  mergeSnippetCategories,
  rectsIntersect,
  resolveBoxSelection,
  resolveEffectiveGroupId,
  resolveTermFont,
  sanitizeCollapsedKeys,
  DEFAULT_TERM_FONT,
  settlePaste,
  planSessionOpen,
  resizeIfChanged,
  seedBroadcastChecks,
  sessionOpenSteps,
  shouldMeasureTerminal,
  tabLabels,
  type BroadcastTab,
  type OpenTabRef,
} from './session-logic.ts';

/** 在实际 xterm 网格中回放原始回显，等写入队列清空再读取画面。 */
async function replayOutput(chunks: string[], kind: 'ssh' | 'local' = 'ssh') {
  const term = new xterm.Terminal({ cols: 80, rows: 24 });
  const output = createTerminalOutput(term, kind);
  const sent: string[] = [];
  term.onData(data => sent.push(data));
  try {
    await Promise.all(chunks.map(chunk => output(Buffer.from(chunk))));
    await new Promise<void>(resolve => term.write('', resolve));
    assert.deepEqual(sent, []);
    const screen = term.buffer.active;
    return Array.from({ length: screen.cursorY + 1 }, (_, row) => screen.getLine(row)!.translateToString(true));
  } finally {
    term.dispose();
  }
}

// Bash 5.2 伪终端录制。printf 不换行，↑ 后移到参数开头插入 X。
const bashStart = '\x1b[?2004hbash-5.2$ ';
const bashSubmit = '\r\n\x1b[?2004l\r';

test('输出解析器 reset 丢弃跨包状态，重放不会继承旧后缀', async () => {
  const term = new xterm.Terminal({ cols: 80, rows: 24 });
  const output = createTerminalOutput(term, 'ssh');
  try {
    await output(Buffer.from('abc\x1b[?2004'));
    await output.reset();
    await output(Buffer.from(bashStart + 'ready'));
    await new Promise<void>(resolve => term.write('', resolve));
    assert.equal(term.buffer.active.getLine(0)?.translateToString(true), 'bash-5.2$ ready');
  } finally {
    term.dispose();
  }
});
test('SSH 无尾换行时，历史命令行首编辑保留前一条输出且不残留旧命令', async () => {
  const command = 'printf 1234567890abcdef';
  const output = bashStart + command + bashSubmit + '1234567890abcdef' + bashStart;
  const edit = command + '\r' + '\x1b[C'.repeat(17) + 'X1234567890abcdef' + '\b'.repeat(16);
  assert.deepEqual(await replayOutput([output, edit]), [
    'bash-5.2$ printf 1234567890abcdef',
    '1234567890abcdef',
    'bash-5.2$ printf X1234567890abcdef',
  ]);
});

test('SSH 控制序列逐字节到达时，多次提交仍按顺序绘制且不多空一行', async () => {
  const data = bashStart + 'printf abc' + bashSubmit + 'abc' + bashStart + 'echo ok' + bashSubmit + 'ok\r\n' + bashStart;
  assert.deepEqual(await replayOutput([...data]), ['bash-5.2$ printf abc', 'abc', 'bash-5.2$ echo ok', 'ok', 'bash-5.2$ ']);
});

test('SSH 明确标记提示符起点时保留中文和颜色，兼容两种 OSC 结束符', async () => {
  for (const end of ['\x07', '\x1b\\']) {
    const chunks = ['输出\x1b]133;', 'A', end, '\x1b[32muser@host\x1b[0m:~$ '];
    assert.deepEqual(await replayOutput(chunks), ['输出', 'user@host:~$ ']);
  }
});

test('本机、普通输出、单独开启粘贴模式和全屏程序都保持原始位置', async () => {
  assert.deepEqual(await replayOutput([bashSubmit + 'abc' + bashStart], 'local'), ['', 'abcbash-5.2$ ']);
  assert.deepEqual(await replayOutput(['abc', bashStart]), ['abcbash-5.2$ ']);
  assert.deepEqual(await replayOutput(['abcuser@host:~$ ']), ['abcuser@host:~$ ']);
  assert.deepEqual(await replayOutput(['\x1b[?1049h' + bashSubmit + 'abc' + bashStart]), ['', 'abcbash-5.2$ ']);
});

test('全屏程序不能消耗或伪造外层 Bash 的提交标记', async () => {
  const enter = '\x1b[?1049h';
  const leave = '\x1b[?2004l\x1b[?1049l';
  const screen = enter + '\x1b[?2004h' + leave;
  assert.deepEqual(await replayOutput([bashSubmit, screen, 'abc' + bashStart]), ['', 'abc', 'bash-5.2$ ']);
  assert.deepEqual(await replayOutput([enter + bashSubmit, leave, 'abc' + bashStart]), ['abcbash-5.2$ ']);
});

test('无尾换行时，只有标题与后续彩色提示符匹配才另起一行', async () => {
  const title = '\x1b]0;user@host: ~\x07';
  const prompt = '\x1b[01;32muser@host\x1b[00m:~$ ';
  const data = 'json' + title + prompt;
  assert.deepEqual(await replayOutput([data]), ['json', 'user@host:~$ ']);
  assert.deepEqual(await replayOutput([...data]), ['json', 'user@host:~$ ']);
  assert.deepEqual(await replayOutput(['json\r\n' + title + prompt]), ['json', 'user@host:~$ ']);
  assert.deepEqual(await replayOutput(['json' + title, 'more']), ['jsonmore']);
  assert.deepEqual(await replayOutput(['json' + title, prompt.replace('host', 'node')]), ['jsonuser@node:~$ ']);
  assert.deepEqual(await replayOutput(['json' + title + '\x1b[01;32muser@host']), ['jsonuser@host']);
});

test('窗口标题以 ST 结束时整包和分包结果一致', async () => {
  const data = 'abc\x1b]0;user@host: ~\x1b\\\x1b[01;32muser@host\x1b[00m:~$ ';
  for (const chunks of [[data], [...data]]) assert.deepEqual(await replayOutput(chunks), ['abc', 'user@host:~$ ']);
});

test('SSH 长按左右键等待光标实际绘制，单击、组合键、本机和全屏程序不受限', async () => {
  const term = new xterm.Terminal();
  const ssh = createArrowRepeat(term, 'ssh');
  const local = createArrowRepeat(term, 'local');
  const press = { type: 'keydown', key: 'ArrowRight', repeat: false, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
  const repeat = { ...press, repeat: true };
  const write = (data: string) => new Promise<void>(resolve => term.write(data, resolve));
  try {
    assert.ok(ssh.allow(press));
    ssh.rendered();
    assert.equal(ssh.allow(repeat), false);
    await write('\x1b[C');
    assert.equal(ssh.allow(repeat), false);
    ssh.rendered();
    assert.ok(ssh.allow(repeat));
    assert.equal(ssh.allow(repeat), false);
    assert.ok(ssh.allow(press));
    assert.ok(ssh.allow({ ...repeat, ctrlKey: true }));
    assert.ok(local.allow(press) && local.allow(repeat));
    const left = { ...press, key: 'ArrowLeft' };
    assert.ok(ssh.allow(left));
    assert.equal(ssh.allow({ ...left, repeat: true }), false);
    await write('\x1b[?1049h');
    assert.ok(ssh.allow(left) && ssh.allow({ ...left, repeat: true }));
  } finally {
    term.dispose();
  }
});

const tabs: BroadcastTab[] = [
  { id: 'ssh-a', kind: 'ssh', closed: false },
  { id: 'ssh-b', kind: 'ssh', closed: false },
  { id: 'local', kind: 'local', closed: false },
  { id: 'dead', kind: 'ssh', closed: true },
];

test('广播默认勾选仍连接的 SSH，不勾本机和已断开的标签', () => {
  assert.deepEqual(seedBroadcastChecks(tabs), ['ssh-a', 'ssh-b']);
});

test('广播关闭时只进入当前仍打开的终端', () => {
  assert.deepEqual(broadcastRecipients('ssh-a', tabs, ['ssh-a', 'ssh-b', 'local'], false), ['ssh-a']);
  assert.deepEqual(broadcastRecipients('dead', tabs, ['ssh-b'], false), []);
  assert.deepEqual(broadcastRecipients(null, tabs, ['ssh-b'], false), []);
});

test('广播打开后只追加勾选且仍打开的会话', () => {
  assert.deepEqual(broadcastRecipients('local', tabs, ['ssh-a', 'dead', 'local'], true), ['local', 'ssh-a']);
  assert.deepEqual(broadcastRecipients('ssh-a', tabs, ['dead'], true), ['ssh-a']);
  assert.deepEqual(broadcastRecipients('ssh-a', tabs, ['ssh-b', 'local'], true), ['ssh-a', 'ssh-b', 'local']);
});

const hostTabs: OpenTabRef[] = [
  { id: 'live', hostId: 'h1', closed: false },
  { id: 'dead', hostId: 'h1', closed: true },
  { id: 'other', hostId: 'h2', closed: false },
];

test('已连接的主机再点一次是切回去，不替换标签', () => {
  assert.deepEqual(planSessionOpen('h1', hostTabs, false, 'reuse'), {
    focusId: 'live',
    disposeId: null,
    wait: false,
  });
});

test('再开一个会保留现有标签，包括已断开的', () => {
  assert.deepEqual(planSessionOpen('h1', hostTabs, false, 'another'), {
    focusId: null,
    disposeId: null,
    wait: false,
  });
});

test('没有活会话时，复用会先关掉已断开的标签', () => {
  assert.deepEqual(planSessionOpen('h1', [hostTabs[1]], false, 'reuse'), {
    focusId: null,
    disposeId: 'dead',
    wait: false,
  });
});

test('同一主机正在连接时不再开第二条', () => {
  assert.equal(planSessionOpen('h1', hostTabs, true, 'another').wait, true);
});

test('同一主机的多个标签按打开顺序区分', () => {
  const labels = tabLabels([
    { id: 'a', alias: '实验室', hostId: 'h1' },
    { id: 'b', alias: '本机', hostId: null },
    { id: 'c', alias: '实验室', hostId: 'h1' },
  ]);
  assert.equal(labels.get('a'), '实验室 · 1');
  assert.equal(labels.get('c'), '实验室 · 2');
  assert.equal(labels.get('b'), '本机');
});

test('查找下一条和上一条会回绕', () => {
  assert.equal(nextFindIndex(-1, 3, true), 0);
  assert.equal(nextFindIndex(-1, 3, false), 2);
  assert.equal(nextFindIndex(2, 3, true), 0);
  assert.equal(nextFindIndex(0, 3, false), 2);
  assert.equal(nextFindIndex(0, 0, true), -1);
});

test('按键进入发出它的终端，断开的终端不能漏到其他会话', () => {
  assert.deepEqual(keystrokeRecipients('ssh-b', tabs, [], false), ['ssh-b']);
  assert.deepEqual(keystrokeRecipients('ssh-a', tabs, ['ssh-b', 'local'], true), ['ssh-a', 'ssh-b', 'local']);
  assert.deepEqual(keystrokeRecipients('dead', tabs, ['ssh-a', 'ssh-b', 'local'], true), []);
  assert.deepEqual(keystrokeRecipients('missing', tabs, ['ssh-a'], true), []);
});

test('重连旧标签时先占住名额，再关闭旧标签', () => {
  const plan = planSessionOpen('h1', [{ id: 'dead', hostId: 'h1', closed: true }], false, 'reuse');
  const steps = sessionOpenSteps(plan);
  assert.deepEqual(steps, ['reserve', 'dispose', 'connect']);
  assert.ok(steps.indexOf('reserve') < steps.indexOf('dispose'));
  assert.deepEqual(sessionOpenSteps({ focusId: 'live', disposeId: null, wait: false }), ['focus']);
  assert.deepEqual(sessionOpenSteps({ focusId: null, disposeId: null, wait: true }), []);
});

test('重复点击和隐藏终端不会再发一次动作或尺寸', () => {
  assert.equal(claimSingleFlight(false), true);
  assert.equal(claimSingleFlight(true), false);
  assert.equal(shouldMeasureTerminal(true, false), true);
  assert.equal(shouldMeasureTerminal(false, false), false);
  assert.equal(shouldMeasureTerminal(true, true), false);
  assert.deepEqual(resizeIfChanged(null, 80, 24), { cols: 80, rows: 24 });
  assert.equal(resizeIfChanged({ cols: 80, rows: 24 }, 80, 24), null);
  assert.equal(resizeIfChanged(null, 12, 24), null);
  assert.equal(resizeIfChanged(null, 80, 4), null);
});

test('多行粘贴只执行第一次选择，取消后不能再提交', () => {
  assert.equal(settlePaste(false, 'send'), 'send');
  assert.equal(settlePaste(false, 'dismiss'), 'dismiss');
  assert.equal(settlePaste(true, 'send'), 'ignore');
  assert.equal(settlePaste(true, 'dismiss'), 'ignore');
  assert.equal(pasteNeedsConfirm('echo a\necho b\n'), true);
  assert.equal(pasteNeedsConfirm('echo a\r\necho b'), true);
  assert.equal(pasteNeedsConfirm('echo a\n'), false);
  assert.equal(pasteNeedsConfirm('echo a'), false);
});

test('快捷命令先到行尾再清掉整行，避免光标中间的后半段被拼上', () => {
  assert.equal(quickCommandInput('uptime && free -h'), '\u0005\u0015uptime && free -h\n');
  assert.equal(quickCommandInput('df -hT\n', 'posix'), '\u0005\u0015df -hT\n');
  assert.equal(quickCommandInput(''), '');
  assert.equal(quickCommandInput('   \n', 'posix'), '');
  const powershell = quickCommandInput('Get-Date', 'powershell');
  assert.equal(powershell, '\u001b[1;5H\u001b[1;5FGet-Date\r');
  assert.equal(powershell.includes('\u0003'), false);
  assert.equal(powershell.includes('\u0001'), false);
  assert.equal(powershell.includes('\u0015'), false);
});

test('清空屏幕送给 shell，而不是本地擦除', () => {
  const input = clearScreenInput();
  assert.equal(input, '\u000c');
  assert.equal(input.includes('\n'), false);
  assert.equal(input.includes('\u001b'), false);
});

test('历史搜索没有结果时，不说成还没有命令', () => {
  assert.match(historyEmptyText(''), /还没有命令历史/);
  assert.match(historyEmptyText('   '), /还没有命令历史/);
  assert.equal(historyEmptyText('zzzz'), '没有匹配「zzzz」的命令');
  assert.equal(historyAfterFailedRefresh(true), 'keep');
  assert.equal(historyAfterFailedRefresh(false), 'show-error');
});

test('工作台连接中断时输入不发出，并在间隔内只提示一次', () => {
  assert.equal(inputDelivery(true, true), 'send');
  assert.equal(inputDelivery(false, true), 'no-terminal');
  assert.equal(inputDelivery(false, false), 'no-terminal');
  assert.equal(inputDelivery(true, false), 'link-down');
  assert.equal(shouldNotifyLinkDown(0, 1), true);
  assert.equal(shouldNotifyLinkDown(1000, 1000 + LINK_DOWN_NOTICE_GAP_MS - 1), false);
  assert.equal(shouldNotifyLinkDown(1000, 1000 + LINK_DOWN_NOTICE_GAP_MS), true);
});

test('编辑器只写回打开它的会话，监控只采用仍有效的最新结果', () => {
  assert.equal(editorWriteGuard('s1', 's1', false), 'write');
  assert.equal(editorWriteGuard('s1', 's1', true), 'busy');
  assert.equal(editorWriteGuard('s1', null, false), 'disconnected');
  assert.equal(editorWriteGuard('s1', 's2', false), 'disconnected');
  assert.equal(editorWriteGuard(null, 's1', false), 'idle');
  assert.equal(acceptLiveMetrics('s1', 's1', false), true);
  assert.equal(acceptLiveMetrics('s1', 's2', false), false);
  assert.equal(acceptLiveMetrics('s1', 's1', true), false);
  assert.equal(isCurrentGeneration(2, 2), true);
  assert.equal(isCurrentGeneration(1, 2), false);
  assert.equal(isCurrentGeneration(0, 0), false);
});

test('终端字体栈规范化并自动补齐等宽回退', () => {
  assert.equal(resolveTermFont(''), DEFAULT_TERM_FONT);
  assert.equal(resolveTermFont('   '), DEFAULT_TERM_FONT);
  assert.equal(resolveTermFont('Bad;Font'), DEFAULT_TERM_FONT);
  assert.equal(resolveTermFont('Consolas'), 'Consolas, "Cascadia Mono", monospace');
  assert.equal(resolveTermFont('JetBrains Mono'), '"JetBrains Mono", Consolas, "Cascadia Mono", monospace');
  assert.equal(resolveTermFont('"Maple Mono", Sarasa Term SC, monospace'), '"Maple Mono", "Sarasa Term SC", monospace');
  assert.deepEqual(filterFontOptions(['Consolas', 'JetBrains Mono', 'Arial'], 'Consolas', false), ['Consolas', 'JetBrains Mono', 'Arial']);
  assert.deepEqual(filterFontOptions(['Consolas', 'JetBrains Mono', 'Arial'], 'mono', true), ['JetBrains Mono']);
  assert.deepEqual(filterFontOptions(['Consolas', 'JetBrains Mono', 'Arial'], 'Consolas, jet', true), ['JetBrains Mono']);
  assert.equal(applyFontChoice('Consolas', 'JetBrains Mono'), 'JetBrains Mono');
  assert.equal(applyFontChoice('JetBrains Mono, sar', 'Sarasa Term SC'), 'JetBrains Mono, Sarasa Term SC');
});

test('快捷指令分类聚合、弹窗候选与关键词筛选', () => {
  const ops = [
    { name: '系统负载', category: '系统', command: 'uptime' },
    { name: '监听端口', category: '网络', command: 'ss -tulpn' },
    { name: 'Git 状态', category: 'Git', command: 'git status' },
    { name: 'Git 提交', category: 'git', command: 'git log' },
    { name: '无分类', category: '  ', command: 'ls' },
  ];
  assert.deepEqual(collectSnippetCategories(ops), ['系统', '网络', 'Git']);
  assert.deepEqual(mergeSnippetCategories(['系统', '网络']), ['常用', '系统', '网络']);
  assert.deepEqual(mergeSnippetCategories(['系统', '常用', '网络']), ['系统', '常用', '网络']);
  assert.deepEqual(filterQuickOps(ops, '', ''), ops);
  assert.deepEqual(filterQuickOps(ops, 'Git', '').map((x) => x.name), ['Git 状态', 'Git 提交']);
  assert.deepEqual(filterQuickOps(ops, '', 'ss -tulpn').map((x) => x.name), ['监听端口']);
  assert.deepEqual(filterQuickOps(ops, '网络', 'uptime'), []);
});

test('All 是可搜索的普通分类，空分类才表示全部', () => {
  const ops = [
    { name: 'A', category: 'All', command: 'pwd' },
    { name: 'B', category: '系统', command: 'pwd' },
  ];
  assert.deepEqual(filterQuickOps(ops, ' all ', 'pwd'), [ops[0]]);
  assert.deepEqual(filterQuickOps(ops, '', 'pwd'), ops);
});

test('终端解码保留所有字节，包括多字节 UTF-8 的分包边界', async () => {
  const { decodeTerminalBytes } = await import('./terminal-output.ts');
  const bytes = Uint8Array.from({ length: 8192 }, (_, i) => i % 256);
  assert.deepEqual(decodeTerminalBytes(Buffer.from(bytes).toString('base64')), bytes);
});

test('主机分组拖拽移动校验：同组与失效目标禁止，悬空分组按未分组处理', () => {
  const groups = [{ id: 'g1' }, { id: 'g2' }];
  assert.equal(resolveEffectiveGroupId('g1', groups), 'g1');
  assert.equal(resolveEffectiveGroupId('deleted', groups), null);
  assert.equal(resolveEffectiveGroupId(null, groups), null);
  assert.equal(canMoveHostToGroup(null, 'g1', groups), true);
  assert.equal(canMoveHostToGroup('g1', 'g1', groups), false);
  assert.equal(canMoveHostToGroup('g1', 'g2', groups), true);
  assert.equal(canMoveHostToGroup('g1', null, groups), true);
  assert.equal(canMoveHostToGroup('deleted', null, groups), false);
  assert.equal(canMoveHostToGroup('deleted', 'g1', groups), true);
  assert.equal(canMoveHostToGroup('g1', 'missing', groups), false);
  assert.equal(canMoveHostToGroup(null, null, []), false);
});

test('主机列表多选：Ctrl 加减选、Shift 范围选、Ctrl+Shift 追加范围、框选相交与批量待移过滤', () => {
  const visible = ['h1', 'h2', 'h3', 'h4'];
  const s1 = computeHostSelection({ visibleIds: visible, currentSelected: [], anchorId: null, clickedId: 'h2', ctrlKey: false, shiftKey: false });
  assert.deepEqual(s1, { selected: ['h2'], anchorId: 'h2' });
  const s2 = computeHostSelection({ visibleIds: visible, currentSelected: s1.selected, anchorId: s1.anchorId, clickedId: 'h4', ctrlKey: true, shiftKey: false });
  assert.deepEqual(s2, { selected: ['h2', 'h4'], anchorId: 'h4' });
  const s3 = computeHostSelection({ visibleIds: visible, currentSelected: s2.selected, anchorId: s2.anchorId, clickedId: 'h2', ctrlKey: true, shiftKey: false });
  assert.deepEqual(s3, { selected: ['h4'], anchorId: 'h2' });

  const s4 = computeHostSelection({ visibleIds: visible, currentSelected: ['h2'], anchorId: 'h2', clickedId: 'h4', ctrlKey: false, shiftKey: true });
  assert.deepEqual(s4, { selected: ['h2', 'h3', 'h4'], anchorId: 'h2' });
  const s5 = computeHostSelection({ visibleIds: visible, currentSelected: ['h1'], anchorId: 'h4', clickedId: 'h3', ctrlKey: true, shiftKey: true });
  assert.deepEqual(s5, { selected: ['h1', 'h3', 'h4'], anchorId: 'h4' });

  assert.equal(rectsIntersect({ left: 0, top: 0, right: 20, bottom: 20 }, { left: 10, top: 10, right: 30, bottom: 30 }), true);
  assert.equal(rectsIntersect({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 11, top: 0, right: 20, bottom: 10 }), false);
  assert.deepEqual(resolveBoxSelection(['h1'], ['h2', 'h3'], false), ['h2', 'h3']);
  assert.deepEqual(resolveBoxSelection(['h1'], ['h2', 'h3'], true), ['h1', 'h2', 'h3']);

  const groups = [{ id: 'g1' }, { id: 'g2' }];
  const hosts = [
    { id: 'h1', groupId: 'g1' },
    { id: 'h2', groupId: 'g2' },
    { id: 'h3', groupId: null },
  ];
  assert.deepEqual(hostsNeedingGroupMove(['h1', 'h2', 'h2', 'h3'], hosts, 'g1', groups), ['h2', 'h3']);
  assert.deepEqual(hostsNeedingGroupMove(['h1'], hosts, 'g1', groups), []);
  assert.deepEqual(hostsNeedingGroupMove(['h1', 'h3'], hosts, null, groups), ['h1']);
});

test('分组树嵌套、3 层限制、防环、排序、搜索自动展开与折叠持久化校验', () => {
  const groups = [
    { id: 'g1', name: '生产', parentId: null, order: 0 },
    { id: 'g2', name: '华东', parentId: 'g1', order: 0 },
    { id: 'g3', name: '上海', parentId: 'g2', order: 0 },
    { id: 'g4', name: '测试', parentId: null, order: 1 },
  ];
  const tree = buildGroupTree(groups);
  assert.deepEqual(tree.flat.map((x) => [x.group.id, x.depth]), [['g1', 0], ['g2', 1], ['g3', 2], ['g4', 0]]);
  assert.deepEqual(getGroupSubtreeIds('g1', groups), ['g1', 'g2', 'g3']);
  assert.equal(canMoveGroupToParent('g4', 'g2', groups), true);
  assert.equal(canMoveGroupToParent('g4', 'g3', groups), false);
  assert.equal(canMoveGroupToParent('g1', 'g4', groups), false);
  assert.equal(canMoveGroupToParent('g1', 'g2', groups), false);

  assert.deepEqual(computeGroupReorder(groups, 'g4', 'g1', 'before'), { ids: ['g4', 'g1'], parentId: null });
  assert.deepEqual(computeGroupReorder(groups, 'g1', 'g4', 'before'), null);
  assert.deepEqual(computeGroupReorder(groups, 'g3', 'g4', 'into'), { ids: ['g3'], parentId: 'g4' });
  assert.deepEqual(computeGroupReorder(groups, 'g3', null, 'after'), { ids: ['g1', 'g4', 'g3'], parentId: null });

  assert.deepEqual(Array.from(computeGroupSearchAutoExpand(groups, ['g3'])).sort(), ['g1', 'g2', 'g3']);
  assert.deepEqual(sanitizeCollapsedKeys(['g1', 'gone', '__none__', 'g1', 123], new Set(['g1', 'g2'])), ['g1', '__none__']);
});
