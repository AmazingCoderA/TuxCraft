import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  Account,
  Edition,
  LaunchState,
  ModFile,
  Settings,
  TaskState,
  ThemeId,
  Version,
} from "./types";
import { THEMES, VERSIONS as DEMO_VERSIONS } from "./data";
import {
  api,
  isTauri,
  listen,
  type BackendAccount,
  type BackendInstance,
  type BackendSettings,
  type DeviceCode,
  type JavaRuntime,
  type ModHit,
  type PackEvent,
  type PackHit,
  type SetupProgress,
  type SystemInfo,
  type VersionInfo,
} from "./api";

const STORAGE_KEY = "tuxcraft:state:v1";

const DEFAULT_SETTINGS: Settings = {
  ramMin: 2,
  ramMax: 8,
  javaPath: "",
  proxyHost: "",
  proxyPort: "8080",
  proxyType: "http",
  language: "Русский",
  animations: true,
  discordRpc: true,
  closeOnPlay: false,
  autoUpdate: true,
  cfApiKey: "",
};

const DEFAULT_ACCOUNTS: Account[] = [
  { id: "acc-steve", name: "Steve", type: "offline", color: "#7c6cff" },
  { id: "acc-tuxcraft", name: "TuxCraftPlayer", type: "microsoft", color: "#33d6ff" },
];

const BEDROCK_VERSION: Version = {
  id: "bedrock",
  name: "Bedrock (Windows)",
  edition: "bedrock",
  tag: "Bedrock",
  date: "Windows x64",
  size: "~1 GB",
  blurb: "Bedrock builds downloaded directly from Microsoft's CDN — no Store redirect.",
  loader: "Bedrock",
};

interface Persisted {
  accounts: Account[];
  activeAccountId: string;
  theme: ThemeId;
  accent: string | null;
  settings: Settings;
  installedVersions: string[];
  installedModpacks: string[];
  selectedVersion: string;
}

interface Toast {
  id: number;
  message: string;
}

export interface PlayOptions {
  loader?: string;
  loaderVersion?: string;
}

interface ProgressFn {
  (percent: number, stage: string): void;
}

export interface InstallPackOptions {
  source: "modrinth" | "curseforge";
  project: string;
  name: string;
  refId?: string;
  icon?: string | null;
}

