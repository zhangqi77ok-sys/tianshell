//! 零依赖枚举客户机已安装字体（Windows 读注册表、Linux 调 fc-list、macOS 扫描标准字体目录）。

use std::collections::BTreeMap;

/// 返回去重排序后的本机字体族名列表（常见编程/等宽字体优先排在前面）。
pub fn list_system_fonts() -> Vec<String> {
    let (fonts, _) = list_system_fonts_grouped();
    fonts
}

/// 返回 `(全部字体列表, 其中识别出的等宽/编程字体列表)`。
pub fn list_system_fonts_grouped() -> (Vec<String>, Vec<String>) {
    let raw = list_raw_font_names();
    sort_and_dedup_fonts_grouped(raw)
}

#[cfg(target_os = "windows")]
fn list_raw_font_names() -> Vec<String> {
    const HKEY_LOCAL_MACHINE: isize = 0x8000_0002u32 as i32 as isize;
    const HKEY_CURRENT_USER: isize = 0x8000_0001u32 as i32 as isize;
    const FONTS_SUBKEY: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts";

    let mut out = Vec::new();
    for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        enumerate_registry_fonts(root, FONTS_SUBKEY, &mut out);
    }
    out
}

#[cfg(target_os = "windows")]
fn enumerate_registry_fonts(root: isize, subkey: &str, out: &mut Vec<String>) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegOpenKeyExW(
            hKey: isize,
            lpSubKey: *const u16,
            ulOptions: u32,
            samDesired: u32,
            phkResult: *mut isize,
        ) -> i32;
        fn RegEnumValueW(
            hKey: isize,
            dwIndex: u32,
            lpValueName: *mut u16,
            lpcchValueName: *mut u32,
            lpReserved: *mut u32,
            lpType: *mut u32,
            lpData: *mut u8,
            lpcbData: *mut u32,
        ) -> i32;
        fn RegCloseKey(hKey: isize) -> i32;
    }

    const KEY_READ: u32 = 0x20019;
    const ERROR_SUCCESS: i32 = 0;
    const ERROR_MORE_DATA: i32 = 234;
    const ERROR_NO_MORE_ITEMS: i32 = 259;

    let subkey_w: Vec<u16> = OsStr::new(subkey).encode_wide().chain(std::iter::once(0)).collect();
    let mut hkey: isize = 0;
    unsafe {
        if RegOpenKeyExW(root, subkey_w.as_ptr(), 0, KEY_READ, &mut hkey) != ERROR_SUCCESS || hkey == 0 {
            return;
        }
        let mut index: u32 = 0;
        let mut buf: Vec<u16> = vec![0u16; 512];
        loop {
            let mut len = buf.len() as u32;
            let status = RegEnumValueW(
                hkey,
                index,
                buf.as_mut_ptr(),
                &mut len,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
            );
            if status == ERROR_MORE_DATA {
                if buf.len() >= 4096 {
                    index += 1;
                    continue;
                }
                buf.resize(buf.len() * 2, 0);
                continue;
            }
            if status == ERROR_NO_MORE_ITEMS || status != ERROR_SUCCESS {
                break;
            }
            let raw_name = String::from_utf16_lossy(&buf[..len as usize]);
            out.extend(parse_windows_font_value(&raw_name));
            index += 1;
        }
        let _ = RegCloseKey(hkey);
    }
}

#[cfg(not(target_os = "windows"))]
fn list_raw_font_names() -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(output) = std::process::Command::new("fc-list").args([":", "family"]).output() {
        if output.status.success() {
            let text = String::from_utf8_lossy(&output.stdout);
            for line in text.lines() {
                for part in line.split(',') {
                    if let Some(clean) = sanitize_font_name(part) {
                        out.push(clean);
                    }
                }
            }
            if !out.is_empty() {
                return out;
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        let mut dirs = vec![
            std::path::PathBuf::from("/System/Library/Fonts"),
            std::path::PathBuf::from("/Library/Fonts"),
        ];
        if let Some(home) = dirs::home_dir() {
            dirs.push(home.join("Library").join("Fonts"));
        }
        for dir in dirs {
            collect_font_files(&dir, &mut out);
        }
    }
    out
}

#[cfg(target_os = "macos")]
fn collect_font_files(dir: &std::path::Path, out: &mut Vec<String>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_font_files(&path, out);
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        if matches!(ext.as_str(), "ttf" | "otf" | "ttc" | "otc") {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                if let Some(clean) = sanitize_font_name(stem) {
                    out.push(clean);
                }
            }
        }
    }
}

