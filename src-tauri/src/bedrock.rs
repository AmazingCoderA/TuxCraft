//! Minecraft Bedrock (Windows) version catalog and download.
//!
//! GDK versions come from the community `minecraft-windows-gdk-version-db` (direct Microsoft
//! Xbox Live CDN `.msixvc` links + MD5); legacy UWP versions come from the raythnetwork DB and
//! their real link is resolved live from Microsoft's FE3 Windows Update service.
//!
//! Catalog/DB ideas adapted from Riyoway/BedrockDownloader (MIT).

use crate::net;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const GITHUB_URL: &str = "https://raw.githubusercontent.com/LiteLDev/minecraft-windows-gdk-version-db/refs/heads/main/historical_versions.json";
const PROXY_URL: &str = "https://github.bibk.top/LiteLDev/minecraft-windows-gdk-version-db/raw/refs/heads/main/historical_versions.json";
const UWP_DB_URL: &str = "https://www.raythnetwork.co.uk/versions.php?type=json";
const UWP_TXT_DB_URL: &str = "https://www.raythnetwork.co.uk/versions.php?type=txt";

const FE3_URL: &str = "https://fe3.delivery.mp.microsoft.com/ClientWebService/client.asmx/secured";
const DEVICE_ATTRIBUTES: &str = "E:BranchReadinessLevel=CBB&amp;OSArchitecture=AMD64&amp;App=WU&amp;InstallationType=Client&amp;AppVer=10.0.17134.471&amp;OSVersion=10.0.17134.472&amp;DeviceFamily=Windows.Desktop";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionItem {
    pub version: String,
    pub short: String,
    pub kind: String,
    #[serde(rename = "packageType")]
    pub package_type: String,
    pub urls: Vec<String>,
    #[serde(rename = "updateId")]
    pub update_id: Option<String>,
    pub timestamp: Option<i64>,
    pub md5: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct VersionCatalog {
    pub items: Vec<VersionItem>,
    pub source: String,
}

#[derive(Debug, Deserialize)]
struct RawEntry {
    version: String,
    #[serde(default)]
    urls: Option<Vec<String>>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    timestamp: Option<i64>,
    #[serde(default)]
    md5: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawDb {
    #[serde(default, rename = "previewVersions")]
    preview: Vec<RawEntry>,
    #[serde(default, rename = "releaseVersions")]
    release: Vec<RawEntry>,
}

fn normalize_urls(entry: &RawEntry) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    if let Some(list) = &entry.urls {
        for u in list {
            let t = u.trim().trim_matches('`').to_string();
            if !t.is_empty() {
                out.push(t);
            }
        }
    }
    if out.is_empty() {
        if let Some(u) = &entry.url {
            let t = u.trim().trim_matches('`').to_string();
            if !t.is_empty() {
                out.push(t);
            }
        }
    }
    out
}

fn map_entry(entry: RawEntry, kind: &str) -> VersionItem {
    let prefix = format!("{kind} ");
    let short = entry
        .version
        .strip_prefix(&prefix)
        .unwrap_or(&entry.version)
        .trim()
        .to_string();
    let urls = normalize_urls(&entry);
    VersionItem {
        version: entry.version.clone(),
        short,
        kind: kind.to_string(),
        package_type: "GDK".to_string(),
        urls,
        update_id: None,
        timestamp: entry.timestamp,
        md5: entry.md5,
    }
}

pub fn fetch_catalog() -> Result<VersionCatalog, String> {
    let (gdk, gdk_src) = match fetch_gdk() {
        Ok(v) => v,
        Err(e) => (Vec::new(), format!("GDK failed: {e}")),
    };
    let uwp = fetch_uwp().unwrap_or_default();
    let mut items = gdk;
    items.extend(uwp);
    if items.is_empty() {
        return Err(gdk_src);
    }
    items.sort_by(|a, b| {
        let pa = u8::from(a.package_type != "GDK");
        let pb = u8::from(b.package_type != "GDK");
        pa.cmp(&pb)
            .then_with(|| b.timestamp.unwrap_or(0).cmp(&a.timestamp.unwrap_or(0)))
            .then_with(|| cmp_version_desc(&a.short, &b.short))
    });
    Ok(VersionCatalog {
        items,
        source: gdk_src,
    })
}

fn fetch_gdk() -> Result<(Vec<VersionItem>, String), String> {
    let mut last_err = String::from("no mirrors tried");
    for url in [GITHUB_URL, PROXY_URL] {
        for _ in 0..2 {
            match net::fetch_text(url) {
                Ok(body) => match serde_json::from_str::<RawDb>(&body) {
                    Ok(db) => {
                        let mut items = Vec::new();
                        for e in db.preview {
                            items.push(map_entry(e, "Preview"));
                        }
                        for e in db.release {
                            items.push(map_entry(e, "Release"));
                        }
                        if items.is_empty() {
                            last_err = format!("{url}: empty catalog");
                            continue;
                        }
                        return Ok((items, url.to_string()));
                    }
                    Err(e) => last_err = format!("decode {url}: {e}"),
                },
                Err(e) => last_err = format!("{url}: {e}"),
            }
        }
    }
    Err(last_err)
}

struct UwpRow {
    kind: String,
    short: String,
    update_id: String,
    arch: String,
}

fn parse_txt_db(text: &str) -> Vec<UwpRow> {
    let mut out = Vec::new();
    let mut current = "Release";
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        match line {
            "Releases" => {
                current = "Release";
                continue;
            }
            "Beta" => {
                current = "Beta";
                continue;
            }
            "Preview" => {
                current = "Preview";
                continue;
            }
            _ => {}
        }
        if current == "Beta" {
            continue;
        }
        let mut parts = line.split(' ');
        let (Some(uid), Some(moniker)) = (parts.next(), parts.next()) else {
            continue;
        };
        if let Some((short, arch)) = version_from_moniker(moniker) {
            out.push(UwpRow {
                kind: current.to_string(),
                short,
                update_id: uid.to_string(),
                arch,
            });
        }
    }
    out
}

