//! Network, hashing and atomic-file helpers.
//!
//! Adapted from Horizon Offline Launcher (MIT, (c) 2026 Ludovic Marie and Horizon
//! contributors, (c) 2026 gerdaroot) for TuxCraft.

use sha1::{Digest, Sha1};
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

pub type Fetch<'a> = &'a (dyn Fn(&str) -> Result<Vec<u8>, String> + Sync);

static PROXY: Mutex<Option<String>> = Mutex::new(None);

/// The proxy every request goes through (http:// or socks5://), or none.
pub fn set_proxy(spec: Option<String>) {
    let clean = spec
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    *PROXY.lock().unwrap_or_else(|e| e.into_inner()) = clean;
}

pub fn agent() -> ureq::Agent {
    let mut b = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(120))
        .user_agent("TuxCraft/0.1 (Minecraft launcher)");
    let held = PROXY.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some(spec) = held {
        match ureq::Proxy::new(&spec) {
            Ok(p) => b = b.proxy(p),
            Err(e) => eprintln!("[tuxcraft] bad proxy {spec}: {e}"),
        }
    }
    b.build()
}

fn fetch_once(url: &str) -> Result<Vec<u8>, String> {
    let resp = agent().get(url).call().map_err(|e| format!("{url}: {e}"))?;
    let mut body = Vec::new();
    resp.into_reader()
        .read_to_end(&mut body)
        .map_err(|e| format!("{url}: {e}"))?;
    Ok(body)
}

/// GET a URL into memory. CDNs occasionally drop a TLS connection mid-handshake (rustls then
/// reports "peer closed connection without sending TLS close_notify"); a fresh attempt on a
/// new connection almost always succeeds, so transient errors are retried a few times.
pub fn fetch(url: &str) -> Result<Vec<u8>, String> {
    let mut last = String::new();
    for attempt in 0..5 {
        match fetch_once(url) {
            Ok(body) => return Ok(body),
            Err(e) => {
                last = e;
                if attempt < 4 {
                    std::thread::sleep(Duration::from_millis(150 * (attempt as u64 + 1)));
                }
            }
        }
    }
    Err(last)
}

/// GET with extra headers; returns (status, body) for any HTTP status (non-2xx included).
fn request_once(url: &str, headers: &[(&str, &str)]) -> Result<(u16, Vec<u8>), String> {
    let mut req = agent().get(url);
    for (k, v) in headers {
        req = req.set(k, v);
    }
    match req.call() {
        Ok(resp) => {
            let status = resp.status();
            let mut body = Vec::new();
            resp.into_reader()
                .read_to_end(&mut body)
                .map_err(|e| format!("{url}: {e}"))?;
            Ok((status, body))
        }
        Err(ureq::Error::Status(code, resp)) => {
            let mut body = Vec::new();
            let _ = resp.into_reader().read_to_end(&mut body);
            Ok((code, body))
        }
        Err(e) => Err(format!("{url}: {e}")),
    }
}

/// Like [`fetch`], but with headers and without hiding HTTP error statuses.
pub fn request_with(url: &str, headers: &[(&str, &str)]) -> Result<(u16, Vec<u8>), String> {
    let mut last = String::new();
    for attempt in 0..5 {
        match request_once(url, headers) {
            Ok(result) => return Ok(result),
            Err(e) => {
                last = e;
                if attempt < 4 {
                    std::thread::sleep(Duration::from_millis(200 * (attempt as u64 + 1)));
                }
            }
        }
    }
    Err(last)
}

/// Fetch bytes with headers, failing on non-2xx.
pub fn fetch_with(url: &str, headers: &[(&str, &str)]) -> Result<Vec<u8>, String> {
    let (status, body) = request_with(url, headers)?;
    if status >= 400 {
        let text = String::from_utf8_lossy(&body[..body.len().min(400)]);
        return Err(format!("HTTP {status} from {url}: {text}"));
    }
    Ok(body)
}

