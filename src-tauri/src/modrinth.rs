//! Modrinth: modpack/mod search and `.mrpack` installation (modrinth.index.json + overrides).

use crate::net;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PackHit {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub follows: u64,
    #[serde(default)]
    pub categories: Vec<String>,
    /// modrinth | curseforge
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub extra: String,
    /// Provider-specific install reference: CF file id (empty = newest).
    #[serde(default)]
    pub ref_id: String,
    #[serde(default)]
    pub ref_name: String,
    #[serde(default)]
    pub mc: String,
    #[serde(default)]
    pub loader: String,
    #[serde(default)]
    pub loader_version: String,
}

/// Search Modrinth modpacks, optionally filtered by Minecraft version and loader.
pub fn search_packs(
    query: &str,
    mc: &str,
    loader: &str,
    limit: u32,
) -> Result<Vec<PackHit>, String> {
    let mut facets = vec![vec!["project_type:modpack".to_string()]];
    if !mc.is_empty() {
        facets.push(vec![format!("versions:{mc}")]);
    }
    if !loader.is_empty() && loader != "any" {
        facets.push(vec![format!("categories:{loader}")]);
    }
    let url = format!(
        "https://api.modrinth.com/v2/search?query={}&facets={}&limit={}&index=downloads",
        net::urlencode(query),
        net::urlencode(&serde_json::to_string(&facets).unwrap_or_default()),
        limit.clamp(1, 50)
    );
    let json = net::json_with(&url, &[("User-Agent", "TuxCraft/0.1 (Minecraft launcher)")])?;
    let hits = json["hits"].as_array().cloned().unwrap_or_default();
    Ok(hits
        .into_iter()
        .filter_map(|h| {
            Some(PackHit {
                id: h["project_id"].as_str()?.to_string(),
                slug: h["slug"].as_str().unwrap_or_default().to_string(),
                title: h["title"].as_str()?.to_string(),
                description: h["description"].as_str().unwrap_or_default().to_string(),
                icon_url: h["icon_url"].as_str().map(String::from),
                downloads: h["downloads"].as_u64().unwrap_or(0),
                follows: h["follows"].as_u64().unwrap_or(0),
                categories: h["categories"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|c| c.as_str().map(String::from))
                    .collect(),
                source: "modrinth".into(),
                author: h["author"].as_str().unwrap_or_default().to_string(),
                extra: String::new(),
                ref_id: String::new(),
                ref_name: String::new(),
                mc: String::new(),
                loader: String::new(),
                loader_version: String::new(),
            })
        })
        .collect())
}