fn version_from_moniker(moniker: &str) -> Option<(String, String)> {
    let parts: Vec<&str> = moniker.split('_').collect();
    if parts.len() < 2 {
        return None;
    }
    let ver = parts[1];
    let arch = parts.get(2).copied().unwrap_or("x64").to_string();
    let comps: Vec<&str> = ver.split('.').collect();
    let display = if comps.len() == 4 {
        match (
            comps[0].parse::<u64>(),
            comps[1].parse::<u64>(),
            comps[2].parse::<u64>(),
        ) {
            (Ok(major), Ok(minor), Ok(raw)) => {
                format!("{}.{}.{}.{}", major, minor, raw / 100, raw % 100)
            }
            _ => ver.to_string(),
        }
    } else {
        ver.to_string()
    };
    Some((display, arch))
}

fn fetch_uwp() -> Result<Vec<VersionItem>, String> {
    let mut rows: Vec<UwpRow> = Vec::new();
    if let Ok(body) = net::fetch_text(UWP_DB_URL) {
        if let Ok(raw) = serde_json::from_str::<Vec<Vec<String>>>(&body) {
            for r in raw {
                if r.len() < 3 {
                    continue;
                }
                let kind = match r[2].trim() {
                    "0" => "Release",
                    "2" => "Preview",
                    _ => continue,
                };
                rows.push(UwpRow {
                    kind: kind.to_string(),
                    short: r[0].trim().to_string(),
                    update_id: r[1].trim().to_string(),
                    arch: r.get(3).map(|s| s.trim()).unwrap_or("x64").to_string(),
                });
            }
        }
    }
    if let Ok(text) = net::fetch_text(UWP_TXT_DB_URL) {
        rows.extend(parse_txt_db(&text));
    }
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    for r in rows {
        if r.short.is_empty() || r.update_id.is_empty() {
            continue;
        }
        if !r.arch.is_empty() && !r.arch.eq_ignore_ascii_case("x64") {
            continue;
        }
        if !seen.insert(r.update_id.clone()) {
            continue;
        }
        items.push(VersionItem {
            version: format!("{} {}", r.kind, r.short),
            short: r.short,
            kind: r.kind,
            package_type: "UWP".to_string(),
            urls: Vec::new(),
            update_id: Some(r.update_id),
            timestamp: None,
            md5: None,
        });
    }
    if items.is_empty() {
        return Err("no UWP rows".into());
    }
    Ok(items)
}

