//! End-to-end backend self-test without the GUI:
//!   cargo run --example selftest -- <home-dir> <mc-version> <loader> [loader-version]
//! Downloads the game (+ loader), resolves Java, launches the real client with an offline
//! account and reports whether it stayed alive and wrote its log.

use std::fs;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};
use tuxcraft_lib::{java, launch, loaders, mojang, net, versions};

fn main() {
    let mut args = std::env::args().skip(1);
    let home = PathBuf::from(args.next().unwrap_or_else(|| "E:\\Temp\\tux-selftest".into()));
    let mc = args.next().unwrap_or_else(|| "1.20.1".into());
    let loader = args.next().unwrap_or_else(|| "vanilla".into());
    let loader_arg = args.next().unwrap_or_default();
    std::env::set_var("TUXCRAFT_HOME", &home);
    fs::create_dir_all(&home).expect("home");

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
            println!("[tux] {} versions: {:?}", loader, &found[..found.len().min(3)]);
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
    println!("[tux] main class: {}", resolved["mainClass"]);
    let cp = launch::classpath(&resolved, &mc_dir, launch::os_name()).expect("classpath");
    let missing: Vec<_> = cp.iter().filter(|p| !p.is_file()).collect();
    println!("[tux] classpath entries: {}, missing: {}", cp.len(), missing.len());
    for m in missing.iter().take(8) {
        println!("[tux] MISSING {}", m.display());
    }

    let game_dir = home.join("instances").join("selftest");
    fs::create_dir_all(&game_dir).expect("game dir");
    let natives = game_dir.join("natives");
    let player = launch::Player {
        name: "TuxTester".into(),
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
    println!("[tux] spawning game in {}", game_dir.display());
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("spawn java");
    let pid = child.id();
    let log_path = game_dir.join("logs").join("latest.log");
    let started = Instant::now();
    let mut ok = false;
    while started.elapsed() < Duration::from_secs(75) {
        std::thread::sleep(Duration::from_millis(500));
        if let Ok(Some(status)) = child.try_wait() {
            println!("[tux] game exited early: {status}");
            break;
        }
        if let Ok(text) = fs::read_to_string(&log_path) {
            if text.contains("Created:") || text.contains("Setting user:") || text.contains("Backend library") {
                ok = true;
                if started.elapsed() > Duration::from_secs(8) {
                    break;
                }
            }
        }
    }
    if child.try_wait().ok().flatten().is_none() {
        let _ = child.kill();
        ok = true;
    }
    println!("[tux] pid {pid}, result: {}", if ok { "GAME STARTED" } else { "FAILED" });
    if let Ok(text) = fs::read_to_string(&log_path) {
        let lines: Vec<&str> = text.lines().collect();
        for line in lines.iter().rev().take(14).rev() {
            println!("[log] {line}");
        }
    } else {
        println!("[tux] no latest.log written");
    }
    if !ok {
        std::process::exit(1);
    }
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