/// 将 Windows 注册表字体项（如 `Microsoft YaHei & Microsoft YaHei UI (TrueType)`）拆解并清洗为字体族名。
pub fn parse_windows_font_value(raw: &str) -> Vec<String> {
    let without_tag = strip_trailing_paren_tag(raw.trim());
    let mut names = Vec::new();
    for part in without_tag.split(" & ") {
        let stripped = strip_font_style_suffixes(part.trim());
        if let Some(clean) = sanitize_font_name(stripped) {
            names.push(clean);
        }
    }
    names
}

fn strip_trailing_paren_tag(s: &str) -> &str {
    if let Some(open) = s.rfind(" (") {
        if s.ends_with(')') {
            return s[..open].trim();
        }
    }
    s
}

fn strip_font_style_suffixes(mut name: &str) -> &str {
    const SUFFIXES: &[&str] = &[
        " Bold Italic",
        " Bold Oblique",
        " SemiBold Italic",
        " SemiBold",
        " Semi Bold",
        " ExtraBold",
        " Extra Bold",
        " UltraBold",
        " ExtraLight",
        " Extra Light",
        " UltraLight",
        " Regular",
        " Italic",
        " Oblique",
        " Bold",
        " Medium",
        " Light",
        " Thin",
        " Black",
        " Heavy",
        " Normal",
        " Book",
    ];
    loop {
        let mut changed = false;
        let lower = name.to_ascii_lowercase();
        for suffix in SUFFIXES {
            if lower.ends_with(&suffix.to_ascii_lowercase()) && name.len() > suffix.len() {
                name = name[..name.len() - suffix.len()].trim_end();
                changed = true;
                break;
            }
        }
        if !changed {
            break;
        }
    }
    name
}

fn sanitize_font_name(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('@') || trimmed.chars().count() > 120 {
        return None;
    }
    if trimmed
        .chars()
        .any(|c| c == '\0' || c == '\r' || c == '\n' || c == ';' || c == '{' || c == '}')
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn is_likely_mono_font(lower_name: &str) -> bool {
    const KEYWORDS: &[&str] = &[
        "mono",
        "code",
        "consolas",
        "courier",
        "nerd",
        "sarasa",
        "fira",
        "jetbrains",
        "hack",
        "inconsolata",
        "menlo",
        "fixed",
        "terminal",
        "maple",
        "iosevka",
        "cascadia",
        "dejavu sans mono",
        "liberation mono",
        "droid sans mono",
        "ubuntu mono",
        "victor",
        "monaspace",
        "lilex",
        "fantasque",
        "berkeley",
        "agave",
        "commit",
    ];
    KEYWORDS.iter().any(|kw| lower_name.contains(kw))
}

fn sort_and_dedup_fonts_grouped(raw: Vec<String>) -> (Vec<String>, Vec<String>) {
    let mut map: BTreeMap<String, String> = BTreeMap::new();
    for item in raw {
        if let Some(clean) = sanitize_font_name(&item) {
            map.entry(clean.to_lowercase()).or_insert(clean);
        }
    }
    let mut mono = Vec::new();
    let mut others = Vec::new();
    for (lower, display) in map {
        if is_likely_mono_font(&lower) {
            mono.push(display);
        } else {
            others.push(display);
        }
    }
    let mono_list = mono.clone();
    mono.extend(others);
    (mono, mono_list)
}

#[cfg(test)]
fn sort_and_dedup_fonts(raw: Vec<String>) -> Vec<String> {
    sort_and_dedup_fonts_grouped(raw).0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_windows_registry_font_names() {
        assert_eq!(
            parse_windows_font_value("JetBrains Mono Regular (TrueType)"),
            vec!["JetBrains Mono"]
        );
        assert_eq!(
            parse_windows_font_value("Microsoft YaHei & Microsoft YaHei UI (TrueType)"),
            vec!["Microsoft YaHei", "Microsoft YaHei UI"]
        );
        assert_eq!(
            parse_windows_font_value("Courier New Bold Italic (TrueType)"),
            vec!["Courier New"]
        );
        assert!(parse_windows_font_value("@Microsoft YaHei (TrueType)").is_empty());
        assert!(parse_windows_font_value("Bad;Font (TrueType)").is_empty());
    }

    #[test]
    fn prioritizes_mono_fonts_and_dedups() {
        let out = sort_and_dedup_fonts(vec![
            "Arial".into(),
            "JetBrains Mono".into(),
            "jetbrains mono".into(),
            "Consolas".into(),
            "Calibri".into(),
        ]);
        assert_eq!(out, vec!["Consolas", "JetBrains Mono", "Arial", "Calibri"]);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn enumerates_real_windows_fonts() {
        let fonts = list_system_fonts();
        assert!(!fonts.is_empty(), "expected non-empty system font list");
        assert!(
            fonts.iter().any(|f| f.eq_ignore_ascii_case("Consolas")),
            "expected Consolas in {:?}",
            &fonts[..fonts.len().min(20)]
        );
    }
}