fn cmp_version_desc(a: &str, b: &str) -> std::cmp::Ordering {
    let pa: Vec<u64> = a.split('.').map(|x| x.parse().unwrap_or(0)).collect();
    let pb: Vec<u64> = b.split('.').map(|x| x.parse().unwrap_or(0)).collect();
    for i in 0..pa.len().max(pb.len()) {
        let va = pa.get(i).copied().unwrap_or(0);
        let vb = pb.get(i).copied().unwrap_or(0);
        if va != vb {
            return vb.cmp(&va);
        }
    }
    std::cmp::Ordering::Equal
}

fn decode_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
}

fn extract_urls(xml: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<Url>") {
        let after = &rest[start + 5..];
        if let Some(end) = after.find("</Url>") {
            out.push(decode_entities(&after[..end]));
            rest = &after[end + 6..];
        } else {
            break;
        }
    }
    out
}

fn build_fe3_request(update_id: &str, revision: u32) -> String {
    format!(
        r#"<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing"><s:Header><a:Action s:mustUnderstand="1">http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService/GetExtendedUpdateInfo2</a:Action><a:MessageID>urn:uuid:a68d4c75-ab85-4ca8-87db-136d281a2e28</a:MessageID><a:To s:mustUnderstand="1">{url}</a:To><o:Security s:mustUnderstand="1" xmlns:o="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"><Timestamp xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"><Created>2019-01-01T00:00:00.000Z</Created><Expires>2100-01-01T00:00:00.000Z</Expires></Timestamp><wuws:WindowsUpdateTicketsToken wsu:id="ClientMSA" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd" xmlns:wuws="http://schemas.microsoft.com/msus/2014/10/WindowsUpdateAuthorization"><TicketType Name="AAD" Version="1.0" Policy="MBI_SSL"/></wuws:WindowsUpdateTicketsToken></o:Security></s:Header><s:Body><GetExtendedUpdateInfo2 xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService"><updateIDs><UpdateIdentity><UpdateID>{id}</UpdateID><RevisionNumber>{rev}</RevisionNumber></UpdateIdentity></updateIDs><infoTypes><XmlUpdateFragmentType>FileUrl</XmlUpdateFragmentType></infoTypes><deviceAttributes>{da}</deviceAttributes></GetExtendedUpdateInfo2></s:Body></s:Envelope>"#,
        url = FE3_URL,
        id = update_id,
        rev = revision,
        da = DEVICE_ATTRIBUTES,
    )
}

/// Resolve a downloadable URL for a UWP package by its Windows Update UpdateID.
pub fn resolve_uwp_url(update_id: &str) -> Result<String, String> {
    let (status, xml) = net::post(
        FE3_URL,
        "application/soap+xml; charset=utf-8",
        &build_fe3_request(update_id, 1),
    )?;
    if status >= 400 {
        return Err(format!("FE3 HTTP {status}"));
    }
    let urls = extract_urls(&xml);
    if urls.is_empty() {
        return Err("FE3 returned no link".into());
    }
    if let Some(u) = urls
        .iter()
        .find(|u| u.contains("tlu.dl.delivery.mp.microsoft.com"))
    {
        return Ok(u.clone());
    }
    if let Some(u) = urls
        .iter()
        .find(|u| u.contains("dl.delivery.mp.microsoft.com"))
    {
        return Ok(u.clone());
    }
    Ok(urls[0].clone())
}

fn packages_dir() -> PathBuf {
    crate::data_dir().join("bedrock").join("packages")
}

#[derive(Debug, Serialize, Clone)]
pub struct DownloadEvent {
    pub kind: String,
    pub dest: String,
    pub downloaded: u64,
    pub total: u64,
    pub message: String,
}

