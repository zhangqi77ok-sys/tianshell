//! A small terminal transcript.
//!
//! This is not a full emulator. It keeps the recent visible text a coding tool
//! can read, plus an append-only log used to notice when a command finished.
//! Cursor-addressing sequences are ignored. Carriage return, newline, and
//! backspace are applied so a redrawn prompt does not bury the line.

use std::collections::VecDeque;

const MAX_LINES: usize = 400;
const MAX_LINE: usize = 512;
const MAX_LOG: usize = 180_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShellKind {
    Posix,
    PowerShell,
    Fish,
}

impl ShellKind {
    pub fn local_default() -> Self {
        if cfg!(windows) {
            Self::PowerShell
        } else if std::env::var("SHELL").map(|s| s.ends_with("fish")).unwrap_or(false) {
            Self::Fish
        } else {
            Self::Posix
        }
    }

    pub fn from_str_name(name: &str) -> Self {
        match name.trim().to_ascii_lowercase().as_str() {
            "powershell" | "pwsh" => Self::PowerShell,
            "fish" => Self::Fish,
            _ => Self::Posix,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Posix => "posix",
            Self::PowerShell => "powershell",
            Self::Fish => "fish",
        }
    }

    /// 发送用户命令前的清行前缀，避免拼接到终端里尚未提交的脏输入。
    pub fn clear_line_prefix(self) -> &'static str {
        match self {
            Self::PowerShell => "\u{1b}[1;5H\u{1b}[1;5F",
            Self::Posix | Self::Fish => "\u{5}\u{15}",
        }
    }

    /// 针对特定 Shell 对命令做前置清理：PowerShell 执行前清零 LASTEXITCODE，避免旧 exe 退出码污染本次 cmdlet 结果。
    pub fn prepare_command(self, command: &str) -> String {
        match self {
            Self::PowerShell => format!("$global:LASTEXITCODE = $null; {command}"),
            Self::Posix | Self::Fish => command.to_string(),
        }
    }

    pub fn trailer(self, nonce: &str) -> String {
        match self {
            Self::Posix => format!(
                "__ts_ec=$?; printf '\\n__TS_END_{nonce}__ ec=%s cwd=%s\\n' \"$__ts_ec\" \"$PWD\""
            ),
            Self::PowerShell => format!(
                "$global:__ts_ok = $?; $global:__ts_ec = if ($null -ne $LASTEXITCODE) {{ $LASTEXITCODE }} elseif ($global:__ts_ok) {{ 0 }} else {{ 1 }}; Write-Output \"__TS_END_{nonce}__ ec=$global:__ts_ec cwd=$((Get-Location).Path)\""
            ),
            Self::Fish => format!(
                "printf '\\n__TS_END_{nonce}__ ec=%s cwd=%s\\n' \"$status\" \"$PWD\""
            ),
        }
    }
}

#[derive(Debug)]
pub struct Screen {
    /// 每个单元格固定为一个 Unicode 标量，避免每写一个字符都做 String ↔ Vec<char> 全行转换。
    lines: VecDeque<Vec<char>>,
    row: usize,
    col: usize,
    log: String,
    log_base: u64,
    written: u64,
    mode: EscMode,
    esc: Vec<u8>,
    utf8_pending: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EscMode {
    Normal,
    Esc,
    Csi,
    Osc,
    OscEsc,
    StringBody,
    StringEsc,
}

impl Screen {
    pub fn new() -> Self {
        let mut lines = VecDeque::new();
        lines.push_back(Vec::new());
        Self {
            lines,
            row: 0,
            col: 0,
            log: String::new(),
            log_base: 0,
            written: 0,
            mode: EscMode::Normal,
            esc: Vec::new(),
            utf8_pending: Vec::with_capacity(4),
        }
    }

    pub fn mark(&self) -> u64 {
        self.written
    }

    pub fn since(&self, mark: u64) -> (String, bool) {
        if mark < self.log_base {
            return (self.log.clone(), true);
        }
        let start = (mark - self.log_base) as usize;
        if start >= self.log.len() {
            return (String::new(), false);
        }
        (self.log[start..].to_string(), false)
    }