/// Search Modrinth mods compatible with a loader + Minecraft version.
pub fn search_mods(query: &str, loader: &str, mc: &str, limit: u32) -> Result<Vec<ModHit>, String> {
    let mut facets = vec![vec!["project_type:mod".to_string()]];
    if !loader.is_empty() && loader != "vanilla" {
        if loader == "forge" || loader == "neoforge" || loader == "fabric" || loader == "quilt" {
            facets.push(vec![format!("categories:{loader}")]);
        }
    }
    if !mc.is_empty() {
        facets.push(vec![format!("versions:{mc}")]);
    }
    let url = format!(
        "https://api.modrinth.com/v2/search?query={}&facets={}&limit={}&index=downloads",
        net::urlencode(query),
        net::urlencode(&serde_json::to_string(&facets).unwrap_or_default()),
        limit.clamp(1, 50)
    );
    let json = net::json_with(&url, &[("User-Agent", "TuxCraft/0.1 (Minecraft launcher)")])?;
    let hits = json["hits"].as_array().cloned().unwrap_or_default();
    Ok(hits
        .into_iter()
        .filter_map(|h| {
            Some(ModHit {
                id: h["project_id"].as_str()?.to_string(),
                title: h["title"].as_str()?.to_string(),
                description: h["description"].as_str().unwrap_or_default().to_string(),
                icon_url: h["icon_url"].as_str().map(String::from),
                downloads: h["downloads"].as_u64().unwrap_or(0),
                author: h["author"].as_str().unwrap_or_default().to_string(),
                source: "modrinth".into(),
                ref_id: String::new(),
                ref_name: String::new(),
            })
        })
        .collect())
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ModHit {
    pub id: String,
    pub title: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub author: String,
    pub source: String,
    #[serde(default)]
    pub ref_id: String,
    #[serde(default)]
    pub ref_name: String,
}

/// Pick the newest Modrinth version file for a project matching loader + MC version and
/// install it into `mods_dir`. Returns the installed file name.
pub fn install_modrinth_mod(
    project: &str,
    loader: &str,
    mc: &str,
    mods_dir: &Path,
) -> Result<String, String> {
    if loader == "vanilla" || loader.is_empty() {
        return Err("Mods need Fabric, Quilt, Forge or NeoForge".into());
    }
    let try_loader = |kind: &str| -> Result<Option<(String, String, String, String)>, String> {
        let url = format!(
            "https://api.modrinth.com/v2/project/{project}/version?loaders={}&game_versions={}",
            net::urlencode(&format!("[\"{kind}\"]")),
            net::urlencode(&format!("[\"{mc}\"]"))
        );
        let json = net::json_with(&url, &[("User-Agent", "TuxCraft/0.1 (Minecraft launcher)")])?;
        let list = json.as_array().cloned().unwrap_or_default();
        let Some(version) = list.first() else {
            return Ok(None);
        };
        let Some(file) = version["files"].as_array().and_then(|a| a.first()) else {
            return Ok(None);
        };
        let url = file["url"].as_str().ok_or("file has no url")?.to_string();
        let filename = file["filename"]
            .as_str()
            .unwrap_or("mod.jar")
            .to_string();
        let sha1 = file["hashes"]["sha1"].as_str().unwrap_or_default().to_string();
        Ok(Some((url, filename, sha1, version["version_number"].as_str().unwrap_or("").to_string())))
    };
    let mut picked = try_loader(loader)?;
    if picked.is_none() && loader == "quilt" {
        picked = try_loader("fabric")?;
    }
    if picked.is_none() && (loader == "neoforge" || loader == "forge") {
        picked = try_loader("fabric")?;
    }
    let (url, filename, sha1, _) = picked.ok_or_else(|| {
        format!("No build of this mod for {loader} on Minecraft {mc}")
    })?;
    let file_name = safe_file_name(&filename)?;
    fs::create_dir_all(mods_dir).map_err(|e| e.to_string())?;
    let dest = mods_dir.join(&file_name);
    if dest.is_file() && (sha1.is_empty() || net::sha1_file(&dest).as_deref() == Some(sha1.as_str())) {
        return Ok(file_name);
    }
    let body = net::fetch(&url)?;
    if !sha1.is_empty() && !net::sha1_hex(&body).eq_ignore_ascii_case(&sha1) {
        return Err(format!("{filename}: SHA-1 mismatch"));
    }
    net::write_file(&dest, &body)?;
    Ok(file_name)
}

fn safe_file_name(name: &str) -> Result<String, String> {
    let clean = name.replace('\\', "/");
    let base = clean.rsplit('/').next().unwrap_or("").trim().to_string();
    if base.is_empty() || base.contains("..") || base.contains(':') {
        return Err(format!("Unsafe file name {name:?}"));
    }
    Ok(base)
}

/// The newest `.mrpack` of a Modrinth project: (download url, file name).
pub fn newest_mrpack(project: &str) -> Result<(String, String), String> {
    let json = net::json_with(
        &format!("https://api.modrinth.com/v2/project/{project}/version"),
        &[("User-Agent", "TuxCraft/0.1 (Minecraft launcher)")],
    )?;
    let version = json
        .as_array()
        .and_then(|a| a.first())
        .ok_or("This project has no files")?;
    let file = version["files"]
        .as_array()
        .and_then(|a| a.first())
        .ok_or("This project has no files")?;
    Ok((
        file["url"].as_str().ok_or("file has no url")?.to_string(),
        file["filename"]
            .as_str()
            .unwrap_or("pack.mrpack")
            .to_string(),
    ))
}

#[derive(Debug, Serialize, Clone)]
pub struct PackEvent {
    pub kind: String,
    pub done: usize,
    pub total: usize,
    pub message: String,
}

/// Dependencies declared by a pack's manifest.
#[derive(Debug, Serialize, Clone)]
pub struct PackInfo {
    pub name: String,
    pub version: String,
    pub mc: String,
    pub loader: String,
    pub loader_version: String,
}

/// Download a `.mrpack` by URL and install it into `dir` (an instance's game folder).
pub fn install_mrpack(
    url: &str,
    dir: &Path,
    progress: &dyn Fn(PackEvent),
) -> Result<PackInfo, String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    progress(PackEvent {
        kind: "started".into(),
        done: 0,
        total: 0,
        message: "Downloading modpack".into(),
    });
    let body = net::fetch(url)?;
    let temp = crate::data_dir().join("cache").join("pack.mrpack");
    net::write_file(&temp, &body)?;
    let file = fs::File::open(&temp).map_err(|e| e.to_string())?;
    let result = install_mrpack_zip(file, dir, progress);
    let _ = fs::remove_file(&temp);
    result
}