/// Download a Bedrock build into the packages folder (resumable, MD5-checked for GDK).
/// Emits `bedrock-download` events through `emit`.
pub fn download(item: &VersionItem, emit: &dyn Fn(DownloadEvent)) -> Result<String, String> {
    let url = if let Some(first) = item.urls.first() {
        first.clone()
    } else if let Some(id) = &item.update_id {
        resolve_uwp_url(id)?
    } else {
        return Err("This build has no download link".into());
    };
    let dir = packages_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let ext = if item.package_type == "GDK" {
        "msixvc"
    } else {
        "appxbundle"
    };
    let name = format!(
        "Minecraft-{}-{}-{}.{}",
        item.kind, item.short, item.package_type, ext
    );
    let dest = dir.join(&name);
    let event = |kind: &str, downloaded: u64, total: u64, message: &str| DownloadEvent {
        kind: kind.into(),
        dest: dest.to_string_lossy().into_owned(),
        downloaded,
        total,
        message: message.into(),
    };
    if dest.is_file() {
        if let Some(md5) = &item.md5 {
            if net::md5_file(&dest).is_some_and(|h| h.eq_ignore_ascii_case(md5)) {
                emit(event("done", 1, 1, "Already downloaded"));
                return Ok(dest.to_string_lossy().into_owned());
            }
        } else if fs::metadata(&dest).map(|m| m.len() > 10_000_000).unwrap_or(false) {
            emit(event("done", 1, 1, "Already downloaded"));
            return Ok(dest.to_string_lossy().into_owned());
        }
    }
    emit(event("started", 0, 0, "Starting download"));
    let mut have = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    let agent = net::agent();
    let mut response = agent
        .get(&url)
        .set("Range", &format!("bytes={have}-"))
        .call()
        .map_err(|e| format!("download: {e}"))?;
    let status = response.status();
    if status == 206 {
        // resume
    } else {
        have = 0;
    }
    let len = response
        .header("Content-Length")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    let total = have + len;
    let partial = dest.with_extension("download");
    let mut file = if have > 0 && partial.is_file() {
        fs::OpenOptions::new().append(true).open(&partial)
    } else {
        fs::File::create(&partial)
    }
    .map_err(|e| e.to_string())?;
    let mut reader = response.into_reader();
    let mut buf = vec![0u8; 256 * 1024];
    let mut done = have;
    let mut last = std::time::Instant::now();
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        done += n as u64;
        if last.elapsed().as_millis() > 200 {
            emit(event("progress", done, total, ""));
            last = std::time::Instant::now();
        }
    }
    drop(file);
    if total > 0 && done < total {
        return Err(format!("download incomplete: {done} of {total} bytes"));
    }
    if let Some(md5) = &item.md5 {
        emit(event("verifying", done, total, "Checking MD5"));
        match net::md5_file(&partial) {
            Some(h) if h.eq_ignore_ascii_case(md5) => {}
            Some(h) => {
                let _ = fs::remove_file(&partial);
                return Err(format!("MD5 mismatch: got {h}, expected {md5}"));
            }
            None => return Err("cannot read downloaded file".into()),
        }
    }
    fs::rename(&partial, &dest).map_err(|e| e.to_string())?;
    emit(event("done", done.max(1), total.max(done).max(1), "Downloaded"));
    Ok(dest.to_string_lossy().into_owned())
}

/// Install a downloaded UWP `.appxbundle` with PowerShell Add-AppxPackage.
pub fn install_package(path: &Path) -> Result<String, String> {
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if ext == "msixvc" {
        return Err(
            "GDK .msixvc packages are encrypted; install them through the Xbox app after download"
                .into(),
        );
    }
    let script = format!(
        "Add-AppxPackage -Path '{}' -ErrorAction Stop",
        path.to_string_lossy().replace('\'', "''")
    );
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok("Installed".into())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

/// Whether Minecraft Bedrock is installed (Store/UWP or GDK).
pub fn installed() -> Option<String> {
    let out = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "(Get-AppxPackage Microsoft.MinecraftUWP,Microsoft.MinecraftWindows -ErrorAction SilentlyContinue | Select-Object -First 1 | ForEach-Object { $_.Name + ' ' + $_.Version })",
        ])
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

pub fn launch() -> Result<(), String> {
    std::process::Command::new("explorer.exe")
        .arg("minecraft://")
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
