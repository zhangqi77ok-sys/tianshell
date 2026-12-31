import type { Terminal } from '@xterm/xterm';

/** 只限制 SSH 编辑行的自动重复，放开的按键不排队、不补发。 */
export function createArrowRepeat(term: Terminal, kind?: 'ssh' | 'local') {
  let pending: { key: string; column: number; row: number } | undefined;

  /** 真实的单次按键始终交给 xterm，避免边界处无回显时锁住输入。 */
  function allow(event: Pick<KeyboardEvent, 'key' | 'type' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
    const { key, type, repeat } = event;
    if (kind !== 'ssh' || (key !== 'ArrowLeft' && key !== 'ArrowRight')) return true;
    if (type === 'keyup' && pending?.key === key) pending = undefined;
    if (type !== 'keydown' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return true;
    const buffer = term.buffer.active;
    if (buffer.type !== 'normal' || term.modes.applicationCursorKeysMode || term.modes.mouseTrackingMode !== 'none') return true;
    if (repeat && pending?.key === key) return false;
    pending = { key, column: buffer.cursorX, row: buffer.cursorY };
    return true;
  }

  /** 只在光标往对应方向移动并完成绘制后允许下一次连发。 */
  function rendered(): void {
    if (!pending) return;
    const { cursorX, cursorY } = term.buffer.active;
    const delta = cursorY - pending.row || cursorX - pending.column;
    if (pending.key === 'ArrowLeft' ? delta < 0 : delta > 0) pending = undefined;
  }

  return { allow, rendered };
}

// Bash 提交后关闭括号粘贴，下一次读命令前再开启。OSC 133 A 则直接标记提示符起点。
const BASH_SUBMIT = '\r\n\x1b[?2004l\r';
const PASTE_ON = '\x1b[?2004h';
const BELL = '\x07';
const STRING_END = '\x1b\\';
const BOUNDARIES = /\r\n\x1b\[\?2004l\r|\x1b\[\?2004h|\x1b\]133;A(?:\x07|\x1b\\)|\x07|\x1b\\/g;
const OVERLAP = BASH_SUBMIT.length - 1;

/** 未启用括号粘贴的 Bash 可用标题和紧跟的同名彩色提示符双重确认。 */
function matchColoredPrompt(term: Terminal) {
  let expected = '';
  let matched = 0;
  term.onTitleChange(title => {
    const userHost = /^([\w.-]+@[\w.-]+): /.exec(title)?.[1];
    expected = userHost ? '\x1b[01;32m' + userHost + '\x1b[00m:' : '';
    matched = 0;
  });

  /** 跨包只暂存已匹配的 ASCII 前缀，遇到不匹配的字节原样交还。 */
  function check(bytes: Uint8Array): Uint8Array {
    if (!expected) return bytes;
    const previous = matched;
    let i = 0;
    while (i < bytes.length && bytes[i] === expected.charCodeAt(matched)) {
      i++;
      matched++;
    }
    if (matched < expected.length && i === bytes.length) return bytes.subarray(i);
    const buffer = term.buffer.active;
    if (matched === expected.length && buffer.type === 'normal' && buffer.cursorX > 0) term.write('\r\n');
    if (previous) term.write(expected.slice(0, previous));
    expected = '';
    matched = 0;
    return bytes;
  }

  /** 当前队列结束仍未确认提示符时，立即显示已收到的普通文本。 */
  function finishBatch(): void {
    if (!matched) return;
    term.write(expected.slice(0, matched));
    expected = '';
    matched = 0;
  }
  return {
    check,
    finishBatch,
    isPending: () => expected.length > 0,
    reset() {
      expected = '';
      matched = 0;
    },
  };
}

export interface TerminalOutputWriter {
  (data: Uint8Array): Promise<void>;
  /** 丢弃跨分块解析状态，供服务端重放前重置终端。 */
  reset(): Promise<void>;
}

/** 每个 SSH 标签单独跟踪提示符，原始字节仍由 xterm 解码。 */
export function createTerminalOutput(term: Terminal, kind: 'ssh' | 'local'): TerminalOutputWriter {
  if (kind === 'local') {
    const local = ((data: Uint8Array) => term.write(data)) as TerminalOutputWriter;
    local.reset = () => new Promise<void>(resolve => term.write('\x1bc', resolve));
    return local;
  }
  const decoder = new TextDecoder('latin1');
  const prompt = matchColoredPrompt(term);
  let suffix = '';
  let submitted = false;
  let pending = Promise.resolve();

  /** 单字节映射只用于定位控制序列，跨包重叠部分不重复写入。 */
  async function writeChunk(data: Uint8Array): Promise<void> {
    // 绝大多数终端输出是不含 ESC/BEL 的普通文本：直接交给 xterm 按字节流解码，
    // 跳过 latin1 逐字节转字符串和全局正则扫描，避免大段输出时占满主线程。
    if (
      data.length >= 64 &&
      !suffix &&
      !prompt.isPending() &&
      data.indexOf(0x1b) === -1 &&
      data.indexOf(0x07) === -1
    ) {
      await new Promise<void>(resolve => term.write(data, resolve));
      return;
    }
    const text = suffix + decoder.decode(data);
    const overlap = suffix.length;
    // 只在尾部仍可能延续控制序列时保留重叠窗口；普通文本不保留后缀，
    // 这样下一块纯文本才能持续走无解码快速路径。
    const tail = text.slice(-OVERLAP);
    suffix = /[\r\x1b\x07]/.test(tail) ? tail : '';
    let start = 0;
    for (const match of text.matchAll(BOUNDARIES)) {
      const end = match.index + match[0].length - overlap;
      if (end <= 0) continue;
      if (match[0] === PASTE_ON && !submitted) continue;
      // 必须等前面的回显解析完，才能读到真实光标位置。换行仅写入本地网格。
      const bytes = prompt.check(data.subarray(start, end));
      await new Promise<void>(resolve => term.write(bytes, resolve));
      start = end;
      // 等 xterm 解析完标题，才能核对其后的提示符。单独的响铃不触发换行。
      if (match[0] === BELL || match[0] === STRING_END) continue;
      // 全屏程序自行切换粘贴模式，不能改变外层 Shell 的提交状态。
      const buffer = term.buffer.active;
      if (buffer.type !== 'normal') continue;
      submitted = match[0] === BASH_SUBMIT;
      if (!submitted && buffer.cursorX > 0) term.write('\r\n');
    }
    const rest = prompt.check(data.subarray(start));
    if (rest.length) term.write(rest);
  }

  // 提示符和后续按键回显可能来自不同包，后一个包必须等前一个包处理完。
  const write = ((data: Uint8Array) => {
    const current = pending.then(async () => {
      await writeChunk(data);
      if (pending === current) prompt.finishBatch();
    });
    pending = current;
    return current;
  }) as TerminalOutputWriter;
  write.reset = () => {
    const current = pending.then(async () => {
      suffix = '';
      submitted = false;
      prompt.reset();
      await new Promise<void>(resolve => term.write('\x1bc', resolve));
    });
    pending = current;
    return current;
  };
  return write;
}

/** 新版 WebView 直接解码到字节数组，旧版按索引复制以减少迭代器开销。 */
export function decodeTerminalBytes(encoded: string): Uint8Array {
  const native = Uint8Array as typeof Uint8Array & { fromBase64?: (text: string) => Uint8Array };
  if (native.fromBase64) return native.fromBase64(encoded);
  const binary = atob(encoded);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
  return data;
}