    pub fn text(&self, max_chars: usize) -> (String, bool) {
        let trimmed_len = |line: &[char]| -> usize {
            line.iter().rposition(|ch| !ch.is_whitespace()).map_or(0, |index| index + 1)
        };
        let push_line = |out: &mut String, line: &[char]| {
            let end = trimmed_len(line);
            out.extend(line[..end].iter().copied());
        };
        if max_chars == 0 {
            let mut joined = String::new();
            for (index, line) in self.lines.iter().enumerate() {
                if index > 0 {
                    joined.push('\n');
                }
                push_line(&mut joined, line);
            }
            return (joined, false);
        }

        // 逆序检查：直接引用每行裁剪后的字符切片，读取近期屏幕时不复制整行字符串。
        let mut needed_lines: Vec<&[char]> = Vec::new();
        let mut char_count = 0;
        let mut hit_limit = false;

        for line in self.lines.iter().rev() {
            let len = trimmed_len(line);
            let extra = if needed_lines.is_empty() { len } else { len + 1 };
            if char_count + extra > max_chars {
                hit_limit = true;
                break;
            }
            char_count += extra;
            needed_lines.push(&line[..len]);
        }

        if !hit_limit {
            let mut joined = String::with_capacity(char_count);
            for (index, line) in needed_lines.iter().rev().enumerate() {
                if index > 0 {
                    joined.push('\n');
                }
                joined.extend(line.iter().copied());
            }
            return (joined, false);
        }

        // 超过上限时，做精确到字符的尾部截取
        let mut joined = String::new();
        for (index, line) in self.lines.iter().enumerate() {
            if index > 0 {
                joined.push('\n');
            }
            push_line(&mut joined, line);
        }
        let count = joined.chars().count();
        if count <= max_chars {
            return (joined, false);
        }
        let tail: String = joined.chars().skip(count - max_chars).collect();
        (tail, true)
    }

    pub fn ingest(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            // 绝大多数终端输出是可打印 ASCII，先走不经过转义/UTF-8 状态机的快速路径。
            if self.mode == EscMode::Normal
                && self.utf8_pending.is_empty()
                && (0x20..=0x7e).contains(&byte)
            {
                self.put_char(byte as char);
            } else {
                self.push_byte(byte);
            }
        }
    }

    fn push_byte(&mut self, byte: u8) {
        // 异常控制串不能吞掉下一行的命令完成标记。
        if matches!(self.mode, EscMode::Osc | EscMode::StringBody) {
            if matches!(byte, 10 | 13) || self.esc.len() >= MAX_LINE {
                self.mode = EscMode::Normal;
                self.esc.clear();
            } else {
                self.esc.push(byte);
            }
        }
        match self.mode {
            EscMode::Normal => {
                if byte == 0x1b {
                    self.flush_incomplete_utf8();
                    self.mode = EscMode::Esc;
                    self.esc.clear();
                } else {
                    self.visible(byte);
                }
            }
            EscMode::Esc => match byte {
                b'[' => self.mode = EscMode::Csi,
                b']' => self.mode = EscMode::Osc,
                b'P' | b'_' | b'^' | b'X' => self.mode = EscMode::StringBody,
                _ => self.mode = EscMode::Normal,
            },
            EscMode::Csi => {
                self.esc.push(byte);
                if (0x40..=0x7e).contains(&byte) {
                    // 零堆分配优化：通过 std::mem::take 借出已分配的缓冲切片，避免每次 CSI 序列 clone
                    let mut seq = std::mem::take(&mut self.esc);
                    self.mode = EscMode::Normal;
                    self.apply_csi(&seq);
                    seq.clear();
                    self.esc = seq;
                } else if self.esc.len() > 32 {
                    self.esc.clear();
                    self.mode = EscMode::Normal;
                }
            }
            EscMode::Osc => {
                if byte == 0x07 {
                    self.mode = EscMode::Normal;
                    self.esc.clear();
                } else if byte == 0x1b {
                    self.mode = EscMode::OscEsc;
                }
            }
            EscMode::OscEsc | EscMode::StringEsc => {
                // 吞掉 ST (ESC \) 的尾部反斜杠，避免泄漏到可见文本；遇到其他字节则安全退出。
                self.mode = EscMode::Normal;
                self.esc.clear();
                if byte != b'\\' {
                    self.push_byte(byte);
                }
            }
            EscMode::StringBody => {
                if byte == 0x1b {
                    self.mode = EscMode::StringEsc;
                }
            }
        }
    }

