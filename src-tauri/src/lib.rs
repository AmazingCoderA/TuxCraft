//! TuxCraft launcher backend: Minecraft Java (Mojang files, Forge/Fabric/NeoForge/Quilt,
//! Modrinth modpacks) and Minecraft Bedrock (GDK/UWP builds), accounts, settings.

pub mod accounts;
pub mod bedrock;
pub mod content;
pub mod java;
pub mod launch;
pub mod loaders;
pub mod mojang;
pub mod modrinth;
pub mod net;
pub mod versions;

use accounts::Account;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

pub fn data_dir() -> PathBuf {
    let root = std::env::var_os("TUXCRAFT_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| dirs::data_dir().map(|d| d.join("TuxCraft")))
        .unwrap_or_else(|| PathBuf::from("TuxCraft"));
    let _ = fs::create_dir_all(&root);
    root
}

fn minecraft_dir() -> PathBuf {
    data_dir().join("minecraft")
}

fn instances_dir() -> PathBuf {
    data_dir().join("instances")
}

fn settings_path() -> PathBuf {
    data_dir().join("settings.json")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub mc: String,
    /// vanilla | fabric | quilt | forge | neoforge
    #[serde(default = "vanilla")]
    pub loader: String,
    #[serde(default)]
    pub loader_version: String,
    /// The profile id in versions/ to launch (set by prepare).
    #[serde(default)]
    pub version_id: String,
    #[serde(default = "client")]
    pub kind: String,
    #[serde(default)]
    pub last_played: Option<String>,
    /// Modrinth/CurseForge project id when this instance was created from a modpack.
    #[serde(default)]
    pub pack_id: String,
}

fn vanilla() -> String {
    "vanilla".into()
}
fn client() -> String {
    "java".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    pub accounts: Vec<Account>,
    #[serde(default)]
    pub active_account: Option<String>,
    #[serde(default)]
    pub instances: Vec<Instance>,
    #[serde(default = "memory")]
    pub memory_mb: u32,
    #[serde(default)]
    pub java_home: Option<String>,
    #[serde(default)]
    pub proxy: Option<String>,
    #[serde(default = "theme")]
    pub theme: String,
    #[serde(default)]
    pub close_on_launch: bool,
    #[serde(default)]
    pub language: String,
    /// Optional CurseForge API key (free from console.curseforge.com).
    #[serde(default)]
    pub cf_api_key: Option<String>,
}

fn memory() -> u32 {
    4096
}
fn theme() -> String {
    "aurora".into()
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            accounts: Vec::new(),
            active_account: None,
            instances: Vec::new(),
            memory_mb: memory(),
            java_home: None,
            proxy: None,
            theme: theme(),
            close_on_launch: false,
            language: "ru".into(),
            cf_api_key: None,
        }
    }
}

impl Settings {
    fn load() -> Settings {
        fs::read_to_string(settings_path())
            .ok()
            .and_then(|t| serde_json::from_str(t.trim_start_matches('\u{feff}')).ok())
            .unwrap_or_default()
    }
    fn save(&self) -> Result<(), String> {
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        net::write_file(&settings_path(), text.as_bytes())
    }
}

pub struct AppState {
    settings: Mutex<Settings>,
}

fn lock(state: &AppState) -> std::sync::MutexGuard<'_, Settings> {
    state.settings.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Debug, Serialize)]
struct VersionInfo {
    id: String,
    kind: String,
    released: String,
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    lock(&state).clone()
}

#[tauri::command]
fn save_settings(state: State<'_, AppState>, settings: Settings) -> Result<Settings, String> {
    let mut held = lock(&state);
    let proxy = settings.proxy.clone();
    *held = settings;
    held.save()?;
    net::set_proxy(proxy);
    Ok(held.clone())
}

#[tauri::command]
async fn list_versions(include_snapshots: bool) -> Result<Vec<VersionInfo>, String> {
    let list = tauri::async_runtime::spawn_blocking(move || versions::load()).await.map_err(|e| e.to_string())??;
    Ok(list
        .of(include_snapshots, false)
        .map(|v| VersionInfo {
            id: v.id.clone(),
            kind: format!("{:?}", v.kind).to_lowercase(),
            released: v.released.clone(),
        })
        .collect())
}

