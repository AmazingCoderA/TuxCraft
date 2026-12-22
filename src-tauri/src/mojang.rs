//! Minecraft: Java Edition files from Mojang: the version JSON, the client jar,
//! this system's libraries and natives, the sounds and Mojang's Java runtime, each
//! checked against its sha1, in the official launcher's layout.
//!
//! Adapted from Horizon Offline Launcher (MIT) for TuxCraft.

use crate::net::{fetch_checked, sha1_file, sha1_hex, write_file, Fetch};
use serde_json::Value;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::Mutex;
use std::time::Duration;

const OBJECTS: &str = "https://resources.download.minecraft.net";
/// The index of Mojang's Java runtimes, the one the official launcher reads.
const JAVA_RUNTIMES: &str = "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

/// Set to stop the download under way; cleared when a preparation starts.
pub static CANCEL: AtomicBool = AtomicBool::new(false);
static DONE: AtomicUsize = AtomicUsize::new(0);
static TOTAL: AtomicUsize = AtomicUsize::new(0);

/// How far the download under way is, files done of how many; none when none runs.
pub fn progress() -> Option<(usize, usize)> {
    let total = TOTAL.load(Relaxed);
    (total > 0).then(|| (DONE.load(Relaxed).min(total), total))
}

const CANCELLED: &str = "Download cancelled.";

struct File {
    url: String,
    sha1: String,
    size: Option<u64>,
    path: PathBuf,
}

/// Downloads Minecraft version `version` (its JSON at `json_url`, sha1 `json_sha1`) into
/// `dir` in the official layout. Files already there and whole are kept.
pub fn download(
    version: &str,
    json_url: &str,
    json_sha1: &str,
    dir: &Path,
    os: &str,
    jobs: usize,
    fetch: Fetch,
    cancel: &AtomicBool,
    log: &dyn Fn(String),
) -> Result<(), String> {
    let versions = dir.join("versions").join(version);
    let manifest_path = versions.join(format!("{version}.json"));
    let manifest_text = fs::read_to_string(&manifest_path).unwrap_or_default();
    let manifest: Value = if !json_sha1.is_empty()
        && sha1_hex(manifest_text.as_bytes()) == json_sha1
        && serde_json::from_str::<Value>(&manifest_text).is_ok()
    {
        serde_json::from_str(&manifest_text).unwrap_or(Value::Null)
    } else {
        log(format!("Downloading the {version} version file from Mojang"));
        let body = fetch_checked(fetch, json_url, json_sha1)
            .map_err(|e| format!("Mojang's {version} version file {e}"))?;
        write_file(&manifest_path, &body)?;
        serde_json::from_slice(&body).map_err(|e| format!("Mojang's {version} version file: {e}"))?
    };

    let client = &manifest["downloads"]["client"];
    let mut game = vec![File {
        url: text(client, "url")?,
        sha1: text(client, "sha1")?,
        size: client["size"].as_u64(),
        path: versions.join(format!("{version}.jar")),
    }];
    let libraries = manifest["libraries"]
        .as_array()
        .ok_or("The version file has no libraries")?;
    for library in libraries.iter().filter(|l| allowed(l, os)) {
        let native = native_classifier(library, os)
            .map(|key| &library["downloads"]["classifiers"][key.as_str()]);
        for artifact in [Some(&library["downloads"]["artifact"]), native]
            .into_iter()
            .flatten()
            .filter(|a| !a.is_null())
        {
            let path = artifact["path"]
                .as_str()
                .map(String::from)
                .unwrap_or_else(|| maven_path(library["name"].as_str().unwrap_or_default()));
            if path.is_empty() {
                continue;
            }
            game.push(File {
                url: text(artifact, "url")?,
                sha1: text(artifact, "sha1")?,
                size: artifact["size"].as_u64(),
                path: dir.join("libraries").join(relative(&path)?),
            });
        }
    }
    let libraries = game.len() - 1;
    let logging = &manifest["logging"]["client"]["file"];
    if !logging.is_null() {
        if let (Some(url), Some(sha1), Some(id)) = (
            logging["url"].as_str(),
            logging["sha1"].as_str(),
            logging["id"].as_str(),
        ) {
            game.push(File {
                url: url.to_string(),
                sha1: sha1.to_string(),
                size: logging["size"].as_u64(),
                path: dir.join("assets/log_configs").join(relative(id)?),
            });
        }
    }
    log(format!(
        "Downloading Minecraft {version}: game and {libraries} libraries"
    ));
    fetch_all(&game, jobs, fetch, cancel, log)?;

    let index = &manifest["assetIndex"];
    let index = File {
        url: text(index, "url")?,
        sha1: text(index, "sha1")?,
        size: index["size"].as_u64(),
        path: dir
            .join("assets/indexes")
            .join(relative(&format!("{}.json", text(index, "id")?))?),
    };
    let assets = fetch_all(std::slice::from_ref(&index), 1, fetch, cancel, log)
        .and_then(|_| objects(&read_json(&index.path)?, dir))
        .and_then(|objects| {
            log(format!("Downloading assets ({} files)", objects.len()));
            let retrying = |url: &str| {
                let mut got = fetch(url);
                for _ in 0..2 {
                    if got.is_ok() {
                        break;
                    }
                    got = fetch(url);
                }
                got
            };
            fetch_each(&objects, jobs, &retrying, cancel, log, false)
        });
    match assets {
        Err(e) if e == CANCELLED => return Err(e),
        Err(e) => log(format!("Some assets could not be downloaded: {e}")),
        Ok(()) => {}
    }
    Ok(())
}

