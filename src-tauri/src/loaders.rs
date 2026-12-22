//! Mod loaders for Java instances: Fabric, Quilt (metadata profile) and Forge, NeoForge
//! (official installer jar run headless).
//!
//! Profile layout follows the official launcher so `launch::resolve` merges it with the game.

use crate::mojang;
use crate::net;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

fn maven_path(name: &str) -> String {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return String::new();
    }
    let (group, artifact, version) = (parts[0], parts[1], parts[2]);
    let classifier = parts.get(3).map(|c| format!("-{c}")).unwrap_or_default();
    let ext = parts.get(4).map(|e| e.to_string()).unwrap_or_else(|| "jar".into());
    format!(
        "{}/{}/{}/{}-{}{}.{}",
        group.replace('.', "/"),
        artifact,
        version,
        artifact,
        version,
        classifier,
        ext
    )
}

/// Fabric/Quilt loader versions for a Minecraft version (newest first).
pub fn list(kind: &str, mc: &str) -> Result<Vec<String>, String> {
    let text = match kind {
        "quilt" => net::fetch_text(&format!(
            "https://meta.quiltmc.org/v3/versions/loader/{mc}"
        ))?,
        _ => net::fetch_text(&format!(
            "https://meta.fabricmc.net/v2/versions/loader/{mc}"
        ))?,
    };
    let list: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let mut out: Vec<String> = list
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|e| e["loader"]["version"].as_str().map(String::from))
        .collect();
    out.dedup();
    Ok(out)
}

/// Forge versions for a Minecraft version (`47.3.0`, `1.20.1-47.3.0`, ...).
pub fn list_forge(mc: &str) -> Result<Vec<String>, String> {
    let xml = net::fetch_text(
        "https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml",
    )?;
    let prefix = format!("{mc}-");
    let mut out: Vec<String> = xml
        .split("<version>")
        .skip(1)
        .filter_map(|v| v.split_once("</version>").map(|(v, _)| v.trim()))
        .filter_map(|v| v.strip_prefix(&prefix))
        .map(String::from)
        .collect();
    out.sort_by(|a, b| compare_versions(b, a));
    Ok(out)
}

