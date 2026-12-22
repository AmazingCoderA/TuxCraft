//! Modpack / mod providers: Modrinth (keyless) and CurseForge (official API with a free
//! `x-api-key`), plus shared mirror fallbacks for file CDNs.

use crate::modrinth::{ModHit, PackEvent, PackHit, PackInfo};
use crate::net;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::Path;

const CF_API: &str = "https://api.curseforge.com/v1";
const UA: (&str, &str) = ("User-Agent", "TuxCraft/0.1 (Minecraft launcher)");

fn cf_headers<'a>(key: &'a str) -> Vec<(&'a str, &'a str)> {
    vec![UA, ("Accept", "application/json"), ("x-api-key", key)]
}

fn require_key(key: &str) -> Result<&str, String> {
    let k = key.trim();
    if k.is_empty() {
        Err("CurseForge нужен бесплатный API-ключ: получи его на console.curseforge.com и вставь в Настройках → Сеть".into())
    } else {
        Ok(k)
    }
}

fn loader_to_cf(loader: &str) -> Option<u32> {
    match loader.to_lowercase().as_str() {
        "forge" => Some(1),
        "fabric" => Some(4),
        "quilt" => Some(5),
        "neoforge" => Some(6),
        _ => None,
    }
}

fn cf_to_loader(name: &str) -> &'static str {
    match name.to_lowercase().as_str() {
        "forge" => "forge",
        "fabric" => "fabric",
        "quilt" => "quilt",
        "neoforge" => "neoforge",
        _ => "",
    }
}

