// Bridge between the TuxCraft UI and the Rust/Tauri backend.
// In plain browser dev mode (no Tauri runtime) every call is unavailable and the UI
// falls back to its built-in demo data.

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return tauriInvoke<T>(command, args);
}

export function listen<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  if (!isTauri) return Promise.resolve(() => {});
  return tauriListen<T>(event, (e) => handler(e.payload));
}

// ---- Backend shapes (serde) ----

export interface BackendAccount {
  id: string;
  name: string;
  type: "offline" | "microsoft" | string;
  uuid: string;
  access_token: string;
  xuid: string;
  skin_url: string | null;
  cape_url: string | null;
}

export interface BackendInstance {
  id: string;
  name: string;
  mc: string;
  loader: string;
  loader_version: string;
  version_id: string;
  kind: string;
  last_played: string | null;
  pack_id: string;
}

export interface BackendSettings {
  accounts: BackendAccount[];
  active_account: string | null;
  instances: BackendInstance[];
  memory_mb: number;
  java_home: string | null;
  proxy: string | null;
  theme: string;
  close_on_launch: boolean;
  language: string;
  cf_api_key: string | null;
}

export interface VersionInfo {
  id: string;
  kind: string;
  released: string;
}

export interface JavaRuntime {
  home: string;
  version: string;
  major: number;
  source: "mojang" | "installed" | string;
}

export interface SystemInfo {
  ramMb: number;
  os: string;
  arch: string;
}

export interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
}

export interface SetupProgress {
  kind: "log" | "done" | string;
  done: number;
  total: number;
  message: string;
}

export interface BedrockItem {
  version: string;
  short: string;
  kind: string;
  packageType: string;
  urls: string[];
  updateId: string | null;
  timestamp: number | null;
  md5: string | null;
}

export interface BedrockCatalog {
  items: BedrockItem[];
  source: string;
}

export interface BedrockDownloadEvent {
  kind: "started" | "progress" | "verifying" | "done" | string;
  dest: string;
  downloaded: number;
  total: number;
  message: string;
}

export interface PackHit {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon_url: string | null;
  downloads: number;
  follows: number;
  categories: string[];
  source: string;
  author: string;
  extra: string;
  ref_id: string;
  ref_name: string;
  mc: string;
  loader: string;
  loader_version: string;
}

export interface ModHit {
  id: string;
  title: string;
  description: string;
  icon_url: string | null;
  downloads: number;
  author: string;
  source: string;
  ref_id: string;
  ref_name: string;
}

export interface ModFile {
  file: string;
  size: number;
  enabled: boolean;
}

export interface PackEvent {
  kind: "started" | "progress" | "warning" | "done" | string;
  done: number;
  total: number;
  message: string;
}

export interface TestResult {
  ok: boolean;
  ms: number;
  error?: string | null;
  bytes?: number;
}

export interface SkinLookup {
  id?: string;
  name?: string;
  skin_url?: string | null;
  textures?: string;
}

export const api = {
  ping: () => invoke<string>("ping"),
  openUrl: (url: string) => invoke<void>("open_url", { url }),
  testNetwork: () => invoke<TestResult>("test_network"),
  getSettings: () => invoke<BackendSettings>("get_settings"),
  saveSettings: (settings: BackendSettings) =>
    invoke<BackendSettings>("save_settings", { settings }),
  listVersions: (includeSnapshots: boolean) =>
    invoke<VersionInfo[]>("list_versions", { includeSnapshots }),
  javaList: () => invoke<JavaRuntime[]>("java_list"),
  systemInfo: () => invoke<SystemInfo>("system_info"),
  listLoaders: (kind: string, mc: string) =>
    invoke<string[]>("list_loaders", { kind, mc }),
  createInstance: (name: string, mc: string, loader: string, loaderVersion: string) =>
    invoke<BackendInstance>("create_instance", {
      name,
      mc,
      loader,
      loaderVersion,
    }),
  deleteInstance: (id: string) => invoke<void>("delete_instance", { id }),
  prepareInstance: (id: string) =>
    invoke<BackendInstance>("prepare_instance", { id }),
  launchInstance: (id: string) => invoke<number>("launch_instance", { id }),
  addOfflineAccount: (name: string) =>
    invoke<BackendAccount>("add_offline_account", { name }),
  removeAccount: (id: string) =>
    invoke<BackendSettings>("remove_account", { id }),
  setActiveAccount: (id: string) =>
    invoke<BackendSettings>("set_active_account", { id }),
  microsoftDeviceStart: () => invoke<DeviceCode>("microsoft_device_start"),
  microsoftDevicePoll: (deviceCode: string) =>
    invoke<BackendAccount>("microsoft_device_poll", { deviceCode }),
  listBedrock: () => invoke<BedrockCatalog>("list_bedrock"),
  downloadBedrock: (item: BedrockItem) =>
    invoke<string>("download_bedrock", { item }),
  installBedrock: (path: string) => invoke<string>("install_bedrock", { path }),
  bedrockInstalled: () => invoke<string | null>("bedrock_installed"),
  launchBedrock: () => invoke<void>("launch_bedrock"),
  searchModpacks: (
    source: string,
    query: string,
    mc: string,
    loader: string,
    cfKey: string,
  ) =>
    invoke<PackHit[]>("search_modpacks", { source, query, mc, loader, cfKey }),
  installModpack: (
    source: string,
    project: string,
    name: string,
    refId: string,
    cfKey: string,
  ) =>
    invoke<BackendInstance>("install_modpack", {
      source,
      project,
      name,
      refId,
      cfKey,
    }),
  installModpackFile: (path: string) =>
    invoke<BackendInstance>("install_modpack_file", { path }),
  listMods: (instanceId: string) => invoke<ModFile[]>("list_mods", { instanceId }),
  toggleMod: (instanceId: string, file: string) =>
    invoke<void>("toggle_mod", { instanceId, file }),
  removeMod: (instanceId: string, file: string) =>
    invoke<void>("remove_mod", { instanceId, file }),
  searchMods: (
    source: string,
    query: string,
    loader: string,
    mc: string,
    cfKey: string,
  ) => invoke<ModHit[]>("search_mods", { source, query, loader, mc, cfKey }),
  installMod: (
    instanceId: string,
    source: string,
    project: string,
    refId: string,
    cfKey: string,
  ) =>
    invoke<string>("install_mod", {
      instanceId,
      source,
      project,
      refId,
      cfKey,
    }),
  skinLookup: (name: string) => invoke<SkinLookup>("skin_lookup", { name }),
  fetchDataUrl: (url: string) => invoke<string>("fetch_data_url", { url }),
  uploadSkin: (variant: string, pngBase64: string) =>
    invoke<BackendSettings>("upload_skin", { variant, pngBase64 }),
  resetSkin: () => invoke<BackendSettings>("reset_skin"),
};