/// Fetch JSON with headers, failing on non-2xx.
pub fn json_with(url: &str, headers: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let body = fetch_with(url, headers)?;
    serde_json::from_slice(&body).map_err(|e| format!("{url}: {e}"))
}

/// POST a JSON body with headers and parse a JSON answer (retries transport errors).
pub fn post_json_with(
    url: &str,
    headers: &[(&str, &str)],
    body: &str,
) -> Result<serde_json::Value, String> {
    let mut last = String::new();
    for attempt in 0..5 {
        let mut req = agent()
            .post(url)
            .set("Content-Type", "application/json")
            .set("Accept", "application/json");
        for (k, v) in headers {
            req = req.set(k, v);
        }
        match req.send_string(body) {
            Ok(resp) => {
                let text = resp.into_string().map_err(|e| e.to_string())?;
                return serde_json::from_str(&text).map_err(|e| format!("{url}: {e}"));
            }
            Err(ureq::Error::Status(code, resp)) => {
                let text = resp.into_string().unwrap_or_default();
                return Err(format!("HTTP {code} from {url}: {}", &text[..text.len().min(300)]));
            }
            Err(e) => {
                last = format!("{url}: {e}");
                if attempt < 4 {
                    std::thread::sleep(Duration::from_millis(200 * (attempt as u64 + 1)));
                }
            }
        }
    }
    Err(last)
}

pub fn fetch_text(url: &str) -> Result<String, String> {
    let body = fetch(url)?;
    String::from_utf8(body).map_err(|e| format!("{url}: {e}"))
}

/// Percent-encode a query component.
pub fn urlencode(input: &str) -> String {
    let mut out = String::new();
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// POST a body; returns (status, text). Non-2xx is not an error here because OAuth
/// endpoints answer 400 with a useful JSON body.
pub fn post(url: &str, content_type: &str, body: &str) -> Result<(u16, String), String> {
    match agent()
        .post(url)
        .set("Content-Type", content_type)
        .send_string(body)
    {
        Ok(resp) => {
            let status = resp.status();
            let mut text = String::new();
            resp.into_reader()
                .read_to_string(&mut text)
                .map_err(|e| format!("{url}: {e}"))?;
            Ok((status, text))
        }
        Err(ureq::Error::Status(code, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            Ok((code, text))
        }
        Err(e) => Err(format!("{url}: {e}")),
    }
}

pub fn sha1_hex(data: &[u8]) -> String {
    Sha1::digest(data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub fn md5_hex(data: &[u8]) -> String {
    format!("{:x}", md5::compute(data))
}

pub fn md5_file(path: &Path) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let mut ctx = md5::Context::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        match file.read(&mut buffer).ok()? {
            0 => break,
            n => ctx.consume(&buffer[..n]),
        }
    }
    Some(format!("{:x}", ctx.compute()))
}

pub fn sha1_file(path: &Path) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let mut hash = Sha1::new();
    let mut buffer = vec![0; 1 << 20];
    loop {
        match file.read(&mut buffer).ok()? {
            0 => break,
            n => hash.update(&buffer[..n]),
        }
    }
    Some(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// A download checked against its sha1; the error says how it differs.
pub fn fetch_checked(fetch: Fetch, url: &str, sha1: &str) -> Result<Vec<u8>, String> {
    let body = fetch(url)?;
    match sha1_hex(&body) {
        actual if actual == sha1 => Ok(body),
        actual => Err(format!("is not the one TuxCraft expects (sha1 {actual})")),
    }
}

/// Writes a file whole: a partial one never takes its place.
pub fn write_file(path: &Path, data: &[u8]) -> Result<(), String> {
    let error = |e: std::io::Error| format!("{}: {e}", path.display());
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(error)?;
    }
    let partial = path.with_file_name(format!(
        "{}.partial",
        path.file_name().unwrap_or_default().to_string_lossy()
    ));
    fs::write(&partial, data)
        .and_then(|_| fs::rename(&partial, path))
        .map_err(error)
}