fn capital(name: &str) -> String {
    let mut chars = name.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

// ---------------------------------------------------------------------------
// Unified search
// ---------------------------------------------------------------------------

pub fn search_packs(
    source: &str,
    query: &str,
    mc: &str,
    loader: &str,
    cf_key: &str,
) -> Result<Vec<PackHit>, String> {
    if source == "curseforge" {
        search_cf_packs(query, mc, loader, cf_key)
    } else {
        crate::modrinth::search_packs(query, mc, loader, 24)
    }
}

pub fn search_mods(
    source: &str,
    query: &str,
    loader: &str,
    mc: &str,
    cf_key: &str,
) -> Result<Vec<ModHit>, String> {
    if source == "curseforge" {
        search_cf_mods(query, loader, mc, cf_key)
    } else {
        crate::modrinth::search_mods(query, loader, mc, 20)
    }
}

// ---------------------------------------------------------------------------
// CurseForge
// ---------------------------------------------------------------------------

fn search_cf_packs(query: &str, mc: &str, loader: &str, cf_key: &str) -> Result<Vec<PackHit>, String> {
    let key = require_key(cf_key)?;
    let mut url = format!(
        "{CF_API}/mods/search?gameId=432&classId=4471&searchFilter={}&sortField=2&sortOrder=desc&pageSize=24",
        net::urlencode(query)
    );
    if !mc.is_empty() {
        url.push_str(&format!("&gameVersion={}", net::urlencode(mc)));
    }
    if let Some(l) = loader_to_cf(loader) {
        url.push_str(&format!("&modLoaderType={l}"));
    }
    let headers = cf_headers(key);
    let json = net::json_with(&url, &headers)?;
    let data = json["data"].as_array().cloned().unwrap_or_default();
    Ok(data.iter().filter_map(map_cf_pack).collect())
}

fn map_cf_pack(m: &Value) -> Option<PackHit> {
    let id = m["id"].as_u64()?;
    let files = m["latestFiles"].as_array().cloned().unwrap_or_default();
    let best = files
        .iter()
        .filter(|f| f["releaseType"].as_u64() == Some(1))
        .max_by_key(|f| f["fileDate"].as_str().unwrap_or(""))
        .or_else(|| files.iter().max_by_key(|f| f["fileDate"].as_str().unwrap_or("")))?;
    let gv: Vec<String> = best["gameVersions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str().map(String::from))
        .collect();
    let mc = gv
        .iter()
        .find(|v| {
            v.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false)
                && v.contains('.')
                && !v.contains(' ')
        })
        .cloned()
        .unwrap_or_default();
    let loader = gv
        .iter()
        .find_map(|v| {
            let l = cf_to_loader(v);
            (!l.is_empty()).then(|| l.to_string())
        })
        .unwrap_or_default();
    let icon = m["logo"]["thumbnailUrl"]
        .as_str()
        .or_else(|| m["logo"]["url"].as_str())
        .map(String::from);
    let file_id = best["id"]
        .as_u64()
        .or_else(|| best["id"].as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0);
    let mut extra = format!("MC {}", if mc.is_empty() { "?" } else { &mc });
    if !loader.is_empty() {
        extra.push_str(&format!(" · {}", capital(&loader)));
    }
    Some(PackHit {
        id: id.to_string(),
        slug: m["slug"].as_str().unwrap_or_default().to_string(),
        title: m["name"].as_str()?.to_string(),
        description: m["summary"].as_str().unwrap_or_default().to_string(),
        icon_url: icon,
        downloads: m["downloadCount"].as_u64().unwrap_or(0),
        follows: 0,
        categories: m["categories"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|c| c["name"].as_str().map(String::from))
            .collect(),
        source: "curseforge".into(),
        author: m["authors"][0]["name"].as_str().unwrap_or_default().to_string(),
        extra,
        ref_id: file_id.to_string(),
        ref_name: best["fileName"].as_str().unwrap_or_default().to_string(),
        mc,
        loader,
        loader_version: String::new(),
    })
}

fn split_loader_id(raw: &str) -> (String, String) {
    // e.g. "forge-47.2.0", "neoforge-20.4.237", "fabric-0.15.11", "quilt-0.20.0"
    let lower = raw.to_lowercase();
    for kind in ["neoforge", "forge", "fabric", "quilt"] {
        if let Some(rest) = lower.strip_prefix(&format!("{kind}-")) {
            return (kind.to_string(), rest.to_string());
        }
    }
    (String::new(), String::new())
}

/// Download a CurseForge file, trying the resolved URL and the public CDN hosts in turn.
fn download_cf_file(url: Option<&str>, file_id: u64, file_name: &str) -> Result<Vec<u8>, String> {
    let path = format!("{}/{}/{}", file_id / 1000, file_id % 1000, net::urlencode(file_name));
    let mut candidates: Vec<String> = Vec::new();
    if let Some(u) = url {
        if !u.is_empty() {
            candidates.push(u.to_string());
            if u.contains("edge.forgecdn.net") {
                candidates.push(u.replace("edge.forgecdn.net", "mediafilez.forgecdn.net"));
            } else if u.contains("mediafilez.forgecdn.net") {
                candidates.push(u.replace("mediafilez.forgecdn.net", "edge.forgecdn.net"));
            }
        }
    }
    if file_id > 0 {
        candidates.push(format!("https://edge.forgecdn.net/files/{path}"));
        candidates.push(format!("https://mediafilez.forgecdn.net/files/{path}"));
        candidates.push(format!("https://media.forgecdn.net/files/{path}"));
    }
    let mut last = String::from("no download url");
    for candidate in &candidates {
        match net::fetch(candidate) {
            Ok(bytes) if !bytes.is_empty() => return Ok(bytes),
            Ok(_) => last = format!("{candidate}: empty body"),
            Err(e) => last = e,
        }
    }
    Err(format!(
        "Не удалось скачать {file_name} с CurseForge (CDN недоступен): {last}"
    ))
}

fn cf_file_info(project: &str, file_id: u64, headers: &[(&str, &str)]) -> Result<Value, String> {
    let json = net::json_with(&format!("{CF_API}/mods/{project}/files/{file_id}"), headers)?;
    let data = json["data"].clone();
    if data.is_null() {
        return Err("CurseForge: файл не найден".into());
    }
    Ok(data)
}

fn sha1_from_info(info: &Value) -> String {
    info["hashes"]["sha1"]
        .as_str()
        .or_else(|| {
            info["hashes"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|h| h["algo"].as_u64() == Some(1))
                .and_then(|h| h["value"].as_str())
        })
        .unwrap_or_default()
        .to_string()
}

fn install_one_cf_file(
    project: &str,
    file_id: u64,
    file_name: &str,
    dest_dir: &Path,
    headers: &[(&str, &str)],
) -> Result<String, String> {
    let info = cf_file_info(project, file_id, headers)?;
    let name = info["fileName"].as_str().unwrap_or(file_name).to_string();
    let sha1 = sha1_from_info(&info);
    let download_url = info["downloadUrl"].as_str().map(String::from);
    fs::create_dir_all(dest_dir).map_err(|e| e.to_string())?;
    let dest = dest_dir.join(&name);
    if dest.is_file() && !sha1.is_empty() {
        if net::sha1_file(&dest).as_deref() == Some(sha1.as_str()) {
            return Ok(name);
        }
    }
    let bytes = download_cf_file(download_url.as_deref(), file_id, &name)?;
    if !sha1.is_empty() && !net::sha1_hex(&bytes).eq_ignore_ascii_case(&sha1) {
        return Err(format!("{name}: SHA-1 mismatch"));
    }
    net::write_file(&dest, &bytes)?;
    Ok(name)
}

/// Install a CurseForge modpack zip (manifest.json + overrides + mods) into `dir`.
pub fn install_cf_pack(
    project: &str,
    ref_id: &str,
    dir: &Path,
    cf_key: &str,
    progress: &dyn Fn(PackEvent),
) -> Result<PackInfo, String> {
    let key = require_key(cf_key)?;
    let headers = cf_headers(key);
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    progress(PackEvent {
        kind: "started".into(),
        done: 0,
        total: 0,
        message: "Resolving CurseForge pack".into(),
    });

    let (file_id, file_name, mut download_url) = if !ref_id.is_empty() && ref_id != "0" {
        let id: u64 = ref_id.parse().map_err(|_| "bad file id")?;
        let info = cf_file_info(project, id, &headers)?;
        (
            id,
            info["fileName"].as_str().unwrap_or("pack.zip").to_string(),
            info["downloadUrl"].as_str().map(String::from),
        )
    } else {
        let json = net::json_with(
            &format!("{CF_API}/mods/{project}/files?pageSize=1&index=0"),
            &headers,
        )?;
        let f = &json["data"][0];
        let id = f["id"]
            .as_u64()
            .or_else(|| f["id"].as_str().and_then(|s| s.parse().ok()))
            .ok_or("CurseForge pack has no files")?;
        (
            id,
            f["fileName"].as_str().unwrap_or("pack.zip").to_string(),
            f["downloadUrl"].as_str().map(String::from),
        )
    };
    if download_url.is_none() {
        if let Ok(j) = net::json_with(
            &format!("{CF_API}/mods/{project}/files/{file_id}/download-url"),
            &headers,
        ) {
            download_url = j["data"].as_str().map(String::from);
        }
    }
    progress(PackEvent {
        kind: "started".into(),
        done: 0,
        total: 0,
        message: "Downloading pack archive".into(),
    });
    let bytes = download_cf_file(download_url.as_deref(), file_id, &file_name)?;
    let temp = crate::data_dir().join("cache").join("cf-pack.zip");
    net::write_file(&temp, &bytes)?;
    let file = fs::File::open(&temp).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("pack archive: {e}"))?;
    let mut manifest_text = String::new();
    zip.by_name("manifest.json")
        .map_err(|_| "This archive has no manifest.json — is it a CurseForge modpack?".to_string())?
        .read_to_string(&mut manifest_text)
        .map_err(|e| e.to_string())?;
    let manifest: Value = serde_json::from_str(&manifest_text).map_err(|e| e.to_string())?;

    let mc = manifest["minecraft"]["version"]
        .as_str()
        .unwrap_or("1.20.1")
        .to_string();
    let loader_raw = manifest["minecraft"]["modLoaders"][0]["id"]
        .as_str()
        .unwrap_or("");
    let (loader, loader_version) = split_loader_id(loader_raw);
    let overrides_dir = manifest["overrides"].as_str().unwrap_or("overrides").to_string();
    let files = manifest["files"].as_array().cloned().unwrap_or_default();
    let total = files.len();
    let mut done = 0usize;
    let mut failures = 0usize;
    let mods_dir = dir.join("mods");

    // Batch-resolve file names + hashes.
    let mut infos: HashMap<u64, Value> = HashMap::new();
    let ids: Vec<u64> = files
        .iter()
        .filter(|f| f["required"].as_bool() != Some(false))
        .filter_map(|f| {
            f["fileID"]
                .as_u64()
                .or_else(|| f["fileID"].as_str().and_then(|s| s.parse().ok()))
        })
        .collect();
    for chunk in ids.chunks(100) {
        let body = json!({ "fileIds": chunk }).to_string();
        if let Ok(resp) = net::post_json_with(&format!("{CF_API}/mods/files"), &headers, &body) {
            for item in resp["data"].as_array().into_iter().flatten() {
                if let Some(id) = item["id"]
                    .as_u64()
                    .or_else(|| item["id"].as_str().and_then(|s| s.parse().ok()))
                {
                    infos.insert(id, item.clone());
                }
            }
        }
    }

    for f in &files {
        if f["required"].as_bool() == Some(false) {
            continue;
        }
        let Some(file_id) = f["fileID"]
            .as_u64()
            .or_else(|| f["fileID"].as_str().and_then(|s| s.parse().ok()))
        else {
            continue;
        };
        let project = f["projectID"]
            .as_u64()
            .map(|v| v.to_string())
            .or_else(|| f["projectID"].as_str().map(String::from))
            .unwrap_or_default();
        let info = infos
            .get(&file_id)
            .cloned()
            .or_else(|| cf_file_info(&project, file_id, &headers).ok())
            .unwrap_or(Value::Null);
        let file_name = info["fileName"].as_str().unwrap_or("mod.jar").to_string();
        let dest = mods_dir.join(&file_name);
        let sha1 = sha1_from_info(&info);
        if dest.is_file() && !sha1.is_empty() && net::sha1_file(&dest).as_deref() == Some(sha1.as_str()) {
            done += 1;
            continue;
        }
        let download_url = info["downloadUrl"].as_str().map(String::from);
        match download_cf_file(download_url.as_deref(), file_id, &file_name) {
            Ok(data) => {
                if !sha1.is_empty() && !net::sha1_hex(&data).eq_ignore_ascii_case(&sha1) {
                    failures += 1;
                    progress(PackEvent {
                        kind: "warning".into(),
                        done,
                        total,
                        message: format!("hash mismatch: {file_name}"),
                    });
                } else {
                    let _ = fs::create_dir_all(&mods_dir);
                    if net::write_file(&dest, &data).is_err() {
                        failures += 1;
                    }
                }
            }
            Err(e) => {
                failures += 1;
                progress(PackEvent {
                    kind: "warning".into(),
                    done,
                    total,
                    message: format!("{file_name}: {e}"),
                });
            }
        }
        done += 1;
        if done % 3 == 0 || done == total {
            progress(PackEvent {
                kind: "progress".into(),
                done,
                total,
                message: file_name,
            });
        }
    }

    crate::modrinth::extract_folder(&mut zip, &overrides_dir, dir)?;
    let _ = fs::remove_file(&temp);
    let name = manifest["name"].as_str().unwrap_or("Modpack").to_string();
    let version = manifest["version"].as_str().unwrap_or("").to_string();
    progress(PackEvent {
        kind: "done".into(),
        done: total,
        total,
        message: if failures > 0 {
            format!("Installed with {failures} warnings")
        } else {
            "Installed".into()
        },
    });
    Ok(PackInfo {
        name,
        version,
        mc,
        loader,
        loader_version,
    })
}