/// `group:artifact:version[:classifier]` -> `group/artifact/version/artifact-version[-classifier].jar`.
fn maven_path(name: &str) -> String {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return String::new();
    }
    let (group, artifact, version) = (parts[0], parts[1], parts[2]);
    let classifier = parts.get(3).map(|c| format!("-{c}")).unwrap_or_default();
    format!(
        "{}/{}/{}/{}-{}{}.jar",
        group.replace('.', "/"),
        artifact,
        version,
        artifact,
        version,
        classifier
    )
}

/// Mojang's name for this system in its Java runtime index.
pub fn java_platform() -> Option<&'static str> {
    Some(match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "mac-os-arm64",
        ("macos", "x86_64") => "mac-os",
        ("linux", "x86_64") => "linux",
        ("linux", "x86") => "linux-i386",
        ("windows", "x86_64") => "windows-x64",
        ("windows", "aarch64") => "windows-arm64",
        ("windows", "x86") => "windows-x86",
        _ => return None,
    })
}

/// Downloads Mojang's Java runtime `component` (e.g. `java-runtime-delta`) into the
/// runtime folder; each file is checked against its sha1 and whole files are kept.
pub fn java_runtime(
    component: &str,
    runtime: &Path,
    jobs: usize,
    fetch: Fetch,
    cancel: &AtomicBool,
    log: &dyn Fn(String),
) -> Result<PathBuf, String> {
    let platform = java_platform().ok_or("Mojang has no Java for this system")?;
    let index: Value = serde_json::from_slice(&fetch(JAVA_RUNTIMES)?)
        .map_err(|e| format!("Mojang's Java index: {e}"))?;
    let entry = &index[platform][component][0];
    if entry.is_null() {
        return Err(format!("Mojang has no {component} for {platform}"));
    }
    let manifest = &entry["manifest"];
    let manifest: Value = serde_json::from_slice(&fetch_checked(
        fetch,
        &text(manifest, "url")?,
        &text(manifest, "sha1")?,
    )?)
    .map_err(|e| format!("Mojang's {component} manifest: {e}"))?;
    let files = manifest["files"]
        .as_object()
        .ok_or_else(|| format!("Mojang's {component} manifest lists no files"))?;
    let home = runtime.join(component).join(platform).join(component);
    let mut downloads = Vec::new();
    for (name, file) in files {
        if file["type"].as_str() == Some("file") {
            let raw = &file["downloads"]["raw"];
            downloads.push(File {
                url: text(raw, "url")?,
                sha1: text(raw, "sha1")?,
                size: raw["size"].as_u64(),
                path: home.join(relative(name)?),
            });
        }
    }
    let name = entry["version"]["name"].as_str().unwrap_or(component);
    log(format!(
        "Downloading Minecraft's Java {name} ({} files)",
        downloads.len()
    ));
    fetch_all(&downloads, jobs, fetch, cancel, log)?;
    Ok(home)
}

fn read_json(path: &Path) -> Result<Value, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
}

fn text(v: &Value, key: &str) -> Result<String, String> {
    v[key]
        .as_str()
        .map(String::from)
        .ok_or_else(|| format!("The version file has no {key} in {v}"))
}

/// A path from the version file, refused if it could leave the folder.
pub fn relative(path: &str) -> Result<PathBuf, String> {
    let safe = !path.contains('\\')
        && Path::new(path)
            .components()
            .all(|c| matches!(c, Component::Normal(_)));
    safe.then(|| PathBuf::from(path))
        .ok_or_else(|| format!("Unsafe path {path:?} in the version file"))
}

