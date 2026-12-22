//! TuxCraft headless engine (CLI).
//!
//! Uses the exact same Rust modules as the desktop launcher (included by path from
//! `../src-tauri/src`) without the Tauri/WebView layer, so it builds and runs on every
//! desktop OS — Windows, Linux, macOS and FreeBSD/OpenBSD.
//!
//! Usage:
//!   tuxcraft-cli [--home DIR] [--no-launch] <minecraft-version> [loader] [loader-version]

#[path = "../../src-tauri/src/net.rs"]
mod net;
#[path = "../../src-tauri/src/versions.rs"]
mod versions;
#[path = "../../src-tauri/src/mojang.rs"]
mod mojang;
#[path = "../../src-tauri/src/java.rs"]
mod java;
#[path = "../../src-tauri/src/launch.rs"]
mod launch;
#[path = "../../src-tauri/src/loaders.rs"]
mod loaders;

use std::fs;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};

pub fn data_dir() -> PathBuf {
    let root = std::env::var_os("TUXCRAFT_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| dirs::data_dir().map(|d| d.join("TuxCraft")))
        .unwrap_or_else(|| PathBuf::from("TuxCraft"));
    let _ = fs::create_dir_all(&root);
    root
}

fn main() {
    let mut args = std::env::args().skip(1).peekable();
    let mut home_override: Option<String> = None;
    let mut no_launch = false;
    while let Some(a) = args.peek() {
        match a.as_str() {
            "--home" => {
                args.next();
                home_override = args.next();
            }
            "--no-launch" => {
                no_launch = true;
                args.next();
            }
            "--help" | "-h" => {
                println!("tuxcraft-cli [--home DIR] [--no-launch] <minecraft-version> [loader] [loader-version]");
                println!("  loader: vanilla (default) | fabric | quilt | forge | neoforge");
                return;
            }
            _ => break,
        }
    }
    let mc = args.next().unwrap_or_else(|| "1.20.1".into());
    let loader = args.next().unwrap_or_else(|| "vanilla".into());
    let loader_arg = args.next().unwrap_or_default();

    let home = home_override
        .map(PathBuf::from)
        .unwrap_or_else(data_dir);
    fs::create_dir_all(&home).expect("home dir");
    let log = |m: String| println!("[tux] {m}");
    let mc_dir = home.join("minecraft");
    let fetch = |url: &str| net::fetch(url);

    let t0 = Instant::now();
    let list = versions::load().expect("version manifest");
    let version = list.find(&mc).expect("version in manifest");
    println!("[tux] manifest ok: {} ({})", version.id, version.url);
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
    )
    .expect("download game");
    println!("[tux] game files ready in {:.1}s", t0.elapsed().as_secs_f32());

    let mut version_id = mc.clone();
    let mut loader_version = loader_arg;
    if loader != "vanilla" {
        if loader_version.is_empty() {
            let found = match loader.as_str() {
                "fabric" | "quilt" => loaders::list(&loader, &mc).expect("loader list"),
                "forge" => loaders::list_forge(&mc).expect("forge list"),
                "neoforge" => loaders::list_neoforge(&mc).expect("neoforge list"),
                _ => panic!("unknown loader"),
            };
            loader_version = found.into_iter().next().expect("no loader versions");
        }
        let installed = match loader.as_str() {
            "fabric" | "quilt" => {
                loaders::install_meta(&loader, &mc, &loader_version, &mc_dir, &log)
                    .expect("install meta loader")
            }
            "forge" | "neoforge" => {
                let vanilla_json = launch::read(
                    &mc_dir.join("versions").join(&mc).join(format!("{mc}.json")),
                )
                .expect("vanilla json");
                let need = java::Need::of(&vanilla_json);
                let runtime = ensure_java(&need, &log);
                loaders::install_forge(
                    &loader,
                    &mc,
                    &loader_version,
                    &mc_dir,
                    &runtime.java(),
                    &log,
                )
                .expect("install forge")
            }
            _ => panic!("unknown loader"),
        };
        version_id = installed;
    }

    let profile_path = mc_dir
        .join("versions")
        .join(&version_id)
        .join(format!("{version_id}.json"));
    let profile = launch::read(&profile_path).expect("profile json");
    let resolved = launch::resolve(profile, &mc_dir).expect("resolve profile");
    let need = java::Need::of(&resolved);
    let runtime = ensure_java(&need, &log);
    println!(
        "[tux] java: {} ({}), major {}",
        runtime.home.display(),
        runtime.version,
        runtime.major
    );
    let cp = launch::classpath(&resolved, &mc_dir, launch::os_name()).expect("classpath");
    let missing = cp.iter().filter(|p| !p.is_file()).count();
    println!("[tux] classpath entries: {}, missing: {}", cp.len(), missing);
    if no_launch {
        println!("[tux] --no-launch: done");
        return;
    }

    let game_dir = home.join("instances").join("cli");
    fs::create_dir_all(&game_dir).expect("game dir");
    let natives = game_dir.join("natives");
    let player = launch::Player {
        name: std::env::var("TUXCRAFT_NICK").unwrap_or_else(|_| "TuxTester".into()),
        uuid: "0123456789abcdef0123456789abcdef".into(),
        token: "0".into(),
        xuid: String::new(),
        online: false,
    };
    let mut command = launch::command(
        &resolved,
        &launch::Launch {
            minecraft: &mc_dir,
            game_dir: &game_dir,
            natives: &natives,
            java: &runtime.java(),
            memory_mb: 2048,
            jvm_args: &["-XX:+UseG1GC".into(), "-Dfile.encoding=UTF-8".into()],
            player: &player,
            os: launch::os_name(),
            window: None,
            server: None,
        },
    )
    .expect("build command");
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("spawn java");
    println!("[tux] spawned game pid {}", child.id());
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(60) {
        std::thread::sleep(Duration::from_millis(500));
        if let Ok(Some(status)) = child.try_wait() {
            eprintln!("[tux] game exited: {status}");
            std::process::exit(1);
        }
        if game_dir.join("logs").join("latest.log").is_file() && started.elapsed() > Duration::from_secs(10) {
            break;
        }
    }
    let _ = child.kill();
    println!("[tux] OK");
}

fn ensure_java(need: &java::Need, log: &dyn Fn(String)) -> java::Runtime {
    let installed = java::installed();
    let mojang_rt = java::mojang_runtimes(&java::runtimes_dir());
    if let Ok(Some(r)) = java::pick(need, None, &mojang_rt, &installed) {
        return r;
    }
    log(format!("Downloading Java {} from Mojang", need.major));
    java::install(need, log).expect("install java")
}