interface TuxCraftContextValue {
  backend: boolean;
  accounts: Account[];
  activeAccountId: string;
  hideServer: boolean;
  setHideServer: (v: boolean) => void;
  theme: ThemeId;
  accent: string | null;
  settings: Settings;
  installedVersions: string[];
  installedModpacks: string[];
  selectedVersion: string;
  versions: Version[];
  versionsLoading: boolean;
  instances: BackendInstance[];
  javaRuntimes: JavaRuntime[];
  systemInfo: SystemInfo | null;
  task: TaskState | null;
  page: string;
  setPage: (p: string) => void;
  launch: LaunchState | null;
  play: (
    versionId: string,
    name: string,
    edition: Edition,
    options?: PlayOptions,
  ) => void;
  playInstance: (instanceId: string) => void;
  cancelLaunch: () => void;
  prepareJava: (
    versionId: string,
    name: string,
    loader: string,
    loaderVersion: string,
    onProgress?: ProgressFn,
  ) => Promise<string | null>;
  installModpack: (
    options: InstallPackOptions,
    onProgress?: ProgressFn,
  ) => Promise<BackendInstance | null>;
  installPackFile: (path: string, onProgress?: ProgressFn) => Promise<BackendInstance | null>;
  removeInstance: (id: string) => Promise<void>;
  searchModpacks: (
    source: "modrinth" | "curseforge",
    query: string,
    mc: string,
    loader: string,
  ) => Promise<PackHit[]>;
  listMods: (instanceId: string) => Promise<ModFile[]>;
  toggleMod: (instanceId: string, file: string) => Promise<void>;
  removeMod: (instanceId: string, file: string) => Promise<void>;
  searchMods: (
    source: "modrinth" | "curseforge",
    query: string,
    loader: string,
    mc: string,
  ) => Promise<ModHit[]>;
  addMod: (
    instanceId: string,
    source: "modrinth" | "curseforge",
    project: string,
    refId: string,
  ) => Promise<string | null>;
  syncSettings: () => Promise<BackendSettings | null>;
  setTask: (task: TaskState | null) => void;
  reloadVersions: () => Promise<void>;
  reloadJava: () => Promise<void>;
  setTheme: (t: ThemeId) => void;
  cycleTheme: () => void;
  setAccent: (a: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  addAccount: (
    name: string,
    type: "offline" | "microsoft",
    color?: string,
  ) => Promise<boolean>;
  deleteAccount: (id: string) => void;
  setActiveAccount: (id: string) => void;
  microsoftStart: () => Promise<DeviceCode | null>;
  microsoftPoll: (deviceCode: string) => Promise<"pending" | "ok" | "error">;
  setSelectedVersion: (id: string) => void;
  markInstalled: (id: string) => void;
  markModpackInstalled: (id: string) => void;
  toasts: Toast[];
  pushToast: (message: string) => void;
  resetAll: () => void;
}

const TuxCraftContext = createContext<TuxCraftContextValue | null>(null);

const ACCOUNT_COLORS = ["#7c6cff", "#33d6ff", "#34e3a0", "#ff7a3d", "#ff6bcb", "#ffd447"];

const THEME_IDS: ThemeId[] = [
  "midnight",
  "aurora",
  "cyber",
  "sunset",
  "candy",
  "mono",
  "forest",
  "ocean",
];

function isThemeId(value: string): value is ThemeId {
  return (THEME_IDS as string[]).includes(value);
}

function loadPersisted(): Persisted {
  const fallback: Persisted = {
    accounts: DEFAULT_ACCOUNTS,
    activeAccountId: DEFAULT_ACCOUNTS[1].id,
    theme: "midnight",
    accent: null,
    settings: DEFAULT_SETTINGS,
    installedVersions: ["1.20.1", "1.21.11"],
    installedModpacks: ["fabulously"],
    selectedVersion: "1.21.11",
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    return {
      accounts:
        Array.isArray(parsed.accounts) && parsed.accounts.length > 0
          ? parsed.accounts
          : fallback.accounts,
      activeAccountId: parsed.activeAccountId ?? fallback.activeAccountId,
      theme: parsed.theme ?? fallback.theme,
      accent: typeof parsed.accent === "string" ? parsed.accent : null,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      installedVersions: Array.isArray(parsed.installedVersions)
        ? parsed.installedVersions
        : fallback.installedVersions,
      installedModpacks: Array.isArray(parsed.installedModpacks)
        ? parsed.installedModpacks
        : fallback.installedModpacks,
      selectedVersion: parsed.selectedVersion ?? fallback.selectedVersion,
    };
  } catch {
    return fallback;
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function mapVersion(v: VersionInfo): Version {
  const snapshot = v.kind !== "release";
  return {
    id: v.id,
    name: v.id,
    edition: "java",
    tag: snapshot ? "Snapshot" : "Release",
    date: formatDate(v.released),
    size: snapshot ? "snapshot" : "auto",
    blurb: snapshot
      ? `Minecraft ${v.id} ${v.kind} build. Experimental.`
      : `Minecraft Java Edition ${v.id}. Vanilla or with Fabric, Forge, NeoForge, Quilt.`,
    loader: "Vanilla",
  };
}

function parseProxy(spec: string | null): {
  type: "http" | "socks5";
  host: string;
  port: string;
} {
  if (!spec) return { type: "http", host: "", port: "8080" };
  const match = spec.match(/^(socks5h?|socks4|http|https):\/\/(?:[^@]*@)?([^:/]+):?(\d+)?/i);
  if (!match) return { type: "http", host: spec, port: "8080" };
  const socks = match[1].toLowerCase().startsWith("socks");
  return {
    type: socks ? "socks5" : "http",
    host: match[2],
    port: match[3] ?? (socks ? "1080" : "8080"),
  };
}

function mapAccount(a: BackendAccount, index: number): Account {
  return {
    id: a.id,
    name: a.name,
    type: a.type === "microsoft" ? "microsoft" : "offline",
    color: ACCOUNT_COLORS[index % ACCOUNT_COLORS.length],
    uuid: a.uuid,
    skinUrl: a.skin_url,
    capeUrl: a.cape_url,
  };
}

export function TuxCraftProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(loadPersisted, []);
  const [accounts, setAccounts] = useState<Account[]>(initial.accounts);
  const [activeAccountId, setActiveAccountId] = useState(initial.activeAccountId);
  const [theme, setThemeState] = useState<ThemeId>(initial.theme);
  const [accent, setAccent] = useState<string | null>(initial.accent);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [installedVersions, setInstalledVersions] = useState<string[]>(initial.installedVersions);
  const [installedModpacks, setInstalledModpacks] = useState<string[]>(initial.installedModpacks);
  const [selectedVersion, setSelectedVersion] = useState(initial.selectedVersion);
  const [versions, setVersions] = useState<Version[]>(() => (isTauri ? [] : [...DEMO_VERSIONS]));
  const [versionsLoading, setVersionsLoading] = useState(isTauri);
  const [instances, setInstances] = useState<BackendInstance[]>([]);
  const instancesRef = useRef<BackendInstance[]>([]);
  const [javaRuntimes, setJavaRuntimes] = useState<JavaRuntime[]>([]);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [task, setTask] = useState<TaskState | null>(null);
  const [hideServer, setHideServerState] = useState(
    () => localStorage.getItem("tuxcraft:hideServer") === "1",
  );
  const setHideServer = useCallback((v: boolean) => {
    setHideServerState(v);
    try {
      localStorage.setItem("tuxcraft:hideServer", v ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);
  const [page, setPageState] = useState(() => {
    const hash = window.location.hash.replace("#", "");
    return hash || "home";
  });
  const setPage = useCallback((next: string) => {
    setPageState(next);
    if (window.location.hash !== `#${next}`) window.location.hash = next;
  }, []);

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.replace("#", "");
      setPageState(hash || "home");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const [launch, setLaunch] = useState<LaunchState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const launchTimer = useRef<number | null>(null);
  const toastId = useRef(0);
  const backendRef = useRef<BackendSettings | null>(null);
  const initializedRef = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const playSeq = useRef(0);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    if (accent) {
      root.style.setProperty("--accent", accent);
      root.style.setProperty("--accent-2", `color-mix(in srgb, ${accent} 62%, #8b5cf6)`);
    } else {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-2");
    }
  }, [theme, accent]);

  useEffect(() => {
    document.documentElement.classList.toggle("no-anim", !settings.animations);
  }, [settings.animations]);

  useEffect(() => {
    const persisted: Persisted = {
      accounts,
      activeAccountId,
      theme,
      accent,
      settings,
      installedVersions,
      installedModpacks,
      selectedVersion,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      /* ignore */
    }
  }, [
    accounts,
    activeAccountId,
    theme,
    accent,
    settings,
    installedVersions,
    installedModpacks,
    selectedVersion,
  ]);

  const pushToast = useCallback((message: string) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const applyBackend = useCallback((b: BackendSettings, syncSettings = true) => {
    backendRef.current = b;
    const mapped = b.accounts.map(mapAccount);
    setAccounts(mapped);
    setActiveAccountId(b.active_account ?? mapped[0]?.id ?? "");
    instancesRef.current = b.instances.filter((i) => i.mc !== "bedrock");
    setInstances(instancesRef.current);
    setInstalledVersions(
      Array.from(
        new Set(
          instancesRef.current
            .filter((i) => i.version_id && i.mc !== "bedrock" && !i.pack_id)
            .map((i) => i.mc),
        ),
      ),
    );
    const proxy = parseProxy(b.proxy);
    const ramMax = Math.max(2, Math.min(32, Math.round((b.memory_mb || 4096) / 1024)));
    if (syncSettings) {
      setSettings((prev) => ({
        ...prev,
        ramMax,
        ramMin: Math.min(prev.ramMin || 2, ramMax - 1),
        javaPath: b.java_home ?? "",
        proxyType: proxy.type,
        proxyHost: proxy.host,
        proxyPort: proxy.port,
        closeOnPlay: b.close_on_launch,
        cfApiKey: b.cf_api_key ?? "",
        language:
          b.language === "ru"
            ? "Русский"
            : b.language === "en"
              ? "English"
              : b.language || prev.language,
      }));
    }
    if (isThemeId(b.theme)) setThemeState(b.theme);
  }, []);

  const syncSettings = useCallback(async (): Promise<BackendSettings | null> => {
    if (!isTauri) return null;
    try {
      const fresh = await api.getSettings();
      applyBackend(fresh, false);
      return fresh;
    } catch {
      return null;
    }
  }, [applyBackend]);

  const reloadVersions = useCallback(async () => {
    if (!isTauri) return;
    setVersionsLoading(true);
    try {
      const list = await api.listVersions(true);
      setVersions([...list.slice(0, 120).map(mapVersion), BEDROCK_VERSION]);
    } catch (e) {
      pushToast(`Version manifest failed: ${e}`);
    } finally {
      setVersionsLoading(false);
    }
  }, [pushToast]);

  const reloadJava = useCallback(async () => {
    if (!isTauri) return;
    try {
      setJavaRuntimes(await api.javaList());
    } catch {
      /* optional */
    }
  }, []);

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    (async () => {
      try {
        const b = await api.getSettings();
        if (cancelled) return;
        applyBackend(b);
        initializedRef.current = true;
        if (b.instances[0]?.mc && b.instances[0].mc !== "bedrock") {
          setSelectedVersion(b.instances[0].mc);
        }
      } catch (e) {
        pushToast(`Backend unavailable: ${e}`);
      }
      const [list, runtimes, sys] = await Promise.allSettled([
        api.listVersions(true),
        api.javaList(),
        api.systemInfo(),
      ]);
      if (cancelled) return;
      if (list.status === "fulfilled") {
        setVersions([...list.value.slice(0, 120).map(mapVersion), BEDROCK_VERSION]);
      } else {
        pushToast(`Version manifest failed: ${list.reason}`);
        setVersions([BEDROCK_VERSION]);
      }
      setVersionsLoading(false);
      if (runtimes.status === "fulfilled") setJavaRuntimes(runtimes.value);
      if (sys.status === "fulfilled") setSystemInfo(sys.value);
      await reloadJava();
    })();
    return () => {
      cancelled = true;
    };
  }, [applyBackend, pushToast, reloadJava]);

  // Persist settings to %APPDATA%\TuxCraft\settings.json (debounced).
  useEffect(() => {
    if (!isTauri || !initializedRef.current || !backendRef.current) return;
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const base = backendRef.current;
      if (!base) return;
      const host = settings.proxyHost.trim();
      const port =
        settings.proxyPort.trim() || (settings.proxyType === "socks5" ? "1080" : "8080");
      const payload: BackendSettings = {
        ...base,
        memory_mb: Math.round(settings.ramMax * 1024),
        java_home: settings.javaPath.trim() || null,
        proxy: host
          ? `${settings.proxyType === "socks5" ? "socks5" : "http"}://${host}:${port}`
          : null,
        theme,
        close_on_launch: settings.closeOnPlay,
        cf_api_key: settings.cfApiKey.trim() || null,
        language:
          settings.language === "Русский"
            ? "ru"
            : settings.language === "English"
              ? "en"
              : settings.language,
      };
      api
        .saveSettings(payload)
        .then((saved) => {
          backendRef.current = saved;
        })
        .catch((e) => pushToast(`Settings not saved: ${e}`));
    }, 450);
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    };
  }, [settings, theme, pushToast]);

  const cancelLaunch = useCallback(() => {
    playSeq.current += 1;
    if (launchTimer.current !== null) {
      window.clearInterval(launchTimer.current);
      launchTimer.current = null;
    }
    setLaunch(null);
  }, []);

  /** Download game/loader/Java for an existing instance and return its id on success. */
  const prepareInstanceFlow = useCallback(
    async (
      inst: BackendInstance,
      label: string,
      onProgress?: ProgressFn,
      launchVersionId?: string,
    ): Promise<string | null> => {
      let current = 3;
      let stage = "Checking files";
      onProgress?.(current, stage);
      const unlisten = await listen<SetupProgress>("setup-progress", (p) => {
        if (p.kind === "log") {
          stage = p.message;
          onProgress?.(current, stage);
          setLaunch((prev) =>
            prev && prev.versionId === (launchVersionId ?? inst.mc)
              ? { ...prev, stage: p.message }
              : prev,
          );
        } else if (p.kind === "done") {
          current = Math.max(current, 96);
        }
      });
      const timer = window.setInterval(() => {
        current = Math.min(95, current + Math.max(0.5, (96 - current) * 0.04));
        onProgress?.(current, stage);
        setLaunch((prev) =>
          prev && prev.versionId === (launchVersionId ?? inst.mc)
            ? { ...prev, progress: current, stage }
            : prev,
        );
      }, 250);
      try {
        const updated = await api.prepareInstance(inst.id);
        instancesRef.current = instancesRef.current.map((i) =>
          i.id === updated.id ? updated : i,
        );
        setInstances(instancesRef.current);
        if (!updated.pack_id) {
          setInstalledVersions((prev) =>
            prev.includes(updated.mc) ? prev : [...prev, updated.mc],
          );
        }
        onProgress?.(100, "Installed");
        return updated.id;
      } catch (e) {
        pushToast(`${label}: ${e}`);
        return null;
      } finally {
        window.clearInterval(timer);
        unlisten();
      }
    },
    [pushToast],
  );

  const prepareJava = useCallback(
    async (
      versionId: string,
      name: string,
      loader: string,
      loaderVersion: string,
      onProgress?: ProgressFn,
    ): Promise<string | null> => {
      if (!isTauri) return null;
      const loaderKind =
        loader && loader.toLowerCase() !== "vanilla" ? loader.toLowerCase() : "vanilla";
      const matches = (i: BackendInstance) =>
        i.mc === versionId &&
        i.loader === loaderKind &&
        (loaderKind === "vanilla" || !loaderVersion || i.loader_version === loaderVersion) &&
        !i.pack_id;
      let inst = instancesRef.current.find(matches);
      try {
        if (!inst) {
          inst = await api.createInstance(name, versionId, loaderKind, loaderVersion);
          instancesRef.current = [...instancesRef.current, inst];
          setInstances(instancesRef.current);
        }
      } catch (e) {
        pushToast(`Cannot create instance: ${e}`);
        return null;
      }
      return prepareInstanceFlow(inst, name, onProgress);
    },
    [prepareInstanceFlow, pushToast],
  );

  const runLaunch = useCallback(
    async (inst: BackendInstance, name: string, launchId: string, seq: number) => {
      if (seq !== playSeq.current) return;
      setLaunch((prev) =>
        prev ? { ...prev, progress: Math.max(prev.progress, 92), stage: "Launching" } : prev,
      );
      try {
        await api.launchInstance(inst.id);
        if (seq !== playSeq.current) return;
        setLaunch({ versionId: launchId, name, edition: "java", progress: 100, stage: "Game launched" });
        pushToast(`${name} launched`);
        const fresh = await syncSettings();
        if (fresh) {
          instancesRef.current = fresh.instances.filter((i) => i.mc !== "bedrock");
          setInstances(instancesRef.current);
        }
      } catch (e) {
        if (seq !== playSeq.current) return;
        pushToast(`Launch failed: ${e}`);
        setLaunch(null);
      }
    },
    [pushToast, syncSettings],
  );

  const play = useCallback(
    (versionId: string, name: string, edition: Edition, options?: PlayOptions) => {
      if (launchTimer.current !== null) {
        window.clearInterval(launchTimer.current);
        launchTimer.current = null;
      }
      if (!isTauri) {
        setLaunch({ versionId, name, edition, progress: 0, stage: "Checking files" });
        let progress = 0;
        launchTimer.current = window.setInterval(() => {
          progress = Math.min(100, progress + Math.random() * 5 + 1.2);
          const stage =
            progress < 30
              ? "Checking files"
              : progress < 75
                ? "Downloading assets"
                : progress < 100
                  ? "Launching"
                  : "Game launched";
          setLaunch({ versionId, name, edition, progress, stage });
          if (progress >= 100 && launchTimer.current !== null) {
            window.clearInterval(launchTimer.current);
            launchTimer.current = null;
          }
        }, 110);
        return;
      }

      const seq = ++playSeq.current;
      if (edition === "bedrock" || versionId === "bedrock") {
        (async () => {
          try {
            await api.launchBedrock();
            if (seq !== playSeq.current) return;
            setLaunch({ versionId, name, edition: "bedrock", progress: 100, stage: "Game launched" });
            pushToast("Opening Minecraft Bedrock via minecraft://");
          } catch (e) {
            pushToast(`Bedrock launch failed: ${e}`);
            setLaunch(null);
          }
        })();
        return;
      }

      setLaunch({ versionId, name, edition, progress: 2, stage: "Checking files" });
      (async () => {
        const loaderKind =
          options?.loader && options.loader.toLowerCase() !== "vanilla"
            ? options.loader.toLowerCase()
            : "vanilla";
        const loaderVersion = options?.loaderVersion ?? "";
        const matches = (i: BackendInstance) =>
          i.mc === versionId &&
          i.loader === loaderKind &&
          (loaderKind === "vanilla" || !loaderVersion || i.loader_version === loaderVersion) &&
          !i.pack_id;

        const inst = instancesRef.current.find((i) => matches(i) && i.version_id !== "");
        if (inst) {
          void runLaunch(inst, name, versionId, seq);
          return;
        }
        const preparedId = await prepareJava(versionId, name, loaderKind, loaderVersion, (p, st) =>
          setLaunch((prev) =>
            prev && prev.versionId === versionId ? { ...prev, progress: p, stage: st } : prev,
          ),
        );
        if (!preparedId || seq !== playSeq.current) return;
        const ready = instancesRef.current.find((i) => i.id === preparedId);
        if (ready) void runLaunch(ready, name, versionId, seq);
      })();
    },
    [prepareJava, runLaunch, pushToast],
  );

  const playInstance = useCallback(
    (instanceId: string) => {
      const inst = instancesRef.current.find((i) => i.id === instanceId);
      if (!inst) {
        pushToast("Instance not found");
        return;
      }
      if (!isTauri) return;
      if (launchTimer.current !== null) {
        window.clearInterval(launchTimer.current);
        launchTimer.current = null;
      }
      const seq = ++playSeq.current;
      const name = inst.name;
      setLaunch({ versionId: inst.id, name, edition: "java", progress: 2, stage: "Checking files" });
      (async () => {
        let ready = inst;
        if (!ready.version_id) {
          const preparedId = await prepareInstanceFlow(ready, name, (p, st) =>
            setLaunch((prev) =>
              prev && prev.versionId === inst.id ? { ...prev, progress: p, stage: st } : prev,
            ),
            inst.id,
          );
          if (!preparedId || seq !== playSeq.current) return;
          const fresh = instancesRef.current.find((i) => i.id === inst.id);
          if (!fresh) return;
          ready = fresh;
        }
        void runLaunch(ready, name, inst.id, seq);
      })();
    },
    [prepareInstanceFlow, pushToast, runLaunch],
  );

  const installModpack = useCallback(
    async (
      options: InstallPackOptions,
      onProgress?: ProgressFn,
    ): Promise<BackendInstance | null> => {
      if (!isTauri) return null;
      const label = options.name;
      const cfKey = settings.cfApiKey.trim();
      let last = 4;
      let stage = "Resolving pack…";
      setTask({ label, stage, progress: last, kind: "modpack", icon: options.icon ?? null });
      onProgress?.(last, stage);
      const unlisten = await listen<PackEvent>("pack-progress", (ev) => {
        if (ev.kind === "started") {
          stage = ev.message || "Downloading modpack";
          last = Math.max(last, 8);
        } else if (ev.kind === "done") {
          last = 100;
          stage = ev.message || "Installed";
        } else if (ev.kind === "warning") {
          stage = ev.message;
        } else if (ev.total > 0) {
          last = Math.min(99, Math.max(last, 10 + (ev.done / ev.total) * 88));
          stage = `${ev.done}/${ev.total} · ${ev.message}`;
        } else {
          last = Math.min(90, last + 3);
        }
        setTask({ label, stage, progress: last, kind: "modpack", icon: options.icon ?? null });
        onProgress?.(last, stage);
      });
      try {
        const inst = await api.installModpack(
          options.source,
          options.project,
          options.name,
          options.refId ?? "",
          cfKey,
        );
        onProgress?.(100, "Installed");
        setTask({ label, stage: "Installed", progress: 100, kind: "modpack", icon: options.icon ?? null });
        window.setTimeout(() => setTask((t) => (t && t.label === label && t.progress >= 100 ? null : t)), 2200);
        const fresh = await syncSettings();
        if (fresh) {
          instancesRef.current = fresh.instances.filter((i) => i.mc !== "bedrock");
          setInstances(instancesRef.current);
        } else {
          instancesRef.current = [...instancesRef.current, inst];
          setInstances(instancesRef.current);
        }
        return inst;
      } catch (e) {
        pushToast(`${options.name}: ${e}`);
        setTask(null);
        return null;
      } finally {
        unlisten();
      }
    },
    [pushToast, settings.cfApiKey, syncSettings],
  );

  const installPackFile = useCallback(
    async (path: string, onProgress?: ProgressFn): Promise<BackendInstance | null> => {
      if (!isTauri) return null;
      const fileName = path.split(/[\\/]/).pop() ?? "modpack.mrpack";
      const label = fileName.replace(/\.(mrpack|zip)$/i, "");
      let last = 4;
      let stage = "Reading pack…";
      setTask({ label, stage, progress: last, kind: "modpack", icon: null });
      onProgress?.(last, stage);
      const unlisten = await listen<PackEvent>("pack-progress", (ev) => {
        if (ev.kind === "started") {
          stage = ev.message || "Installing";
          last = Math.max(last, 8);
        } else if (ev.kind === "done") {
          last = 100;
          stage = ev.message || "Installed";
        } else if (ev.kind === "warning") {
          stage = ev.message;
        } else if (ev.total > 0) {
          last = Math.min(99, Math.max(last, 10 + (ev.done / ev.total) * 88));
          stage = `${ev.done}/${ev.total} · ${ev.message}`;
        } else {
          last = Math.min(90, last + 3);
        }
        setTask({ label, stage, progress: last, kind: "modpack", icon: null });
        onProgress?.(last, stage);
      });
      try {
        const inst = await api.installModpackFile(path);
        onProgress?.(100, "Installed");
        setTask({ label, stage: "Installed", progress: 100, kind: "modpack", icon: null });
        window.setTimeout(() => setTask((t) => (t && t.label === label && t.progress >= 100 ? null : t)), 2200);
        const fresh = await syncSettings();
        if (fresh) {
          instancesRef.current = fresh.instances.filter((i) => i.mc !== "bedrock");
          setInstances(instancesRef.current);
        } else {
          instancesRef.current = [...instancesRef.current, inst];
          setInstances(instancesRef.current);
        }
        return inst;
      } catch (e) {
        pushToast(`${label}: ${e}`);
        setTask(null);
        return null;
      } finally {
        unlisten();
      }
    },
    [pushToast, syncSettings],
  );

  const removeInstance = useCallback(
    async (id: string) => {
      if (!isTauri) return;
      try {
        await api.deleteInstance(id);
        const fresh = await syncSettings();
        if (fresh) {
          instancesRef.current = fresh.instances.filter((i) => i.mc !== "bedrock");
          setInstances(instancesRef.current);
          setInstalledVersions(
            Array.from(
              new Set(
                instancesRef.current
                  .filter((i) => i.version_id && !i.pack_id)
                  .map((i) => i.mc),
              ),
            ),
          );
        }
        pushToast("Instance removed");
      } catch (e) {
        pushToast(String(e));
      }
    },
    [pushToast, syncSettings],
  );

  const searchModpacks = useCallback(
    async (
      source: "modrinth" | "curseforge",
      query: string,
      mc: string,
      loader: string,
    ): Promise<PackHit[]> => {
      if (!isTauri) return [];
      return api.searchModpacks(source, query, mc, loader, settings.cfApiKey.trim());
    },
    [settings.cfApiKey],
  );

  const listMods = useCallback(async (instanceId: string): Promise<ModFile[]> => {
    if (!isTauri) return [];
    return api.listMods(instanceId);
  }, []);

  const toggleMod = useCallback(
    async (instanceId: string, file: string) => {
      try {
        await api.toggleMod(instanceId, file);
      } catch (e) {
        pushToast(String(e));
      }
    },
    [pushToast],
  );

  const removeMod = useCallback(
    async (instanceId: string, file: string) => {
      try {
        await api.removeMod(instanceId, file);
      } catch (e) {
        pushToast(String(e));
      }
    },
    [pushToast],
  );

  const searchMods = useCallback(
    async (
      source: "modrinth" | "curseforge",
      query: string,
      loader: string,
      mc: string,
    ): Promise<ModHit[]> => {
      if (!isTauri) return [];
      return api.searchMods(source, query, loader, mc, settings.cfApiKey.trim());
    },
    [settings.cfApiKey],
  );

  const addMod = useCallback(
    async (
      instanceId: string,
      source: "modrinth" | "curseforge",
      project: string,
      refId: string,
    ): Promise<string | null> => {
      if (!isTauri) return null;
      try {
        return await api.installMod(instanceId, source, project, refId, settings.cfApiKey.trim());
      } catch (e) {
        pushToast(String(e));
        return null;
      }
    },
    [pushToast, settings.cfApiKey],
  );

  useEffect(() => {
    return () => {
      if (launchTimer.current !== null) window.clearInterval(launchTimer.current);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const setTheme = useCallback((next: ThemeId) => {
    setThemeState(next);
    setAccent(null);
  }, []);

  const addAccount = useCallback(
    async (
      name: string,
      type: "offline" | "microsoft",
      color?: string,
    ): Promise<boolean> => {
      const trimmed = name.trim();
      if (type === "microsoft") return false;
      if (isTauri) {
        try {
          const created = await api.addOfflineAccount(trimmed);
          await syncSettings();
          pushToast(`Account "${created.name}" added`);
          return true;
        } catch (e) {
          pushToast(String(e));
          return false;
        }
      }
      const id = `acc-${Date.now()}`;
      const account: Account = {
        id,
        name: trimmed.slice(0, 16),
        type,
        color: color ?? ACCOUNT_COLORS[accounts.length % ACCOUNT_COLORS.length],
      };
      setAccounts((prev) => [...prev, account]);
      setActiveAccountId(id);
      pushToast(`Account "${account.name}" added`);
      return true;
    },
    [accounts.length, pushToast, syncSettings],
  );

  const microsoftStart = useCallback(async (): Promise<DeviceCode | null> => {
    if (!isTauri) return null;
    try {
      return await api.microsoftDeviceStart();
    } catch (e) {
      pushToast(`Microsoft sign-in failed: ${e}`);
      return null;
    }
  }, [pushToast]);

  const microsoftPoll = useCallback(
    async (deviceCode: string): Promise<"pending" | "ok" | "error"> => {
      if (!isTauri) return "error";
      try {
        const account = await api.microsoftDevicePoll(deviceCode);
        await syncSettings();
        pushToast(`Signed in as ${account.name}`);
        return "ok";
      } catch (e) {
        const message = String(e);
        if (message === "pending") return "pending";
        pushToast(message);
        return "error";
      }
    },
    [pushToast, syncSettings],
  );

  const deleteAccount = useCallback(
    (id: string) => {
      if (isTauri) {
        (async () => {
          try {
            await api.removeAccount(id);
            await syncSettings();
            pushToast("Account removed");
          } catch (e) {
            pushToast(String(e));
          }
        })();
        return;
      }
      if (accounts.length <= 1) {
        pushToast("Keep at least one account");
        return;
      }
      const next = accounts.filter((a) => a.id !== id);
      setAccounts(next);
      if (activeAccountId === id) setActiveAccountId(next[0].id);
      pushToast("Account removed");
    },
    [accounts, activeAccountId, pushToast, syncSettings],
  );

  const setActiveAccount = useCallback(
    (id: string) => {
      if (isTauri) {
        (async () => {
          try {
            const fresh = await api.setActiveAccount(id);
            applyBackend(fresh, false);
            const name = fresh.accounts.find((a) => a.id === id)?.name ?? "";
            pushToast(`Now playing as ${name}`);
          } catch (e) {
            pushToast(String(e));
          }
        })();
        return;
      }
      setActiveAccountId(id);
    },
    [applyBackend, pushToast],
  );

  const markInstalled = useCallback((id: string) => {
    setInstalledVersions((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const markModpackInstalled = useCallback((id: string) => {
    setInstalledModpacks((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const resetAll = useCallback(() => {
    if (isTauri) {
      setThemeState("midnight");
      setAccent(null);
      setSettings((prev) => ({ ...DEFAULT_SETTINGS, animations: prev.animations }));
      pushToast("Settings reset to defaults");
      return;
    }
    setAccounts(DEFAULT_ACCOUNTS);
    setActiveAccountId(DEFAULT_ACCOUNTS[1].id);
    setThemeState("midnight");
    setAccent(null);
    setSettings(DEFAULT_SETTINGS);
    setInstalledVersions(["1.20.1", "1.21.11"]);
    setInstalledModpacks(["fabulously"]);
    setSelectedVersion("1.21.11");
    pushToast("Settings reset to defaults");
  }, [pushToast]);

  const cycleTheme = useCallback(() => {
    const idx = THEMES.findIndex((t) => t.id === theme);
    setTheme(THEMES[(idx + 1) % THEMES.length].id);
  }, [theme, setTheme]);

  const value: TuxCraftContextValue = {
    backend: isTauri,
    accounts,
    activeAccountId,
    hideServer,
    setHideServer,
    theme,
    accent,
    settings,
    installedVersions,
    installedModpacks,
    selectedVersion,
    versions,
    versionsLoading,
    instances,
    javaRuntimes,
    systemInfo,
    task,
    page,
    setPage,
    launch,
    play,
    playInstance,
    cancelLaunch,
    prepareJava,
    installModpack,
    installPackFile,
    removeInstance,
    searchModpacks,
    listMods,
    toggleMod,
    removeMod,
    searchMods,
    addMod,
    syncSettings,
    setTask,
    reloadVersions,
    reloadJava,
    setTheme,
    cycleTheme,
    setAccent,
    updateSettings,
    addAccount,
    deleteAccount,
    setActiveAccount,
    microsoftStart,
    microsoftPoll,
    setSelectedVersion,
    markInstalled,
    markModpackInstalled,
    toasts,
    pushToast,
    resetAll,
  };

  return <TuxCraftContext.Provider value={value}>{children}</TuxCraftContext.Provider>;
}

export function useTuxCraft() {
  const ctx = useContext(TuxCraftContext);
  if (!ctx) throw new Error("useTuxCraft must be used inside TuxCraftProvider");
  return ctx;
}