    fn apply_csi(&mut self, seq: &[u8]) {
        let Some((&final_byte, params)) = seq.split_last() else {
            return;
        };
        let numbers = parse_params(params);
        match final_byte {
            b'A' => self.move_row(-(numbers.first().copied().unwrap_or(1).max(1) as isize)),
            b'B' => self.move_row(numbers.first().copied().unwrap_or(1).max(1) as isize),
            b'C' => self.col = self.col.saturating_add(numbers.first().copied().unwrap_or(1).max(1) as usize),
            b'D' => self.col = self.col.saturating_sub(numbers.first().copied().unwrap_or(1).max(1) as usize),
            b'G' => self.col = numbers.first().copied().unwrap_or(1).saturating_sub(1) as usize,
            b'H' | b'f' => {
                let row = numbers.first().copied().unwrap_or(1).saturating_sub(1) as usize;
                let col = numbers.get(1).copied().unwrap_or(1).saturating_sub(1) as usize;
                self.row = row.min(self.lines.len().saturating_sub(1));
                self.col = col;
            }
            b'K' => self.erase_line(numbers.first().copied().unwrap_or(0)),
            b'J' => {
                if numbers.first().copied().unwrap_or(0) == 2 {
                    self.lines.clear();
                    self.lines.push_back(Vec::new());
                    self.row = 0;
                    self.col = 0;
                }
            }
            _ => {}
        }
        self.col = self.col.min(MAX_LINE);
    }

    fn move_row(&mut self, delta: isize) {
        let next = (self.row as isize).saturating_add(delta).min(MAX_LINES as isize - 1);
        if next < 0 {
            self.row = 0;
        } else {
            self.row = next as usize;
            while self.row >= self.lines.len() {
                self.lines.push_back(Vec::new());
            }
            self.trim_lines();
        }
    }

    fn erase_line(&mut self, mode: i64) {
        let col = self.col;
        let line = self.current();
        let col = col.min(line.len());
        match mode {
            1 => {
                line.drain(..col);
            }
            2 => line.clear(),
            _ => line.truncate(col),
        }
    }

    fn flush_incomplete_utf8(&mut self) {
        if !self.utf8_pending.is_empty() {
            self.utf8_pending.clear();
            self.put_char('\u{FFFD}');
        }
    }

    fn push_multibyte_utf8(&mut self, byte: u8) {
        // 遇到新的 UTF-8 起始字节时，若前一个多字节序列尚未完成，先补替换符再重新开始。
        if (byte & 0b1100_0000) != 0b1000_0000 && !self.utf8_pending.is_empty() {
            self.flush_incomplete_utf8();
        }
        self.utf8_pending.push(byte);
        let mut pending = std::mem::take(&mut self.utf8_pending);
        match std::str::from_utf8(&pending) {
            Ok(decoded) => {
                for ch in decoded.chars() {
                    self.put_char(ch);
                }
                pending.clear();
                self.utf8_pending = pending;
            }
            Err(err) if err.error_len().is_some() => {
                pending.clear();
                self.utf8_pending = pending;
                self.put_char('\u{FFFD}');
            }
            Err(_) => {
                self.utf8_pending = pending;
            }
        }
    }

    fn visible(&mut self, byte: u8) {
        if byte >= 0x80 {
            self.push_multibyte_utf8(byte);
            return;
        }
        self.flush_incomplete_utf8();
        match byte {
            b'\n' => {
                self.push_log_char('\n');
                self.row += 1;
                while self.row >= self.lines.len() {
                    self.lines.push_back(Vec::new());
                }
                self.col = 0;
                self.trim_lines();
            }
            b'\r' => self.col = 0,
            0x7f | 0x08 => {
                if self.col > 0 {
                    self.col -= 1;
                    let col = self.col;
                    let line = self.current();
                    if col < line.len() {
                        line.remove(col);
                    }
                    self.pop_log_char();
                }
            }
            b'\t' => {
                let spaces = 8 - (self.col % 8);
                for _ in 0..spaces {
                    self.put_char(' ');
                }
            }
            byte if byte < 0x20 => {}
            byte => self.put_char(byte as char),
        }
    }