/// Whether a library's rules let this system in: the last matching rule decides.
fn allowed(library: &Value, os: &str) -> bool {
    let Some(rules) = library["rules"].as_array() else {
        return true;
    };
    rules
        .iter()
        .rfind(|rule| {
            rule["os"]["name"]
                .as_str()
                .is_none_or(|name| name == os)
        })
        .is_some_and(|rule| rule["action"] == "allow")
}

/// The classifier holding a library's natives for `os`.
pub fn native_classifier(library: &Value, os: &str) -> Option<String> {
    let arch = if cfg!(target_pointer_width = "64") {
        "64"
    } else {
        "32"
    };
    library["natives"][os]
        .as_str()
        .map(|key| key.replace("${arch}", arch))
}

/// The asset index's objects, once each.
fn objects(index: &Value, dir: &Path) -> Result<Vec<File>, String> {
    let objects = index["objects"]
        .as_object()
        .ok_or("The asset index has no objects")?;
    let sizes: std::collections::HashMap<&str, u64> = objects
        .values()
        .filter_map(|o| Some((o["hash"].as_str()?, o["size"].as_u64()?)))
        .collect();
    let mut hashes: Vec<&str> = objects
        .values()
        .filter_map(|o| o["hash"].as_str())
        .collect();
    hashes.sort_unstable();
    hashes.dedup();
    hashes
        .into_iter()
        .map(|hash| {
            if hash.len() != 40 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(format!("Bad asset hash {hash:?} in the asset index"));
            }
            let path = format!("{}/{hash}", &hash[..2]);
            Ok(File {
                url: format!("{OBJECTS}/{path}"),
                sha1: hash.to_string(),
                size: sizes.get(hash).copied(),
                path: dir.join("assets/objects").join(path),
            })
        })
        .collect()
}

/// One file from Mojang, refused unless it has the size and sha1 Mojang lists.
fn fetch_file(fetch: Fetch, file: &File) -> Result<Vec<u8>, String> {
    let body = fetch(&file.url)?;
    if let Some(size) = file.size.filter(|&size| size != body.len() as u64) {
        return Err(format!(
            "is {} bytes, not the {size} Mojang lists",
            body.len()
        ));
    }
    match sha1_hex(&body) {
        actual if actual == file.sha1 => Ok(body),
        actual => Err(format!("has wrong sha1 {actual}")),
    }
}

fn fetch_all(
    files: &[File],
    jobs: usize,
    fetch: Fetch,
    cancel: &AtomicBool,
    log: &dyn Fn(String),
) -> Result<(), String> {
    fetch_each(files, jobs, fetch, cancel, log, true)
}

fn fetch_each(
    files: &[File],
    jobs: usize,
    fetch: Fetch,
    cancel: &AtomicBool,
    log: &dyn Fn(String),
    stop_on_error: bool,
) -> Result<(), String> {
    let errors = AtomicUsize::new(0);
    let next = AtomicUsize::new(0);
    let done = AtomicUsize::new(0);
    let failed = Mutex::new(None);
    DONE.store(0, Relaxed);
    TOTAL.store(files.len(), Relaxed);
    std::thread::scope(|scope| {
        let workers: Vec<_> = (0..jobs.clamp(1, files.len().max(1)))
            .map(|_| {
                scope.spawn(|| {
                    while let Some(file) = files.get(next.fetch_add(1, Relaxed)) {
                        if stop_on_error && failed.lock().unwrap().is_some() {
                            break;
                        }
                        if cancel.load(Relaxed) {
                            failed.lock().unwrap().get_or_insert(CANCELLED.to_string());
                            break;
                        }
                        if sha1_file(&file.path).as_ref() != Some(&file.sha1) {
                            let got = fetch_file(fetch, file)
                                .map_err(|e| format!("{} {e}", file.url))
                                .and_then(|body| write_file(&file.path, &body));
                            if let Err(e) = got {
                                errors.fetch_add(1, Relaxed);
                                failed.lock().unwrap().get_or_insert(e);
                            }
                        }
                        DONE.store(done.fetch_add(1, Relaxed) + 1, Relaxed);
                    }
                })
            })
            .collect();
        let mut waited = 0;
        while !workers.iter().all(|w| w.is_finished()) {
            std::thread::sleep(Duration::from_millis(100));
            waited += 1;
            if waited % 10 == 0 {
                log(format!("{} of {} files", done.load(Relaxed), files.len()));
            }
        }
    });
    TOTAL.store(0, Relaxed);
    match failed.into_inner().unwrap() {
        Some(e) if !stop_on_error && e != CANCELLED => Err(format!(
            "{} of {} files failed, the first: {e}",
            errors.load(Relaxed),
            files.len()
        )),
        Some(e) => Err(e),
        None => Ok(()),
    }
}