#[tauri::command]
fn java_list() -> Vec<Value> {
    java::installed()
        .into_iter()
        .chain(java::mojang_runtimes(&java::runtimes_dir()))
        .map(|r| {
            json!({
                "home": r.home.to_string_lossy(),
                "version": r.version,
                "major": r.major,
                "source": if matches!(r.source, java::Source::Mojang) { "mojang" } else { "installed" }
            })
        })
        .collect()
}

#[tauri::command]
fn system_info() -> Value {
    let total = sys_ram_mb();
    json!({ "ramMb": total, "os": std::env::consts::OS, "arch": std::env::consts::ARCH })
}

fn sys_ram_mb() -> u64 {
    #[cfg(target_os = "windows")]
    {
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory"])
            .output();
        if let Ok(o) = out {
            if let Ok(text) = String::from_utf8(o.stdout) {
                if let Ok(bytes) = text.trim().parse::<u64>() {
                    return bytes / 1024 / 1024;
                }
            }
        }
    }
    8192
}

#[tauri::command]
async fn list_loaders(kind: String, mc: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || match kind.as_str() {
        "fabric" | "quilt" => loaders::list(&kind, &mc),
        "forge" => loaders::list_forge(&mc),
        "neoforge" => loaders::list_neoforge(&mc),
        _ => Ok(Vec::new()),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn create_instance(state: State<'_, AppState>, name: String, mc: String, loader: String, loader_version: String) -> Result<Instance, String> {
    let mut held = lock(&state);
    let id = format!(
        "{}-{}-{}",
        mc.replace('.', "_"),
        loader,
        held.instances.len() + 1
    );
    let instance = Instance {
        id: id.clone(),
        name,
        mc,
        loader,
        loader_version,
        version_id: String::new(),
        kind: "java".into(),
        last_played: None,
        pack_id: String::new(),
    };
    held.instances.push(instance.clone());
    held.save()?;
    Ok(instance)
}

#[tauri::command]
async fn delete_instance(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut held = lock(&state);
    held.instances.retain(|i| i.id != id);
    held.save()?;
    let dir = instances_dir().join(&id);
    let _ = fs::remove_dir_all(dir);
    Ok(())
}

fn emit_progress(app: &AppHandle, kind: &str, done: usize, total: usize, message: &str) {
    let _ = app.emit(
        "setup-progress",
        json!({ "kind": kind, "done": done, "total": total, "message": message }),
    );
}

/// Download everything an instance needs (game, loader, Java) and remember its profile id.
#[tauri::command]
async fn prepare_instance(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Instance, String> {
    let (instance, java_home) = {
        let held = lock(&state);
        let instance = held
            .instances
            .iter()
            .find(|i| i.id == id)
            .cloned()
            .ok_or("No such instance")?;
        (instance, held.java_home.clone())
    };
    let app2 = app.clone();
    let prepared = tauri::async_runtime::spawn_blocking(move || -> Result<Instance, String> {
        let mut instance = instance;
        if instance.loader != "vanilla" {
            instance.loader = instance.loader.to_lowercase();
            if instance.loader_version.is_empty() {
                let found = match instance.loader.as_str() {
                    "fabric" | "quilt" => loaders::list(&instance.loader, &instance.mc)?,
                    "forge" => loaders::list_forge(&instance.mc)?,
                    "neoforge" => loaders::list_neoforge(&instance.mc)?,
                    _ => Vec::new(),
                };
                if let Some(first) = found.into_iter().next() {
                    instance.loader_version = first;
                    emit_progress(&app2, "log", 0, 0, &format!("Using {} {}", instance.loader, instance.loader_version));
                }
            }
        } else {
            instance.loader_version.clear();
        }
        let app2 = app2.clone();
        let mc_dir = minecraft_dir();
        let log = |msg: String| emit_progress(&app2, "log", 0, 0, &msg);
        mojang::CANCEL.store(false, std::sync::atomic::Ordering::Relaxed);
        let list = versions::load()?;
        let version = list.find(&instance.mc)?;
        let fetch = |url: &str| net::fetch(url);
        log(format!("Preparing Minecraft {} ({})", instance.mc, instance.loader));
        mojang::download(
            &version.id,
            &version.url,
            &version.sha1,
            &mc_dir,
            launch::os_name(),
            8,
            &fetch,
            &mojang::CANCEL,
            &log,
        )?;

        let mut version_id = instance.mc.clone();
        if instance.loader != "vanilla" {
            let installed = match instance.loader.as_str() {
                "fabric" | "quilt" => loaders::install_meta(
                    &instance.loader,
                    &instance.mc,
                    &instance.loader_version,
                    &mc_dir,
                    &log,
                )?,
                "forge" | "neoforge" => {
                    let need = java::Need::of(&serde_json::from_str::<Value>(
                        &fs::read_to_string(
                            mc_dir
                                .join("versions")
                                .join(&instance.mc)
                                .join(format!("{}.json", instance.mc)),
                        )
                        .map_err(|e| e.to_string())?,
                    )
                    .map_err(|e| e.to_string())?);
                    let runtime = pick_java(&need, java_home.as_deref(), &log)?;
                    loaders::install_forge(
                        &instance.loader,
                        &instance.mc,
                        &instance.loader_version,
                        &mc_dir,
                        &runtime.java(),
                        &log,
                    )?
                }
                other => return Err(format!("Unknown loader {other}")),
            };
            version_id = installed;
        }

        // Mojang's Java runtime when nothing installed fits.
        let profile_path = mc_dir
            .join("versions")
            .join(&version_id)
            .join(format!("{version_id}.json"));
        let profile: Value = serde_json::from_str(
            &fs::read_to_string(&profile_path).map_err(|e| format!("{}: {e}", profile_path.display()))?,
        )
        .map_err(|e| e.to_string())?;
        let resolved = launch::resolve(profile, &mc_dir)?;
        let need = java::Need::of(&resolved);
        let _ = pick_java(&need, java_home.as_deref(), &log)?;

        let mut updated = instance.clone();
        updated.version_id = version_id;
        emit_progress(&app2, "done", 1, 1, "Ready to play");
        Ok(updated)
    })
    .await
    .map_err(|e| e.to_string())??;

    let mut held = lock(&state);
    if let Some(slot) = held.instances.iter_mut().find(|i| i.id == prepared.id) {
        *slot = prepared.clone();
    }
    held.save()?;
    Ok(prepared)
}

fn pick_java(need: &java::Need, chosen: Option<&str>, log: &dyn Fn(String)) -> Result<java::Runtime, String> {
    let installed = java::installed();
    let mojang_rt = java::mojang_runtimes(&java::runtimes_dir());
    let chosen_path = chosen.map(PathBuf::from);
    if let Some(r) = java::pick(need, chosen_path.as_deref(), &mojang_rt, &installed)? {
        return Ok(r);
    }
    log(format!("Downloading Java {} from Mojang", need.major));
    java::install(need, log)
}

/// Start the game and return the process id.
#[tauri::command]
async fn launch_instance(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<u32, String> {
    let (instance, settings) = {
        let held = lock(&state);
        let instance = held
            .instances
            .iter()
            .find(|i| i.id == id)
            .cloned()
            .ok_or("No such instance")?;
        (instance, held.clone())
    };
    if instance.version_id.is_empty() {
        return Err("Install this instance first".into());
    }
    let account = settings
        .active_account
        .as_ref()
        .and_then(|id| settings.accounts.iter().find(|a| &a.id == id))
        .cloned()
        .unwrap_or_else(|| Account {
            id: "offline".into(),
            name: "Player".into(),
            kind: "offline".into(),
            uuid: accounts::offline_uuid("Player"),
            access_token: "0".into(),
            xuid: String::new(),
            skin_url: None,
            cape_url: None,
        });
    let app2 = app.clone();
    let pid = tauri::async_runtime::spawn_blocking(move || -> Result<u32, String> {
        let mc_dir = minecraft_dir();
        let game_dir = instances_dir().join(&instance.id);
        fs::create_dir_all(&game_dir).map_err(|e| e.to_string())?;
        let profile_path = mc_dir
            .join("versions")
            .join(&instance.version_id)
            .join(format!("{}.json", instance.version_id));
        let profile: Value = serde_json::from_str(
            &fs::read_to_string(&profile_path).map_err(|e| format!("{}: {e}", profile_path.display()))?,
        )
        .map_err(|e| e.to_string())?;
        let resolved = launch::resolve(profile, &mc_dir)?;
        let need = java::Need::of(&resolved);
        let log = |msg: String| emit_progress(&app2, "log", 0, 0, &msg);
        let runtime = pick_java(&need, settings.java_home.as_deref(), &log)?;
        let natives = instances_dir().join(&instance.id).join("natives");
        let player = launch::Player {
            name: account.name.clone(),
            uuid: account.uuid.replace('-', ""),
            token: if account.kind == "microsoft" {
                account.access_token.clone()
            } else {
                "0".into()
            },
            xuid: account.xuid.clone(),
            online: account.kind == "microsoft",
        };
        let mut command = launch::command(
            &resolved,
            &launch::Launch {
                minecraft: &mc_dir,
                game_dir: &game_dir,
                natives: &natives,
                java: &runtime.java(),
                memory_mb: settings.memory_mb,
                jvm_args: &[
                    "-XX:+UseG1GC".to_string(),
                    "-Dfile.encoding=UTF-8".to_string(),
                ],
                player: &player,
                os: launch::os_name(),
                window: None,
                server: None,
            },
        )?;
        let child = command.spawn().map_err(|e| format!("Cannot start Java: {e}"))?;
        Ok(child.id())
    })
    .await
    .map_err(|e| e.to_string())??;
    let mut held = lock(&state);
    if let Some(slot) = held.instances.iter_mut().find(|i| i.id == id) {
        slot.last_played = Some(now_iso());
    }
    let _ = held.save();
    Ok(pid)
}

fn now_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    secs.to_string()
}

#[tauri::command]
fn add_offline_account(state: State<'_, AppState>, name: String) -> Result<Account, String> {
    let name = name.trim().to_string();
    if name.is_empty() || name.len() > 16 {
        return Err("Nickname must be 1-16 characters".into());
    }
    let account = Account {
        id: format!("offline:{name}"),
        name: name.clone(),
        kind: "offline".into(),
        uuid: accounts::offline_uuid(&name),
        access_token: "0".into(),
        xuid: String::new(),
        skin_url: None,
        cape_url: None,
    };
    let mut held = lock(&state);
    held.accounts.retain(|a| a.id != account.id);
    held.accounts.push(account.clone());
    held.active_account = Some(account.id.clone());
    held.save()?;
    Ok(account)
}

#[tauri::command]
fn remove_account(state: State<'_, AppState>, id: String) -> Result<Settings, String> {
    let mut held = lock(&state);
    held.accounts.retain(|a| a.id != id);
    if held.active_account.as_deref() == Some(&id) {
        held.active_account = held.accounts.first().map(|a| a.id.clone());
    }
    held.save()?;
    Ok(held.clone())
}

#[tauri::command]
fn set_active_account(state: State<'_, AppState>, id: String) -> Result<Settings, String> {
    let mut held = lock(&state);
    held.active_account = Some(id);
    held.save()?;
    Ok(held.clone())
}

#[tauri::command]
async fn microsoft_device_start() -> Result<accounts::DeviceCode, String> {
    tauri::async_runtime::spawn_blocking(accounts::device_code_start)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn microsoft_device_poll(state: State<'_, AppState>, device_code: String) -> Result<Account, String> {
    let account = tauri::async_runtime::spawn_blocking(move || accounts::device_code_poll(&device_code))
        .await
        .map_err(|e| e.to_string())??;
    let mut held = lock(&state);
    held.accounts.retain(|a| a.id != account.id);
    held.accounts.push(account.clone());
    held.active_account = Some(account.id.clone());
    held.save()?;
    Ok(account)
}

#[tauri::command]
async fn list_bedrock() -> Result<bedrock::VersionCatalog, String> {
    tauri::async_runtime::spawn_blocking(bedrock::fetch_catalog)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn download_bedrock(app: AppHandle, item: bedrock::VersionItem) -> Result<String, String> {
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        bedrock::download(&item, &|event| {
            let _ = app2.emit("bedrock-download", event);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn install_bedrock(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || bedrock::install_package(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn bedrock_installed() -> Option<String> {
    bedrock::installed()
}

#[tauri::command]
fn launch_bedrock() -> Result<(), String> {
    bedrock::launch()
}

#[tauri::command]
async fn search_modpacks(
    source: String,
    query: String,
    mc: String,
    loader: String,
    cf_key: String,
) -> Result<Vec<modrinth::PackHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        content::search_packs(&source, &query, &mc, &loader, &cf_key)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn apply_pack_info(
    held: &mut Settings,
    instance_id: &str,
    info: &modrinth::PackInfo,
    name: &str,
    pack_id: &str,
) -> Option<Instance> {
    let updated = held
        .instances
        .iter_mut()
        .find(|i| i.id == instance_id)
        .map(|slot| {
            slot.mc = info.mc.clone();
            slot.loader = info.loader.clone();
            slot.loader_version = info.loader_version.clone();
            slot.name = name.to_string();
            slot.pack_id = pack_id.to_string();
            slot.clone()
        });
    if updated.is_some() {
        let _ = held.save();
    }
    updated
}

#[tauri::command]
async fn install_modpack(
    app: AppHandle,
    state: State<'_, AppState>,
    source: String,
    project: String,
    name: String,
    ref_id: Option<String>,
    cf_key: Option<String>,
) -> Result<Instance, String> {
    let instance = create_instance(
        state.clone(),
        name.clone(),
        "1.21.1".into(),
        "fabric".into(),
        String::new(),
    )
    .await?;
    let dir = instances_dir().join(&instance.id);
    let app2 = app.clone();
    let emit = move |event: modrinth::PackEvent| {
        let _ = app2.emit("pack-progress", event);
    };
    let info = if source == "curseforge" {
        let key = cf_key.unwrap_or_default();
        let ref_id = ref_id.unwrap_or_default();
        let project2 = project.clone();
        tauri::async_runtime::spawn_blocking(move || {
            content::install_cf_pack(&project2, &ref_id, &dir, &key, &emit)
        })
        .await
        .map_err(|e| e.to_string())??
    } else {
        let project2 = project.clone();
        let (url, _file) =
            tauri::async_runtime::spawn_blocking(move || modrinth::newest_mrpack(&project2))
                .await
                .map_err(|e| e.to_string())??;
        tauri::async_runtime::spawn_blocking(move || modrinth::install_mrpack(&url, &dir, &emit))
            .await
            .map_err(|e| e.to_string())??
    };
    let mut held = lock(&state);
    if let Some(updated) = apply_pack_info(&mut held, &instance.id, &info, &name, &project) {
        return Ok(updated);
    }
    Ok(instance)
}

#[tauri::command]
async fn install_modpack_file(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<Instance, String> {
    let file_path = PathBuf::from(&path);
    let stem = file_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Imported modpack".into());
    let instance = create_instance(
        state.clone(),
        stem.clone(),
        "1.21.1".into(),
        "fabric".into(),
        String::new(),
    )
    .await?;
    let dir = instances_dir().join(&instance.id);
    let app2 = app.clone();
    let info = tauri::async_runtime::spawn_blocking(move || {
        modrinth::install_mrpack_file(&file_path, &dir, &|event| {
            let _ = app2.emit("pack-progress", event);
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    let pack_id = format!("local:{stem}");
    let mut held = lock(&state);
    if let Some(updated) = apply_pack_info(&mut held, &instance.id, &info, &stem, &pack_id) {
        return Ok(updated);
    }
    Ok(instance)
}

// ---------------------------------------------------------------------------
// Instance content (mods): list / toggle / remove / search / install
// ---------------------------------------------------------------------------

fn safe_child(dir: &Path, file: &str) -> Result<PathBuf, String> {
    if file.is_empty() || file.contains('/') || file.contains('\\') || file.contains("..") {
        return Err("Invalid file name".into());
    }
    Ok(dir.join(file))
}

#[tauri::command]
fn list_mods(instance_id: String) -> Result<Vec<Value>, String> {
    let mods_dir = instances_dir().join(&instance_id).join("mods");
    let mut out = Vec::new();
    for entry in fs::read_dir(&mods_dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_lowercase();
        if !(lower.ends_with(".jar") || lower.ends_with(".jar.disabled")) {
            continue;
        }
        out.push(json!({
            "file": name,
            "size": entry.metadata().map(|m| m.len()).unwrap_or(0),
            "enabled": !lower.ends_with(".disabled"),
        }));
    }
    out.sort_by(|a, b| {
        a["file"]
            .as_str()
            .unwrap_or("")
            .to_lowercase()
            .cmp(&b["file"].as_str().unwrap_or("").to_lowercase())
    });
    Ok(out)
}

#[tauri::command]
fn toggle_mod(instance_id: String, file: String) -> Result<(), String> {
    let mods_dir = instances_dir().join(&instance_id).join("mods");
    let src = safe_child(&mods_dir, &file)?;
    let dst = if file.to_lowercase().ends_with(".disabled") {
        PathBuf::from(file.trim_end_matches(".disabled"))
    } else {
        PathBuf::from(format!("{file}.disabled"))
    };
    let dst = safe_child(&mods_dir, &dst.to_string_lossy())?;
    fs::rename(&src, &dst).map_err(|e| format!("{}: {e}", src.display()))
}

#[tauri::command]
fn remove_mod(instance_id: String, file: String) -> Result<(), String> {
    let mods_dir = instances_dir().join(&instance_id).join("mods");
    let path = safe_child(&mods_dir, &file)?;
    fs::remove_file(&path).map_err(|e| format!("{}: {e}", path.display()))
}

#[tauri::command]
async fn search_mods(
    source: String,
    query: String,
    loader: String,
    mc: String,
    cf_key: String,
) -> Result<Vec<modrinth::ModHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        content::search_mods(&source, &query, &loader, &mc, &cf_key)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn install_mod(
    state: State<'_, AppState>,
    instance_id: String,
    source: String,
    project: String,
    ref_id: String,
    cf_key: String,
) -> Result<String, String> {
    let (loader, mc) = {
        let held = lock(&state);
        let inst = held
            .instances
            .iter()
            .find(|i| i.id == instance_id)
            .ok_or("No such instance")?;
        (inst.loader.clone(), inst.mc.clone())
    };
    let mods_dir = instances_dir().join(&instance_id).join("mods");
    tauri::async_runtime::spawn_blocking(move || {
        content::install_mod(&source, &project, &ref_id, &loader, &mc, &mods_dir, &cf_key)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------------------
// Skins
// ---------------------------------------------------------------------------

#[tauri::command]
async fn skin_lookup(name: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || accounts::lookup_skin(&name))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn fetch_data_url(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || accounts::fetch_data_url(&url))
        .await
        .map_err(|e| e.to_string())?
}

fn decode_png(data: &str) -> Result<Vec<u8>, String> {
    let payload = data
        .rsplit_once("base64,")
        .map(|(_, b)| b)
        .unwrap_or(data);
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|e| format!("Invalid image data: {e}"))
}

#[tauri::command]
async fn upload_skin(
    state: State<'_, AppState>,
    variant: String,
    png_base64: String,
) -> Result<Settings, String> {
    let png = decode_png(&png_base64)?;
    let (token, account_id) = {
        let held = lock(&state);
        let acc = held
            .active_account
            .as_ref()
            .and_then(|id| held.accounts.iter().find(|a| &a.id == id))
            .cloned()
            .ok_or("Add a Microsoft account first")?;
        if acc.kind != "microsoft" {
            return Err("Offline accounts cannot change their online skin — sign in with Microsoft".into());
        }
        (acc.access_token.clone(), acc.id.clone())
    };
    let profile = tauri::async_runtime::spawn_blocking(move || {
        accounts::upload_skin(&token, &variant, &png)
    })
    .await
    .map_err(|e| e.to_string())??;
    let skin_url = profile["skins"]
        .as_array()
        .and_then(|a| a.iter().find(|s| s["state"] == "ACTIVE").or_else(|| a.first()))
        .and_then(|s| s["url"].as_str())
        .map(String::from);
    let mut held = lock(&state);
    if let Some(acc) = held.accounts.iter_mut().find(|a| a.id == account_id) {
        acc.skin_url = skin_url;
    }
    held.save()?;
    Ok(held.clone())
}

#[tauri::command]
async fn reset_skin(state: State<'_, AppState>) -> Result<Settings, String> {
    let (token, account_id) = {
        let held = lock(&state);
        let acc = held
            .active_account
            .as_ref()
            .and_then(|id| held.accounts.iter().find(|a| &a.id == id))
            .cloned()
            .ok_or("Add a Microsoft account first")?;
        if acc.kind != "microsoft" {
            return Err("Offline accounts cannot reset their online skin".into());
        }
        (acc.access_token.clone(), acc.id.clone())
    };
    let profile = tauri::async_runtime::spawn_blocking(move || accounts::reset_skin(&token))
        .await
        .map_err(|e| e.to_string())??;
    let skin_url = profile["skins"]
        .as_array()
        .and_then(|a| a.iter().find(|s| s["state"] == "ACTIVE").or_else(|| a.first()))
        .and_then(|s| s["url"].as_str())
        .map(String::from);
    let mut held = lock(&state);
    if let Some(acc) = held.accounts.iter_mut().find(|a| a.id == account_id) {
        acc.skin_url = skin_url;
    }
    held.save()?;
    Ok(held.clone())
}

#[tauri::command]
async fn test_network() -> Value {
    let started = std::time::Instant::now();
    let result = tauri::async_runtime::spawn_blocking(|| {
        net::fetch("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json").map(|b| b.len())
    })
    .await;
    match result {
        Ok(Ok(bytes)) => json!({
            "ok": true,
            "ms": started.elapsed().as_millis() as u64,
            "bytes": bytes,
            "error": Value::Null,
        }),
        Ok(Err(e)) => json!({ "ok": false, "ms": started.elapsed().as_millis() as u64, "error": e }),
        Err(e) => json!({ "ok": false, "ms": started.elapsed().as_millis() as u64, "error": e.to_string() }),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let settings = Settings::load();
    net::set_proxy(settings.proxy.clone());
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            settings: Mutex::new(settings),
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            list_versions,
            java_list,
            system_info,
            list_loaders,
            create_instance,
            delete_instance,
            prepare_instance,
            launch_instance,
            add_offline_account,
            remove_account,
            set_active_account,
            microsoft_device_start,
            microsoft_device_poll,
            list_bedrock,
            download_bedrock,
            install_bedrock,
            bedrock_installed,
            launch_bedrock,
            search_modpacks,
            install_modpack,
            install_modpack_file,
            list_mods,
            toggle_mod,
            remove_mod,
            search_mods,
            install_mod,
            skin_lookup,
            fetch_data_url,
            upload_skin,
            reset_skin,
            test_network,
            ping,
            open_url
        ])
        .setup(|app| {
            let _ = app.get_webview_window("main");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running TuxCraft");
}

#[tauri::command]
fn ping() -> String {
    "pong".into()
}

/// Open an https link (e.g. Microsoft device-code page) in the user's browser.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only https links are allowed".into());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
