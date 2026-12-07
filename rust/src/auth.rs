use axum::http::{HeaderMap, HeaderValue, header};

#[derive(Debug)]
pub enum AuthError {
    Forbidden(&'static str),
    Unauthorized(&'static str),
}

impl AuthError {
    pub fn message(&self) -> &'static str {
        match self {
            Self::Forbidden(message) | Self::Unauthorized(message) => message,
        }
    }

    pub fn status_code(&self) -> u16 {
        match self {
            Self::Forbidden(_) => 403,
            Self::Unauthorized(_) => 401,
        }
    }
}

pub fn authorize(headers: &HeaderMap, query: Option<&str>, token: &str) -> Result<(), AuthError> {
    if !host_is_local(headers) {
        return Err(AuthError::Forbidden("仅允许本机访问"));
    }
    if !origin_ok(headers) {
        return Err(AuthError::Forbidden("拒绝跨站来源"));
    }
    if !token_matches(headers, query, token) {
        return Err(AuthError::Unauthorized("未授权的本地访问令牌"));
    }
    Ok(())
}

pub fn token_matches(headers: &HeaderMap, query: Option<&str>, token: &str) -> bool {
    if header_eq(headers, "x-tianshell-token", token) {
        return true;
    }
    if let Some(value) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) {
        if let Some(rest) = value.strip_prefix("Bearer ") {
            if constant_time_eq(rest.trim().as_bytes(), token.as_bytes()) {
                return true;
            }
        }
    }
    query_param(query, "token")
        .as_deref()
        .is_some_and(|candidate| constant_time_eq(candidate.as_bytes(), token.as_bytes()))
}

pub fn host_is_local(headers: &HeaderMap) -> bool {
    let Some(value) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    is_local_authority(value.trim())
}

pub fn origin_ok(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) else {
        return true;
    };
    let origin = origin.trim();
    let Some(authority) = origin.strip_prefix("http://").or_else(|| origin.strip_prefix("https://")) else {
        return false;
    };
    is_local_authority(authority)
}

/// 严格校验 host[:port] 是否为本机回环地址，防止 DNS Rebinding 与前缀域名仿冒。
fn is_local_authority(authority: &str) -> bool {
    if authority.is_empty()
        || authority.contains('@')
        || authority.contains('/')
        || authority.contains('?')
        || authority.contains('#')
        || authority.chars().any(char::is_whitespace)
    {
        return false;
    }
    if let Some(rest) = authority.strip_prefix('[') {
        let Some((host, suffix)) = rest.split_once(']') else {
            return false;
        };
        if host != "::1" {
            return false;
        }
        return valid_optional_port(suffix);
    }
    let (host, suffix) = match authority.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (authority, None),
    };
    let local_host = host.eq_ignore_ascii_case("127.0.0.1") || host.eq_ignore_ascii_case("localhost");
    local_host && suffix.is_none_or(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
}

fn valid_optional_port(suffix: &str) -> bool {
    suffix.is_empty()
        || suffix
            .strip_prefix(':')
            .is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
}

/// 常量时间字节比对，降低本地令牌校验的时序侧信道风险。
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let max_len = a.len().max(b.len());
    let mut diff = a.len() ^ b.len();
    for i in 0..max_len {
        let lhs = *a.get(i).unwrap_or(&0);
        let rhs = *b.get(i).unwrap_or(&0);
        diff |= usize::from(lhs ^ rhs);
    }
    diff == 0
}

fn header_eq(headers: &HeaderMap, name: &str, expected: &str) -> bool {
    headers
        .get(name)
        .and_then(|value: &HeaderValue| value.to_str().ok())
        .is_some_and(|actual| constant_time_eq(actual.as_bytes(), expected.as_bytes()))
}

pub fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    let query = query?;
    for pair in query.split('&') {
        let mut parts = pair.splitn(2, '=');
        let name = parts.next().unwrap_or("");
        if name == key {
            let raw = parts.next().unwrap_or("");
            return Some(percent_decode(raw));
        }
    }
    None
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(value) = u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""), 16) {
                out.push(value);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn host_check_requires_strict_local_host_and_rejects_missing_or_spoofed() {
        let empty = HeaderMap::new();
        assert!(!host_is_local(&empty), "missing Host header must be rejected");

        let mut ipv6 = HeaderMap::new();
        ipv6.insert(header::HOST, HeaderValue::from_static("[::1]:8080"));
        assert!(host_is_local(&ipv6), "IPv6 loopback with port must be allowed");

        let mut spoofed = HeaderMap::new();
        spoofed.insert(header::HOST, HeaderValue::from_static("127.0.0.1@evil.com"));
        assert!(!host_is_local(&spoofed), "userinfo spoofed Host must be rejected");
    }

    #[test]
    fn origin_check_rejects_null_and_prefix_spoofed_origins() {
        let mut null_origin = HeaderMap::new();
        null_origin.insert(header::ORIGIN, HeaderValue::from_static("null"));
        assert!(!origin_ok(&null_origin), "Origin: null must be rejected");

        let mut evil = HeaderMap::new();
        evil.insert(header::ORIGIN, HeaderValue::from_static("http://localhost.evil.com"));
        assert!(!origin_ok(&evil), "prefix-spoofed localhost origin must be rejected");

        let mut evil_port = HeaderMap::new();
        evil_port.insert(header::ORIGIN, HeaderValue::from_static("http://127.0.0.1.evil.com:8080"));
        assert!(!origin_ok(&evil_port), "prefix-spoofed IP origin must be rejected");

        let mut ok_local = HeaderMap::new();
        ok_local.insert(header::ORIGIN, HeaderValue::from_static("http://127.0.0.1:8080"));
        assert!(origin_ok(&ok_local));

        let mut ok_ipv6 = HeaderMap::new();
        ok_ipv6.insert(header::ORIGIN, HeaderValue::from_static("http://[::1]:8080"));
        assert!(origin_ok(&ok_ipv6));
    }
}