fn map_cf_mod(m: &Value) -> Option<ModHit> {
    let id = m["id"].as_u64()?;
    let mut ref_id = String::new();
    let mut ref_name = String::new();
    if let Some(f) = m["latestFiles"].as_array().and_then(|a| a.first()) {
        ref_id = f["id"]
            .as_u64()
            .or_else(|| f["id"].as_str().and_then(|s| s.parse().ok()))
            .map(|v| v.to_string())
            .unwrap_or_default();
        ref_name = f["fileName"].as_str().unwrap_or_default().to_string();
    }
    Some(ModHit {
        id: id.to_string(),
        title: m["name"].as_str()?.to_string(),
        description: m["summary"].as_str().unwrap_or_default().to_string(),
        icon_url: m["logo"]["thumbnailUrl"]
            .as_str()
            .or_else(|| m["logo"]["url"].as_str())
            .map(String::from),
        downloads: m["downloadCount"].as_u64().unwrap_or(0),
        author: m["authors"][0]["name"].as_str().unwrap_or_default().to_string(),
        source: "curseforge".into(),
        ref_id,
        ref_name,
    })
}

fn search_cf_mods(query: &str, loader: &str, mc: &str, cf_key: &str) -> Result<Vec<ModHit>, String> {
    let key = require_key(cf_key)?;
    let mut url = format!(
        "{CF_API}/mods/search?gameId=432&classId=6&searchFilter={}&sortField=2&sortOrder=desc&pageSize=20",
        net::urlencode(query)
    );
    if !mc.is_empty() {
        url.push_str(&format!("&gameVersion={}", net::urlencode(mc)));
    }
    if let Some(l) = loader_to_cf(loader) {
        url.push_str(&format!("&modLoaderType={l}"));
    }
    let headers = cf_headers(key);
    let json = net::json_with(&url, &headers)?;
    let data = json["data"].as_array().cloned().unwrap_or_default();
    Ok(data.iter().filter_map(map_cf_mod).collect())
}

