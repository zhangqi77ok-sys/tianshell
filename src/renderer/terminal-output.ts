import type { Terminal } from '@xterm/xterm';

// Bash 提交后关闭括号粘贴，下一次读命令前再开启。OSC 133 A 则直接标记提示符起点。
const BASH_SUBMIT = '\r\n\x1b[?2004l\r';
const PASTE_ON = '\x1b[?2004h';
const BOUNDARIES = /\r\n\x1b\[\?2004l\r|\x1b\[\?2004h|\x1b\]133;A(?:\x07|\x1b\\)/g;
const OVERLAP = BASH_SUBMIT.length - 1;

/** 每个 SSH 标签单独跟踪提示符，原始字节仍由 xterm 解码。 */
export function createTerminalOutput(term: Terminal, kind: 'ssh' | 'local') {
  if (kind === 'local') return (data: Uint8Array) => term.write(data);
  const decoder = new TextDecoder('latin1');
  let suffix = '';
  let submitted = false;
  let pending = Promise.resolve();

  /** 单字节映射只用于定位控制序列，跨包重叠部分不重复写入。 */
  async function writeChunk(data: Uint8Array): Promise<void> {
    const text = suffix + decoder.decode(data);
    const overlap = suffix.length;
    suffix = text.slice(-OVERLAP);
    let start = 0;
    for (const match of text.matchAll(BOUNDARIES)) {
      const end = match.index + match[0].length - overlap;
      if (end <= 0) continue;
      if (match[0] === PASTE_ON && !submitted) continue;
      // 必须等前面的回显解析完，才能读到真实光标位置。换行仅写入本地网格。
      await new Promise<void>(resolve => term.write(data.subarray(start, end), resolve));
      start = end;
      // 全屏程序自行切换粘贴模式，不能改变外层 Shell 的提交状态。
      const buffer = term.buffer.active;
      if (buffer.type !== 'normal') continue;
      submitted = match[0] === BASH_SUBMIT;
      if (!submitted && buffer.cursorX > 0) term.write('\r\n');
    }
    if (start < data.length) term.write(data.subarray(start));
  }

  // 提示符和后续按键回显可能来自不同包，后一个包必须等前一个包处理完。
  return (data: Uint8Array) => {
    pending = pending.then(() => writeChunk(data));
    return pending;
  };
}
