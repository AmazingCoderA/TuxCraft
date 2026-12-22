# TuxCraft

A modern Minecraft launcher for Windows: **Java Edition** (Vanilla, Fabric, Quilt, Forge, NeoForge
and Modrinth `.mrpack` modpacks) and **Bedrock Edition** downloaded as ordinary builds from
Microsoft's CDN — no Store redirect.

Built with **Tauri 2** (Rust backend) + **React 18 / TypeScript / Vite** frontend.

![home](.shots/final-home.png)

## Features

- **Real Java game downloads** — official Mojang `version_manifest_v2.json`, client jar,
  libraries, natives, assets and log configs, every file SHA-1 verified, skipped when already
  present.
- **Automatic Java runtimes** — detects installed JDKs (JAVA_HOME, PATH, common folders) and
  otherwise downloads Mojang's matching runtime (Java 8 / 16 / 17 / 21 / 25).
- **Loaders** — Fabric and Quilt via their meta APIs; Forge and NeoForge via the official
  installer run headless (`--installClient`).
- **Modpacks** — search Modrinth, one-click install of the newest `.mrpack` (files with SHA-1
  checks + overrides); the pack's Minecraft version and loader dependencies are read from
  `modrinth.index.json`.
- **Bedrock builds** — version list from the community GDK database (direct `.msixvc` links +
  MD5) and legacy UWP builds whose `.appxbundle` link is resolved live through Microsoft's FE3
  delivery service; resumable download with progress, UWP install via `Add-AppxPackage`, launch
  through `minecraft://`.
- **Accounts** — offline nicknames (Java-compatible UUID v3) and real Microsoft sign-in via
  device code → Xbox Live → XSTS → Minecraft services; skin lookup through Mojang.
- **Networking** — optional HTTP / SOCKS5 proxy for every request, retries on flaky CDN TLS.
- **UI** — eight themes, accent colors, animations, glass design, custom title bar.

## Layout

```
E:\TuxCraft
├─ src\                 React UI (pages: Home, Versions, Accounts, Skins, Modpacks, Bedrock, Settings)
│  ├─ api.ts            typed bridge to Tauri commands (graceful demo fallback in a plain browser)
│  └─ store.tsx         app state, real launch/prepare/install flows, settings persistence
├─ src-tauri\           Rust backend
│  ├─ src\lib.rs        Tauri commands + settings (%APPDATA%\TuxCraft\settings.json)
│  ├─ src\mojang.rs     version files, libraries, assets, Java runtime (SHA-1 checked)
│  ├─ src\java.rs       Java detection / selection / install
│  ├─ src\versions.rs   version manifest
│  ├─ src\launch.rs     classpath, natives, arguments, process command
│  ├─ src\loaders.rs    Fabric / Quilt / Forge / NeoForge + mrpack overrides
│  ├─ src\modrinth.rs   modpack search + .mrpack install
│  ├─ src\accounts.rs   offline UUID, Microsoft device-code auth, skins
│  ├─ src\bedrock.rs    Bedrock catalog, FE3 resolve, download, install, launch
│  ├─ src\net.rs        HTTP + proxy + hashing helpers
│  └─ examples\selftest.rs  headless end-to-end check (download + launch, no GUI)
└─ dist\                production frontend build
```

Data directory: `%APPDATA%\TuxCraft` (override with `TUXCRAFT_HOME`):
`settings.json`, `minecraft/` (game files, libraries, assets, runtimes), `instances/<id>/`
(per-instance game folder: saves, mods, logs), `bedrock/` (downloaded packages), `cache/`.

## Build

Requirements: Node 20+, Rust stable (MSVC toolchain), WebView2 (ships with Windows 10/11).

```powershell
cd E:\TuxCraft
npm install
npm run build                      # type-check + dist/
cd src-tauri
cargo build --release              # -> target\release\tuxcraft.exe
```

Run in development: `npm run dev` (Vite on `127.0.0.1:5183`) and `cargo tauri dev`, or just run
the release exe (it embeds `dist/`).

Headless backend check:

```powershell
cargo run --release --example selftest -- E:\Temp\tux-selftest 1.20.1 fabric
```

## Notes on Bedrock

- **UWP `.appxbundle`** builds can be installed directly (`Add-AppxPackage`).
- **GDK `.msixvc`** packages are encrypted by Microsoft: TuxCraft downloads and MD5-verifies
  them (with resume), but installing them requires the Xbox app / Gaming Services. The launcher
  tells you where the file was saved.
- Launch uses the registered `minecraft://` protocol handler.

## Credits / licenses

- Network/launch/runtime modules adapted from
  [Horizon Offline Launcher](https://github.com/gerdaroot/Horizon-Offline-Launcher) (MIT).
- Bedrock catalog / FE3 download approach adapted from
  [Riyoway/BedrockDownloader](https://github.com/Riyoway/BedrockDownloader) (MIT), using
  [LiteLDev/minecraft-windows-gdk-version-db](https://github.com/LiteLDev/minecraft-windows-gdk-version-db)
  and the raythnetwork UWP database.
- Minecraft is a trademark of Mojang Studios / Microsoft. TuxCraft is not affiliated with Mojang.