    fn put_char(&mut self, ch: char) {
        // 即使单行长度达到网格上限 MAX_LINE，仍写入 log 防止超长输出截断后续 end marker。
        self.push_log_char(ch);
        if self.col >= MAX_LINE {
            return;
        }
        let col = self.col;
        let line = self.current();
        while line.len() < col {
            line.push(' ');
        }
        if col < line.len() {
            line[col] = ch;
        } else {
            line.push(ch);
        }
        self.col += 1;
    }

    fn current(&mut self) -> &mut Vec<char> {
        let row = self.row.min(self.lines.len().saturating_sub(1));
        self.row = row;
        &mut self.lines[row]
    }

    fn trim_lines(&mut self) {
        while self.lines.len() > MAX_LINES {
            self.lines.pop_front();
            self.row = self.row.saturating_sub(1);
        }
    }

    fn push_log_char(&mut self, ch: char) {
        self.log.push(ch);
        self.written += ch.len_utf8() as u64;
        if self.log.len() > MAX_LOG {
            let extra = self.log.len() - MAX_LOG / 2;
            let mut cut = extra;
            while cut < self.log.len() && !self.log.is_char_boundary(cut) {
                cut += 1;
            }
            self.log_base += cut as u64;
            self.log.drain(..cut);
        }
    }

    fn pop_log_char(&mut self) {
        if self.log.ends_with('\n') || self.log.is_empty() {
            return;
        }
        if let Some(ch) = self.log.pop() {
            self.written = self.written.saturating_sub(ch.len_utf8() as u64);
        }
    }
}

impl Default for Screen {
    fn default() -> Self {
        Self::new()
    }
}

fn parse_params(bytes: &[u8]) -> Vec<i64> {
    if bytes.is_empty() {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(bytes);
    text.split(';').filter_map(|part| part.parse::<i64>().ok()).collect()
}

#[derive(Debug)]
pub struct LineAssembler {
    buf: String,
    buf_chars: usize,
    /// 刚看到 Ctrl+Home 或 Ctrl+End。两个连着出现才表示整行都删了。
    saw_input_edge_delete: bool,
}

impl LineAssembler {
    pub fn new() -> Self {
        Self { buf: String::new(), buf_chars: 0, saw_input_edge_delete: false }
    }

    pub fn feed(&mut self, data: &str) -> Vec<String> {
        let mut submitted = Vec::new();
        let mut chars = data.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '\u{1b}' {
                if chars.peek() == Some(&'[') {
                    chars.next();
                    let mut csi = String::new();
                    for next in chars.by_ref() {
                        csi.push(next);
                        if ('@'..='~').contains(&next) {
                            break;
                        }
                    }
                    // PSReadLine Windows 模式：Ctrl+Home 删到开头，Ctrl+End 删到末尾。
                    let edge = csi == "1;5H" || csi == "1;5F";
                    if edge && self.saw_input_edge_delete {
                        self.buf.clear();
                        self.buf_chars = 0;
                    }
                    self.saw_input_edge_delete = edge;
                } else if chars.peek() == Some(&']') {
                    chars.next();
                    for next in chars.by_ref() {
                        if next == '\u{7}' {
                            break;
                        }
                    }
                    self.saw_input_edge_delete = false;
                } else {
                    self.saw_input_edge_delete = false;
                }
                continue;
            }
            self.saw_input_edge_delete = false;
            match ch {
                '\r' | '\n' => {
                    let line = std::mem::take(&mut self.buf);
                    self.buf_chars = 0;
                    let trimmed = line.trim();
                    if !trimmed.is_empty() && !is_trailer_line(trimmed) {
                        submitted.push(trimmed.to_string());
                    }
                }
                '\u{7f}' | '\u{8}' => {
                    if self.buf.pop().is_some() {
                        self.buf_chars = self.buf_chars.saturating_sub(1);
                    }
                }
                '\u{3}' | '\u{15}' => {
                    self.buf.clear();
                    self.buf_chars = 0;
                }
                c if c.is_control() => {}
                c => {
                    if self.buf_chars < 8000 {
                        self.buf.push(c);
                        self.buf_chars += 1;
                    }
                }
            }
        }
        submitted
    }
}