/// Install a local `.mrpack` file into `dir`.
pub fn install_mrpack_file(
    path: &Path,
    dir: &Path,
    progress: &dyn Fn(PackEvent),
) -> Result<PackInfo, String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    progress(PackEvent {
        kind: "started".into(),
        done: 0,
        total: 0,
        message: "Reading modpack".into(),
    });
    let file = fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    install_mrpack_zip(file, dir, progress)
}

fn install_mrpack_zip(
    file: fs::File,
    dir: &Path,
    progress: &dyn Fn(PackEvent),
) -> Result<PackInfo, String> {
    let mut zip = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let mut index_text = String::new();
    zip.by_name("modrinth.index.json")
        .map_err(|_| "This file is not a Modrinth modpack".to_string())?
        .read_to_string(&mut index_text)
        .map_err(|e| e.to_string())?;
    let index: Value = serde_json::from_str(&index_text).map_err(|e| e.to_string())?;
    let files = index["files"].as_array().cloned().unwrap_or_default();
    let total = files.len();
    let mut done = 0usize;
    let mut failures = 0usize;
    for entry in &files {
        let path = entry["path"].as_str().unwrap_or_default();
        if path.is_empty() || path.contains("..") {
            continue;
        }
        let Some(url) = entry["downloads"]
            .as_array()
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
        else {
            continue;
        };
        // Only client-side files: env.client == "required" (or missing).
        if entry["env"]["client"].as_str() == Some("unsupported") {
            continue;
        }
        let dest = dir.join(path);
        if dest.is_file() {
            done += 1;
            continue;
        }
        match net::fetch(url) {
            Ok(data) => {
                if let Some(expected) = entry["hashes"]["sha1"].as_str() {
                    if !expected.eq_ignore_ascii_case(&net::sha1_hex(&data)) {
                        failures += 1;
                        progress(PackEvent {
                            kind: "warning".into(),
                            done,
                            total,
                            message: format!("hash mismatch: {path}"),
                        });
                        continue;
                    }
                }
                net::write_file(&dest, &data)?;
            }
            Err(e) => {
                failures += 1;
                progress(PackEvent {
                    kind: "warning".into(),
                    done,
                    total,
                    message: format!("{path}: {e}"),
                });
            }
        }
        done += 1;
        if total > 0 && (done % 3 == 0 || done == total) {
            progress(PackEvent {
                kind: "progress".into(),
                done,
                total,
                message: path.to_string(),
            });
        }
    }
    extract_overrides(&mut zip, dir, "overrides")?;
    let deps = &index["dependencies"];
    let mc = deps["minecraft"].as_str().unwrap_or("1.21.1").to_string();
    let mut loader = "vanilla".to_string();
    let mut loader_version = String::new();
    for (key, kind) in [
        ("fabric-loader", "fabric"),
        ("quilt-loader", "quilt"),
        ("forge", "forge"),
        ("neoforge", "neoforge"),
    ] {
        if let Some(v) = deps[key].as_str() {
            loader = kind.to_string();
            loader_version = v.to_string();
            break;
        }
    }
    let name = index["name"].as_str().unwrap_or("Modpack").to_string();
    let version = index["versionId"].as_str().unwrap_or("").to_string();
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

/// Extract a top-level folder of a zip (e.g. `overrides/`) into `dir`.
pub fn extract_folder(
    zip: &mut zip::ZipArchive<fs::File>,
    folder: &str,
    dir: &Path,
) -> Result<(), String> {
    let prefix = format!("{folder}/");
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(name) = entry.enclosed_name() else {
            continue;
        };
        let text = name.to_string_lossy().replace('\\', "/");
        let Some(rest) = text.strip_prefix(&prefix) else {
            continue;
        };
        if rest.is_empty() || entry.is_dir() {
            continue;
        }
        let out = dir.join(rest);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut file = fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut file).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Extract `overrides/` and `client-overrides/` of a Modrinth pack.
pub fn extract_overrides(
    zip: &mut zip::ZipArchive<fs::File>,
    dir: &Path,
    _folder: &str,
) -> Result<(), String> {
    extract_folder(zip, "overrides", dir)?;
    let _ = extract_folder(zip, "client-overrides", dir);
    Ok(())
}
