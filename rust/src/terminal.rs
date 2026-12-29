//! Which open tab a coding tool should use.

use serde::Serialize;
use serde_json::json;

#[derive(Debug, Clone, Serialize)]
pub struct TerminalView {
    #[serde(rename = "sessionId")]
    pub session_id: String,
    pub kind: String,
    pub alias: String,
    pub username: String,
    pub host: String,
    pub port: u16,
    #[serde(rename = "hostId", skip_serializing_if = "Option::is_none")]
    pub host_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    #[serde(rename = "lastExit", skip_serializing_if = "Option::is_none")]
    pub last_exit: Option<i32>,
    pub busy: bool,
}

#[derive(Debug)]
pub enum TerminalPick {
    One(TerminalView),
    None,
    Many(Vec<TerminalView>),
    Missing,
}

#[derive(Debug, PartialEq, Eq)]
pub enum RunRoute {
    Attach(String),
    Dial,
    Ambiguous(Vec<String>),
    NoSuchSession,
}

#[derive(Debug)]
pub enum SmartRoute {
    Attach(String),
    Dial,
    Busy(TerminalView),
    Ambiguous(Vec<TerminalView>),
    NoSuchSession(Vec<TerminalView>),
}

pub fn is_local_host(host: Option<&str>) -> bool {
    matches!(
        host.map(str::trim).filter(|s| !s.is_empty()).map(|s| s.to_ascii_lowercase()),
        Some(ref value) if value == "local" || value == "localhost"
    )
}

pub fn pick_terminal(tabs: &[TerminalView], session_id: Option<&str>, host: Option<&str>) -> TerminalPick {
    if let Some(id) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
        return match tabs.iter().find(|tab| tab.session_id == id) {
            Some(tab) => TerminalPick::One(tab.clone()),
            None => TerminalPick::Missing,
        };
    }
    let Some(host) = host.map(str::trim).filter(|s| !s.is_empty()) else {
        return TerminalPick::None;
    };
    let matched: Vec<TerminalView> = tabs.iter().filter(|tab| tab_matches(tab, host)).cloned().collect();
    match matched.len() {
        0 => TerminalPick::None,
        1 => TerminalPick::One(matched.into_iter().next().unwrap()),
        _ => TerminalPick::Many(matched),
    }
}

pub fn route_run(tabs: &[TerminalView], session_id: Option<&str>, host: Option<&str>, new_session: bool) -> RunRoute {
    if new_session {
        return RunRoute::Dial;
    }
    match pick_terminal(tabs, session_id, host) {
        TerminalPick::One(tab) => RunRoute::Attach(tab.session_id),
        TerminalPick::None => RunRoute::Dial,
        TerminalPick::Many(tabs) => RunRoute::Ambiguous(tabs.into_iter().map(|tab| tab.session_id).collect()),
        TerminalPick::Missing => RunRoute::NoSuchSession,
    }
}

/// 面向 AI 协作防干扰的路由决策：支持 `isolate` 跳过交互标签，识别忙碌标签并返回完整候选上下文。
pub fn route_run_smart(
    tabs: &[TerminalView],
    session_id: Option<&str>,
    host: Option<&str>,
    new_session: bool,
    isolate: bool,
) -> SmartRoute {
    if let Some(id) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
        return match tabs.iter().find(|tab| tab.session_id == id) {
            Some(tab) if !new_session && !isolate && host.is_none_or(|h| tab_matches(tab, h)) =>
                SmartRoute::Attach(tab.session_id.clone()),
            _ => SmartRoute::NoSuchSession(tabs.to_vec()),
        };
    }
    if new_session || isolate {
        return SmartRoute::Dial;
    }
    match pick_terminal(tabs, None, host) {
        TerminalPick::One(tab) if tab.busy => SmartRoute::Busy(tab),
        TerminalPick::One(tab) => SmartRoute::Attach(tab.session_id),
        TerminalPick::None => SmartRoute::Dial,
        TerminalPick::Many(matched) => SmartRoute::Ambiguous(matched),
        TerminalPick::Missing => SmartRoute::NoSuchSession(tabs.to_vec()),
    }
}

/// 生成面向 AI 的结构化可行动错误 JSON（包含错误码、提示与候选终端详情）。
pub fn format_route_error(code: &str, message: &str, hint: &str, candidates: &[TerminalView]) -> String {
    let items: Vec<_> = candidates
        .iter()
        .map(|tab| {
            json!({
                "sessionId": tab.session_id,
                "alias": tab.alias,
                "kind": tab.kind,
                "cwd": tab.cwd,
                "busy": tab.busy,
                "lastExit": tab.last_exit
            })
        })
        .collect();
    serde_json::to_string_pretty(&json!({
        "code": code,
        "message": message,
        "hint": hint,
        "candidates": items
    }))
    .unwrap_or_else(|_| message.to_string())
}