impl Default for LineAssembler {
    fn default() -> Self {
        Self::new()
    }
}

/// 工作台快捷命令发给 shell 的按键。必须和 `quickCommandInput` 保持同一串字节。
///
/// posix 先 Ctrl+E 再 Ctrl+U：Bash 的 Ctrl+U 只删光标左边。
/// powershell 发送 Ctrl+Home、Ctrl+End。Windows 控制台会把它们交给 PSReadLine，
/// 分别删到输入开头和末尾，所以光标在中间也能删掉整行。
/// 裸的 Ctrl+U 在 powershell.exe 里会变成可见的 ^U，Escape 也清不掉半行，Ctrl+A 同样不能用。
/// PowerShell 用 CR 提交，因为那是 Enter。posix 用 LF。不发送 Ctrl+C。
pub fn quick_command_input(command: &str, powershell: bool) -> String {
    let text = command.trim_end_matches(['\r', '\n']);
    if text.trim().is_empty() {
        return String::new();
    }
    let mut out = String::new();
    if powershell {
        out.push_str("\u{1b}[1;5H\u{1b}[1;5F");
        out.push_str(text);
        // PSReadLine 的 Enter 是 CR。LF 在 Windows 控制台上不一定提交。
        out.push('\r');
    } else {
        out.push('\u{5}');
        out.push('\u{15}');
        out.push_str(text);
        out.push('\n');
    }
    out
}

pub fn is_trailer_line(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.contains("__TS_END_")
        || trimmed.contains("__TS_CWD__")
        || trimmed.starts_with("__ts_ec=")
        || trimmed.contains("$global:__ts_ec")
}

pub fn parse_end_marker(text: &str, nonce: &str) -> Option<(i32, String)> {
    let key = format!("__TS_END_{nonce}__ ec=");
    let idx = text.rfind(&key)?;
    let rest = &text[idx + key.len()..];
    let sign_len = usize::from(rest.starts_with('-'));
    let digits = rest[sign_len..].chars().take_while(|c| c.is_ascii_digit()).count();
    if digits == 0 {
        return None;
    }
    let num_end = sign_len + digits;
    let exit_code: i32 = rest[..num_end].parse().ok()?;
    let after = rest[num_end..].trim_start();
    let cwd = after.strip_prefix("cwd=")?.lines().next()?.trim();
    if cwd.is_empty() {
        return None;
    }
    Some((exit_code, cwd.to_string()))
}

pub fn parse_exec_cwd(stderr: &str) -> Option<String> {
    let key = "__TS_CWD__";
    let idx = stderr.rfind(key)?;
    let cwd = stderr[idx + key.len()..].lines().next()?.trim();
    if cwd.is_empty() {
        None
    } else {
        Some(cwd.to_string())
    }
}

pub fn transcript_before_marker(text: &str, nonce: &str) -> String {
    let key = format!("__TS_END_{nonce}__ ec=");
    let cut = text.rfind(&key).unwrap_or(text.len());
    let head = &text[..cut];
    head.lines()
        .filter(|line| !is_trailer_line(line))
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn note_cd(cwd: &mut Option<String>, command: &str) {
    let trimmed = command.trim();
    let rest = if let Some(rest) = trimmed.strip_prefix("cd ") {
        rest.trim()
    } else if trimmed == "cd" || trimmed.starts_with("Set-Location") {
        *cwd = None;
        return;
    } else {
        return;
    };
    if rest.contains("&&") || rest.contains('|') || rest.contains(';') || rest.contains('\n') {
        return;
    }
    let arg = rest.split_whitespace().next().unwrap_or("");
    let arg = arg.trim_matches('"').trim_matches('\'');
    if arg.is_empty() || arg == "-" || arg == "~" || arg == "~/" {
        *cwd = None;
        return;
    }
    if arg.starts_with('/') || is_windows_abs(arg) {
        *cwd = Some(arg.to_string());
        return;
    }
    if let Some(base) = cwd.clone() {
        *cwd = Some(join_cwd(&base, arg));
    }
}

fn is_windows_abs(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/')
}

fn join_cwd(base: &str, rel: &str) -> String {
    let mut parts: Vec<&str> = if base.starts_with('/') {
        base.split('/').filter(|p| !p.is_empty()).collect()
    } else {
        base.split(|c| c == '/' || c == '\\').filter(|p| !p.is_empty()).collect()
    };
    for part in rel.split(|c| c == '/' || c == '\\') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            parts.pop();
        } else {
            parts.push(part);
        }
    }
    if base.starts_with('/') {
        format!("/{}", parts.join("/"))
    } else {
        parts.join(if base.contains('\\') { "\\" } else { "/" })
    }
}