/// Install a mod from the chosen source into an existing instance's `mods/` folder.
pub fn install_mod(
    source: &str,
    project: &str,
    ref_id: &str,
    loader: &str,
    mc: &str,
    mods_dir: &Path,
    cf_key: &str,
) -> Result<String, String> {
    if source == "curseforge" {
        let key = require_key(cf_key)?;
        let headers = cf_headers(key);
        let file_id: u64 = if ref_id.is_empty() || ref_id == "0" {
            let mut url = format!("{CF_API}/mods/{project}/files?pageSize=1&index=0");
            if !mc.is_empty() {
                url.push_str(&format!("&gameVersion={}", net::urlencode(mc)));
            }
            if let Some(l) = loader_to_cf(loader) {
                url.push_str(&format!("&modLoaderType={l}"));
            }
            let json = net::json_with(&url, &headers)?;
            let f = &json["data"][0];
            f["id"]
                .as_u64()
                .or_else(|| f["id"].as_str().and_then(|s| s.parse().ok()))
                .ok_or_else(|| format!("No CurseForge file for {loader} / {mc}"))?
        } else {
            ref_id.parse().map_err(|_| "bad file id")?
        };
        install_one_cf_file(project, file_id, "", mods_dir, &headers)
    } else {
        crate::modrinth::install_modrinth_mod(project, loader, mc, mods_dir)
    }
}

/// Download a pack archive from an arbitrary URL (used by the CurseForge installer fallback).
#[allow(dead_code)]
pub fn fetch_mirrored(url: &str) -> Result<Vec<u8>, String> {
    if url.contains("forgecdn.net") {
        let alt = if url.contains("edge.forgecdn.net") {
            url.replace("edge.forgecdn.net", "mediafilez.forgecdn.net")
        } else {
            url.replace("mediafilez.forgecdn.net", "edge.forgecdn.net")
        };
        return net::fetch(url).or_else(|_| net::fetch(&alt));
    }
    net::fetch(url)
}