/// NeoForge versions for a Minecraft version.
///
/// 1.21+ lives under `net.neoforged:neoforge` (`21.1.x`); 1.20.2–1.20.6 under the same
/// artifact with the minor version (`20.4.x`); 1.20.1 was the legacy `net.neoforged:forge`
/// fork (`1.20.1-47.1.x`).
pub fn list_neoforge(mc: &str) -> Result<Vec<String>, String> {
    if mc == "1.20.1" {
        let text = net::fetch_text(
            "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/forge",
        )?;
        let list: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        let prefix = "1.20.1-";
        let mut out: Vec<String> = list["versions"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .filter_map(|v| v.strip_prefix(prefix))
            .map(String::from)
            .collect();
        out.sort_by(|a, b| compare_versions(b, a));
        return Ok(out);
    }
    let text = net::fetch_text("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge")?;
    let list: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let parts: Vec<&str> = mc.split('.').collect();
    let prefix = match parts[..] {
        ["1", minor] => format!("{minor}.0."),
        ["1", minor, patch] => format!("{minor}.{patch}."),
        [year, drop] => format!("{year}.{drop}.0."),
        [year, drop, patch] => format!("{year}.{drop}.{patch}."),
        _ => String::new(),
    };
    if prefix.is_empty() {
        return Ok(Vec::new());
    }
    let mut out: Vec<String> = list["versions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str())
        .filter(|v| v.starts_with(&prefix))
        .map(String::from)
        .collect();
    out.sort_by(|a, b| compare_versions(b, a));
    Ok(out)
}

fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    let nums = |s: &str| -> Vec<u64> {
        s.split(|c: char| !c.is_ascii_digit())
            .filter(|p| !p.is_empty())
            .map(|p| p.parse().unwrap_or(0))
            .collect()
    };
    nums(a).cmp(&nums(b))
}

fn save_profile(dir: &Path, id: &str, profile: &Value) -> Result<(), String> {
    let path = dir.join("versions").join(id).join(format!("{id}.json"));
    net::write_file(
        &path,
        serde_json::to_string_pretty(profile)
            .map_err(|e| e.to_string())?
            .as_bytes(),
    )
}

/// Download a loader profile's libraries using each library's `url` (default Fabric's Maven).
fn download_profile_libraries(
    dir: &Path,
    profile: &Value,
    default_maven: &str,
    log: &dyn Fn(String),
) -> Result<(), String> {
    let libraries = profile["libraries"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut done = 0usize;
    for library in &libraries {
        if library["downloads"]["artifact"]["path"].is_string() {
            continue;
        }
        let name = library["name"].as_str().unwrap_or_default();
        let path = maven_path(name);
        if path.is_empty() {
            continue;
        }
        let dest = dir.join("libraries").join(&path);
        if dest.is_file() {
            continue;
        }
        let base = library["url"].as_str().unwrap_or(default_maven).trim_end_matches('/');
        let url = format!("{base}/{path}");
        match net::fetch(&url) {
            Ok(body) => {
                net::write_file(&dest, &body)?;
                done += 1;
                if done % 10 == 0 {
                    log(format!("{done} loader libraries"));
                }
            }
            Err(e) => log(format!("skipping {url}: {e}")),
        }
    }
    Ok(())
}

/// Install Fabric or Quilt and return the profile id (to put in `versions/`).
pub fn install_meta(kind: &str, mc: &str, loader: &str, dir: &Path, log: &dyn Fn(String)) -> Result<String, String> {
    let (url, maven) = match kind {
        "quilt" => (
            format!("https://meta.quiltmc.org/v3/versions/loader/{mc}/{loader}/profile/json"),
            "https://maven.quiltmc.org/repository/release",
        ),
        _ => (
            format!("https://meta.fabricmc.net/v2/versions/loader/{mc}/{loader}/profile/json"),
            "https://maven.fabricmc.net/",
        ),
    };
    log(format!("Downloading the {kind} {loader} profile"));
    let text = net::fetch_text(&url)?;
    let profile: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let id = profile["id"]
        .as_str()
        .ok_or("loader profile has no id")?
        .to_string();
    save_profile(dir, &id, &profile)?;
    download_profile_libraries(dir, &profile, maven, log)?;
    Ok(id)
}

/// Install Forge/NeoForge by running the official installer in `dir` (vanilla layout).
pub fn install_forge(
    kind: &str,
    mc: &str,
    loader: &str,
    dir: &Path,
    java: &Path,
    log: &dyn Fn(String),
) -> Result<String, String> {
    let (url, id) = if kind == "neoforge" {
        if mc == "1.20.1" {
            (
                format!("https://maven.neoforged.net/releases/net/neoforged/forge/1.20.1-{loader}/forge-1.20.1-{loader}-installer.jar"),
                format!("1.20.1-neoforge-{loader}"),
            )
        } else {
            (
                format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{loader}/neoforge-{loader}-installer.jar"),
                format!("neoforge-{loader}"),
            )
        }
    } else {
        (
            format!("https://maven.minecraftforge.net/net/minecraftforge/forge/{mc}-{loader}/forge-{mc}-{loader}-installer.jar"),
            format!("{mc}-forge-{loader}"),
        )
    };
    let temp = crate::data_dir().join("cache").join(format!("{kind}-installer.jar"));
    log(format!("Downloading the {kind} {loader} installer"));
    net::write_file(&temp, &net::fetch(&url)?)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let profiles = dir.join("launcher_profiles.json");
    if !profiles.is_file() {
        let _ = fs::write(&profiles, "{\"profiles\":{},\"settings\":{},\"version\":3}");
    }
    log("Running the installer (libraries and patches)".into());
    let out = std::process::Command::new(java)
        .current_dir(dir)
        .args(["-jar", &temp.to_string_lossy(), "--installClient", &dir.to_string_lossy()])
        .output()
        .map_err(|e| format!("installer: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stdout);
        let tail: String = err.chars().rev().take(900).collect::<String>().chars().rev().collect();
        return Err(format!("{kind} installer failed: {tail}"));
    }
    let _ = fs::remove_file(&temp);
    if dir.join("versions").join(&id).join(format!("{id}.json")).is_file() {
        return Ok(id);
    }
    // The installer may name it differently; take the newest version json that matches.
    let mut candidates: Vec<PathBuf> = fs::read_dir(dir.join("versions"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .map(|n| {
                    let n = n.to_string_lossy().to_lowercase();
                    n.contains(kind) || n.contains("forge")
                })
                .unwrap_or(false)
        })
        .collect();
    candidates.sort();
    candidates
        .pop()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
        .ok_or_else(|| format!("{kind} installer produced no version profile"))
}

/// Extract overrides of a modpack zip into `dir`.
pub fn extract_overrides(zip: &mut zip::ZipArchive<fs::File>, dir: &Path) -> Result<(), String> {
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(name) = entry.enclosed_name() else {
            continue;
        };
        let text = name.to_string_lossy().replace('\\', "/");
        let rel = if let Some(rest) = text.strip_prefix("overrides/") {
            rest.to_string()
        } else if let Some(rest) = text.strip_prefix("client-overrides/") {
            rest.to_string()
        } else {
            continue;
        };
        if rel.is_empty() || entry.is_dir() {
            continue;
        }
        let out = dir.join(&rel);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut file = fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut file).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Keep this module's path helper public for reuse.
pub fn library_path(name: &str) -> String {
    mojang::relative(&maven_path(name))
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}