fn tab_matches(tab: &TerminalView, host: &str) -> bool {
    if is_local_host(Some(host)) {
        return tab.kind == "local";
    }
    if tab.kind != "ssh" {
        return false;
    }
    if tab.alias.eq_ignore_ascii_case(host)
        || tab.host_id.as_ref().is_some_and(|id| id.eq_ignore_ascii_case(host))
    {
        return true;
    }
    let (want_user, want_host, want_port) = crate::ssh::parse_host_selector(host);
    tab.host.eq_ignore_ascii_case(want_host)
        && want_user.is_none_or(|u| tab.username.eq_ignore_ascii_case(u))
        && want_port.is_none_or(|p| tab.port == p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_session_never_switches_target() {
        let tabs = [tab("s", "ssh", "prod")];
        for (host, isolate) in [(Some("different"), false), (Some("prod"), true)] {
            assert!(matches!(route_run_smart(&tabs, Some("s"), host, false, isolate), SmartRoute::NoSuchSession(_)));
        }
    }

    fn tab(id: &str, kind: &str, alias: &str) -> TerminalView {
        TerminalView {
            session_id: id.into(),
            kind: kind.into(),
            alias: alias.into(),
            username: "ops".into(),
            host: if kind == "local" { "localhost".into() } else { "10.0.0.8".into() },
            port: if kind == "local" { 0 } else { 22 },
            host_id: if kind == "ssh" { Some(format!("id-{alias}")) } else { None },
            cwd: Some("/srv".into()),
            last_exit: Some(0),
            busy: false,
        }
    }

    #[test]
    fn attach_is_preferred_until_the_caller_asks_for_a_new_session() {
        let tabs = vec![tab("s1", "ssh", "lab"), tab("s2", "local", "本机终端")];
        assert_eq!(route_run(&tabs, None, Some("lab"), false), RunRoute::Attach("s1".into()));
        assert_eq!(route_run(&tabs, None, Some("LAB"), false), RunRoute::Attach("s1".into()));
        assert_eq!(route_run(&tabs, None, Some("id-lab"), false), RunRoute::Attach("s1".into()));
        assert_eq!(route_run(&tabs, None, Some("local"), false), RunRoute::Attach("s2".into()));
        assert_eq!(route_run(&tabs, Some("s1"), Some("other"), false), RunRoute::Attach("s1".into()));
        assert_eq!(route_run(&tabs, None, Some("lab"), true), RunRoute::Dial);
        assert_eq!(route_run(&tabs, None, Some("missing"), false), RunRoute::Dial);
        assert!(matches!(route_run(&tabs, Some("nope"), None, false), RunRoute::NoSuchSession));
        let two = vec![tab("a", "ssh", "lab"), tab("b", "ssh", "lab")];
        match route_run(&two, None, Some("lab"), false) {
            RunRoute::Ambiguous(ids) => assert_eq!(ids.len(), 2),
            other => panic!("expected ambiguous, got {other:?}"),
        }
    }

    #[test]
    fn route_run_smart_avoids_busy_tab_and_formats_structured_candidates() {
        let mut busy_tab = tab("s-busy", "ssh", "prod");
        busy_tab.busy = true;
        busy_tab.cwd = Some("/var/app".into());

        // 唯一匹配标签正在忙碌时返回 Busy，防止打断用户或报错缺上下文
        match route_run_smart(&[busy_tab.clone()], None, Some("prod"), false, false) {
            SmartRoute::Busy(t) => assert_eq!(t.session_id, "s-busy"),
            other => panic!("expected Busy, got {other:?}"),
        }
        // isolate=true 直接走独立连接，不碰界面交互标签
        assert!(matches!(
            route_run_smart(&[busy_tab.clone()], None, Some("prod"), false, true),
            SmartRoute::Dial
        ));
        // 找不到 session_id 时携带当前所有候选标签
        match route_run_smart(&[busy_tab.clone()], Some("missing"), None, false, false) {
            SmartRoute::NoSuchSession(all) => assert_eq!(all.len(), 1),
            other => panic!("expected NoSuchSession, got {other:?}"),
        }
        let err_json = format_route_error("TAB_BUSY", "终端正忙", "传 isolate=true", &[busy_tab]);
        let parsed: serde_json::Value = serde_json::from_str(&err_json).unwrap();
        assert_eq!(parsed["code"], "TAB_BUSY");
        assert_eq!(parsed["candidates"][0]["sessionId"], "s-busy");
        assert_eq!(parsed["candidates"][0]["cwd"], "/var/app");
        assert_eq!(parsed["candidates"][0]["busy"], true);
    }

    #[test]
    fn tab_matches_distinguishes_same_ip_different_ports_and_users() {
        let mut t1 = tab("s-2201", "ssh", "nat-web1");
        t1.host = "1.2.3.4".into();
        t1.port = 2201;
        t1.username = "deploy".into();

        let mut t2 = tab("s-2202", "ssh", "nat-web2");
        t2.host = "1.2.3.4".into();
        t2.port = 2202;
        t2.username = "root".into();

        let tabs = vec![t1, t2];
        // 指定 host:port 精准复用目标端口标签
        assert_eq!(
            route_run(&tabs, None, Some("1.2.3.4:2201"), false),
            RunRoute::Attach("s-2201".into())
        );
        assert_eq!(
            route_run(&tabs, None, Some("1.2.3.4:2202"), false),
            RunRoute::Attach("s-2202".into())
        );
        // 指定 user@host 或 user@host:port 精准命中
        assert_eq!(
            route_run(&tabs, None, Some("root@1.2.3.4"), false),
            RunRoute::Attach("s-2202".into())
        );
        assert_eq!(
            route_run(&tabs, None, Some("deploy@1.2.3.4:2201"), false),
            RunRoute::Attach("s-2201".into())
        );
        // 不存在的端口不会误命中其它端口的标签
        assert_eq!(
            route_run(&tabs, None, Some("1.2.3.4:2203"), false),
            RunRoute::Dial
        );
        // 裸 IP 在两端口都已打开时返回 Ambiguous
        assert!(matches!(
            route_run(&tabs, None, Some("1.2.3.4"), false),
            RunRoute::Ambiguous(ids) if ids.len() == 2
        ));
    }
}