pub fn wrap_exec(command: &str) -> String {
    format!("{command}\n__ts_ec=$?; printf '\\n__TS_CWD__%s\\n' \"$PWD\" >&2; exit $__ts_ec")
}

pub fn strip_exec_cwd(stderr: &str) -> String {
    stderr
        .lines()
        .filter(|line| !line.contains("__TS_CWD__"))
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn screen_keeps_visible_text_and_ignores_color() {
        let mut screen = Screen::new();
        screen.ingest(b"hello\r\n\x1b[31mred\x1b[0m");
        let (text, _) = screen.text(1000);
        assert!(text.contains("hello"), "{text}");
        assert!(text.contains("red"), "{text}");
        assert!(!text.contains("[31"), "{text}");
        screen.ingest(b"\r\nab\x08c");
        let (text, _) = screen.text(1000);
        assert!(text.contains("ac"), "{text}");
    }

    #[test]
    fn screen_decodes_multibyte_utf8_and_split_chunks() {
        let mut screen = Screen::new();
        let sample = "你好世界🚀";
        let bytes = sample.as_bytes();
        // 故意在多字节 UTF-8 字符中间拆包输入，验证增量状态机拼接能力
        screen.ingest(&bytes[..4]);
        screen.ingest(&bytes[4..]);
        let (text, _) = screen.text(1000);
        assert!(text.contains(sample), "expected intact UTF-8 '{sample}', got: {text:?}");
    }

    #[test]
    fn parse_end_marker_supports_negative_exit_code() {
        let out = "fatal\n__TS_END_neg1__ ec=-1073741510 cwd=C:\\work\n";
        let (code, cwd) = parse_end_marker(out, "neg1").expect("negative exit code must parse");
        assert_eq!(code, -1073741510);
        assert_eq!(cwd, "C:\\work");
    }

    #[test]
    fn screen_preserves_log_beyond_max_line_and_strips_st_backslash() {
        let mut screen = Screen::new();
        screen.ingest(b"\x1b]0;WindowTitle\x1b\\clean");
        let (text, _) = screen.text(1000);
        assert_eq!(text.trim(), "clean", "ST terminator backslash must not leak: {text:?}");

        let long_line = format!("{}__TS_END_ok1__ ec=0 cwd=/tmp\n", "a".repeat(MAX_LINE + 40));
        screen.ingest(long_line.as_bytes());
        let (log, _) = screen.since(0);
        assert!(
            parse_end_marker(&log, "ok1").is_some(),
            "marker beyond MAX_LINE must still be preserved in log"
        );
    }

    #[test]
    fn powershell_prepare_command_resets_last_exit_code() {
        let prepared = ShellKind::PowerShell.prepare_command("Get-Date");
        assert!(prepared.contains("$global:LASTEXITCODE = $null"), "{prepared}");
        assert!(prepared.contains("Get-Date"), "{prepared}");
        assert_eq!(ShellKind::Posix.prepare_command("ls -la"), "ls -la");
    }

    #[test]
    fn marker_parse_ignores_the_echoed_format_string() {
        let nonce = "ab12";
        let echoed = ShellKind::Posix.trailer(nonce);
        let output = format!("{echoed}\n__TS_END_{nonce}__ ec=0 cwd=/tmp/work\n");
        assert!(parse_end_marker(&echoed, nonce).is_none());
        let (code, cwd) = parse_end_marker(&output, nonce).unwrap();
        assert_eq!(code, 0);
        assert_eq!(cwd, "/tmp/work");
        let transcript = transcript_before_marker(&output, nonce);
        assert!(!transcript.contains("__TS_END_"));
        assert!(is_trailer_line(&echoed));
    }

    #[test]
    fn assembler_submits_a_line_and_skips_the_trailer() {
        let mut asm = LineAssembler::new();
        assert!(asm.feed("ec").is_empty());
        assert!(asm.feed("ho hi").is_empty());
        let lines = asm.feed("\r");
        assert_eq!(lines, vec!["echo hi".to_string()]);
        let trailer = format!("{}\r", ShellKind::Posix.trailer("zz"));
        assert!(asm.feed(&trailer).is_empty());
        let mut wiped = LineAssembler::new();
        wiped.feed("rm");
        wiped.feed("\u{7f}");
        wiped.feed("\u{7f}");
        assert_eq!(wiped.feed("\r"), Vec::<String>::new());
        let mut replaced = LineAssembler::new();
        replaced.feed("echo PENDINGMID");
        replaced.feed("\u{2}\u{2}");
        let submitted = replaced.feed(&quick_command_input("printf 'RAN:%s\\n' MIDOK", false));
        assert_eq!(submitted, vec!["printf 'RAN:%s\\n' MIDOK".to_string()]);
        let mut kept = LineAssembler::new();
        kept.feed("echo PENDINGMID");
        kept.feed("\u{1b}[1;5H");
        assert_eq!(kept.feed("\n"), vec!["echo PENDINGMID".to_string()]);
        let mut powershell = LineAssembler::new();
        powershell.feed("echo PENDINGMID");
        powershell.feed("\u{1b}[D");
        let ps_line = powershell.feed(&quick_command_input("Write-Output ('RAN:' + 'MIDOK')", true));
        assert_eq!(ps_line, vec!["Write-Output ('RAN:' + 'MIDOK')".to_string()]);
        let ps_bytes = quick_command_input("Get-Date", true);
        assert!(!ps_bytes.contains('\u{3}'));
        assert!(!ps_bytes.contains('\u{15}'));
        assert!(!ps_bytes.contains('\u{1}'));
        assert_eq!(quick_command_input("   \n", false), "");
    }

    #[test]
    fn cd_updates_a_guess_and_exec_wrapper_reports_cwd() {
        let mut cwd = Some("/tmp".to_string());
        note_cd(&mut cwd, "cd work");
        assert_eq!(cwd.as_deref(), Some("/tmp/work"));
        note_cd(&mut cwd, "echo hi");
        assert_eq!(cwd.as_deref(), Some("/tmp/work"));
        let wrapped = wrap_exec("uname -a");
        assert!(wrapped.contains("exit $__ts_ec"));
        let stderr = "warn\n__TS_CWD__/srv/app\n";
        assert_eq!(parse_exec_cwd(stderr).as_deref(), Some("/srv/app"));
        assert!(!strip_exec_cwd(stderr).contains("__TS_CWD__"));
        assert!(ShellKind::PowerShell.trailer("n").contains("LASTEXITCODE"));
        assert!(ShellKind::Fish.trailer("n").contains("$status"));
        let fish_trailer = ShellKind::Fish.trailer("f1");
        let fish_out = format!("{fish_trailer}\n__TS_END_f1__ ec=0 cwd=/home/fish\n");
        let (fcode, fcwd) = parse_end_marker(&fish_out, "f1").unwrap();
        assert_eq!(fcode, 0);
        assert_eq!(fcwd, "/home/fish");
    }

    #[test]
    fn screen_text_truncation_and_reverse_slice() {
        let mut screen = Screen::new();
        screen.ingest(b"line 1\r\nline 2\r\nline 3\r\nline 4\r\nline 5");
        let (all, trunc) = screen.text(100);
        assert!(!trunc);
        assert_eq!(all, "line 1\nline 2\nline 3\nline 4\nline 5");

        // Requesting fewer chars triggers truncation
        let (tail, trunc) = screen.text(13);
        assert!(trunc);
        assert_eq!(tail, "line 4\nline 5");

        // Zero max_chars means return all
        let (zero, trunc) = screen.text(0);
        assert!(!trunc);
        assert_eq!(zero, "line 1\nline 2\nline 3\nline 4\nline 5");
    }
}

#[test]
fn malformed_title_recovers_on_newline_and_cursor_stays_bounded() {
    let mut screen = Screen::new();
    screen.ingest(b"\x1b]0;title\r\nvisible");
    assert!(screen.text(100).0.contains("visible"));
    screen.ingest(b"\x1b[2000G");
    assert!(screen.col <= MAX_LINE);
}
