import { motion } from "framer-motion";
import {
  Check,
  ChevronDown,
  Download,
  Gamepad2,
  Globe2,
  HardDrive,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  listen,
  type BedrockDownloadEvent,
  type BedrockItem,
} from "../api";
import { BEDROCK_BUILDS } from "../data";
import { useTuxCraft } from "../store";
import { Badge, PageHeader, Progress } from "../components/ui";

const STEPS: [string, string, string][] = [
  [
    "01",
    "Resolve build",
    "Pick a build from the list; TuxCraft resolves the real package link from Microsoft's CDN (GDK .msixvc or UWP .appxbundle).",
  ],
  [
    "02",
    "Download & verify",
    "Fetch straight from the CDN with progress, resume and MD5 checks in the Rust backend.",
  ],
  [
    "03",
    "Register & launch",
    "UWP packages register for the current user; GDK packages are saved for the Xbox app. Launch opens minecraft:// — no Store redirect.",
  ],
];

interface Row {
  key: string;
  build: string;
  channel: string;
  date: string;
  size: string;
  notes: string;
  item: BedrockItem | null;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function formatTs(ts: number | null): string {
  if (!ts) return "—";
  const ms = ts > 1e12 ? ts : ts * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function BedrockPage() {
  const { backend, pushToast, play } = useTuxCraft();
  const [catalog, setCatalog] = useState<BedrockItem[]>([]);
  const [source, setSource] = useState("");
  const [loading, setLoading] = useState(backend);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [installed, setInstalled] = useState<string | null>(null);
  const [installedKeys, setInstalledKeys] = useState<string[]>([]);
  const [downloaded, setDownloaded] = useState<Record<string, string>>({});
  const [installing, setInstalling] = useState<
    Record<string, { progress: number; stage: string }>
  >({});
  const [selectedKey, setSelectedKey] = useState("");
  const [demoInstalled, setDemoInstalled] = useState<string[]>(["b1"]);
  const timers = useRef<Record<string, number>>({});

  const loadCatalog = async () => {
    if (!backend) return;
    setLoading(true);
    setLoadError(null);
    try {
      const cat = await api.listBedrock();
      setCatalog(cat.items);
      setSource(cat.source);
    } catch (e) {
      setLoadError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!backend) return;
    void loadCatalog();
    api
      .bedrockInstalled()
      .then((v) => setInstalled(v))
      .catch(() => {});
  }, [backend]);

  useEffect(() => {
    return () => Object.values(timers.current).forEach((t) => window.clearInterval(t));
  }, []);

  const rows: Row[] = useMemo(() => {
    if (!backend) {
      return BEDROCK_BUILDS.map((b) => ({
        key: b.id,
        build: b.build,
        channel: b.channel,
        date: b.date,
        size: b.size,
        notes: b.notes,
        item: null,
      }));
    }
    return catalog.map((item) => ({
      key: `${item.packageType}:${item.version}`,
      build: item.short,
      channel: item.kind,
      date: formatTs(item.timestamp),
      size: item.packageType === "GDK" ? ".msixvc" : ".appxbundle",
      notes: `${item.packageType} package · Microsoft CDN${item.md5 ? " · MD5 verified" : ""}`,
      item,
    }));
  }, [backend, catalog]);

  useEffect(() => {
    if (rows.length === 0) return;
    if (!rows.some((r) => r.key === selectedKey)) setSelectedKey(rows[0].key);
  }, [rows, selectedKey]);

  const selected = rows.find((r) => r.key === selectedKey) ?? rows[0];
  const selectedState = selected ? installing[selected.key] : undefined;
  const selectedBusy = selectedState !== undefined;

  const isRowInstalled = (row: Row): boolean => {
    if (!backend) return demoInstalled.includes(row.key);
    if (installedKeys.includes(row.key)) return true;
    if (!installed) return false;
    return installed.toLowerCase().includes(row.build.toLowerCase());
  };
  const isRowDownloaded = (row: Row): boolean => !!downloaded[row.key];
  const selectedInstalled = selected ? isRowInstalled(selected) : false;
  const selectedDownloaded = selected ? isRowDownloaded(selected) : false;

  const installDemo = (row: Row) => {
    if (demoInstalled.includes(row.key) || installing[row.key] !== undefined) return;
    setInstalling((prev) => ({
      ...prev,
      [row.key]: { progress: 0, stage: "Downloading" },
    }));
    let progress = 0;
    timers.current[row.key] = window.setInterval(() => {
      progress = Math.min(100, progress + Math.random() * 10 + 4);
      setInstalling((prev) =>
        prev[row.key]
          ? { ...prev, [row.key]: { progress, stage: "Downloading package" } }
          : prev,
      );
      if (progress >= 100) {
        window.clearInterval(timers.current[row.key]);
        delete timers.current[row.key];
        setInstalling((prev) => {
          const copy = { ...prev };
          delete copy[row.key];
          return copy;
        });
        setDemoInstalled((list) => [...list, row.key]);
        pushToast(`Bedrock ${row.build} installed (demo)`);
      }
    }, 120);
  };

  const install = async (row: Row) => {
    if (isRowInstalled(row) || isRowDownloaded(row) || installing[row.key] !== undefined) return;
    if (!backend || !row.item) {
      installDemo(row);
      return;
    }
    const item = row.item;
    const key = row.key;
    setInstalling((prev) => ({
      ...prev,
      [key]: { progress: 0, stage: "Resolving package link…" },
    }));
    const unlisten = await listen<BedrockDownloadEvent>("bedrock-download", (ev) => {
      setInstalling((prev) => {
        if (!prev[key]) return prev;
        if (ev.kind === "started") {
          return { ...prev, [key]: { progress: 1, stage: "Starting download…" } };
        }
        if (ev.kind === "verifying") {
          return { ...prev, [key]: { progress: 99, stage: "Checking MD5…" } };
        }
        if (ev.kind === "progress") {
          const pct = ev.total > 0 ? (ev.downloaded / ev.total) * 100 : 0;
          const label =
            ev.total > 0
              ? `${formatBytes(ev.downloaded)} / ${formatBytes(ev.total)}`
              : formatBytes(ev.downloaded);
          return {
            ...prev,
            [key]: { progress: Math.min(98, pct), stage: `Downloading ${label}` },
          };
        }
        return prev;
      });
    });
    try {
      const path = await api.downloadBedrock(item);
      setInstalling((prev) =>
        prev[key] ? { ...prev, [key]: { progress: 99, stage: "Registering package…" } } : prev,
      );
      if (item.packageType === "GDK") {
        setDownloaded((prev) => ({ ...prev, [key]: path }));
        pushToast(
          `Bedrock ${row.build} saved (.msixvc). GDK package: install via Xbox app → ${path}`,
        );
      } else {
        await api.installBedrock(path);
        const now = await api.bedrockInstalled();
        setInstalled(now);
        setInstalledKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
        pushToast(`Bedrock ${row.build} installed`);
      }
    } catch (e) {
      pushToast(`Bedrock ${row.build}: ${e}`);
    } finally {
      unlisten();
      setInstalling((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const launchBuild = (row: Row) => {
    if (backend && !isRowInstalled(row) && !isRowDownloaded(row)) {
      pushToast(`Install Bedrock ${row.build} first`);
      return;
    }
    play("bedrock", `Bedrock ${row.build}`, "bedrock");
  };

  const latestKey = rows[0]?.key;

  return (
    <div className="page">
      <PageHeader
        title="Bedrock (Windows x64 · MSIX)"
        subtitle="Direct package downloads from the version list — no Store redirect. Play with console and mobile friends."
        actions={
          <Badge tone="blue">
            <Globe2 size={13} /> Cross-play enabled
          </Badge>
        }
      />

      <section className="bedrock-hero glass">
        <div className="bedrock-orb" />
        <div className="bedrock-copy">
          <span className="eyebrow">
            <Gamepad2 size={13} /> Bedrock runtime · direct download
          </span>
          <h1>
            Download it.
            <br />
            <span className="grad-text">Play everywhere.</span>
          </h1>
          <p>
            TuxCraft treats Bedrock like any other version: pick a build, hit download, and it is
            fetched straight from Microsoft's CDN with resume and hash checks.
            {installed ? ` Installed on this PC: ${installed}.` : ""}
          </p>
          <div className="bedrock-badges">
            <span><Users size={14} /> Cross-play</span>
            <span><Zap size={14} /> 60 fps</span>
            <span><Globe2 size={14} /> Realms</span>
            <span><HardDrive size={14} /> Windows x64 — MSIX package</span>
          </div>

          {rows.length > 0 ? (
            <>
              <div className="bedrock-select-row">
                <div className="select-wrap">
                  <select
                    value={selected?.key ?? ""}
                    onChange={(e) => setSelectedKey(e.target.value)}
                    aria-label="Select Bedrock build"
                  >
                    {rows.map((r) => (
                      <option key={r.key} value={r.key}>
                        Bedrock {r.build} · {r.channel}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </div>
                <button
                  className="btn btn-primary"
                  disabled={selectedBusy || selectedInstalled || selectedDownloaded}
                  onClick={() => selected && void install(selected)}
                >
                  {selectedBusy ? (
                    <Download size={17} className="spin-soft" />
                  ) : selectedInstalled || selectedDownloaded ? (
                    <Check size={17} />
                  ) : (
                    <Download size={17} />
                  )}
                  {selectedBusy
                    ? `Downloading ${Math.round(selectedState.progress)}%`
                    : selectedInstalled
                      ? "Installed"
                      : selectedDownloaded
                        ? "Downloaded (.msixvc)"
                        : `Download & Install ${selected?.build ?? ""}`}
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={() => selected && launchBuild(selected)}
                >
                  <Play size={16} fill="currentColor" /> Launch via minecraft://
                </button>
              </div>
              {selectedBusy && (
                <div className="bedrock-hero-progress">
                  <Progress value={selectedState.progress} height={7} />
                  <p className="muted small">{selectedState.stage}</p>
                </div>
              )}
              <p className="bedrock-uri">
                {selected?.item
                  ? `${selected.item.packageType} · ${selected.item.version}`
                  : `minecraft://launch?build=${selected?.build ?? ""}`}{" "}
                · Windows x64 — MSIX package
              </p>
            </>
          ) : (
            <div className="bedrock-select-row">
              <span className="muted small">
                {loading
                  ? "Loading Bedrock builds from the community version database…"
                  : loadError
                    ? `Could not load builds: ${loadError}`
                    : "No Bedrock builds available."}
              </span>
              {backend && !loading && (
                <button className="btn btn-ghost btn-sm" onClick={() => void loadCatalog()}>
                  <RefreshCw size={15} /> Retry
                </button>
              )}
            </div>
          )}
        </div>

        <div className="bedrock-art">
          <div className="bedrock-device phone">
            <Smartphone size={26} />
            <span>Mobile</span>
          </div>
          <div className="bedrock-device console">
            <Gamepad2 size={30} />
            <span>Console</span>
          </div>
          <div className="bedrock-device pc">
            <Globe2 size={28} />
            <span>PC</span>
          </div>
          <div className="bedrock-ring" />
        </div>
      </section>

      <div className="bedrock-options">
        <div className="panel glass">
          <div className="panel-head">
            <h2>Direct MSIX install</h2>
            <span className="muted small">Windows x64 — MSIX package</span>
          </div>
          <div className="msix-steps">
            {STEPS.map(([no, title, desc]) => (
              <div key={no} className="msix-step">
                <span className="step-no">{no}</span>
                <div>
                  <strong>{title}</strong>
                  <p className="muted small">{desc}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="note-box">
            <ShieldCheck size={15} />
            {source
              ? `Catalog source: ${source}. `
              : ""}
            Links are resolved straight from Microsoft's delivery services and checked before
            install. Microsoft sign-in is still used by Minecraft itself for Realms and cross-play.
          </p>
        </div>

        <div className="panel glass">
          <div className="panel-head">
            <h2>Compatibility</h2>
          </div>
          <div className="compat-list">
            {[
              ["Windows 10 / 11 x64", "MSIX package"],
              ["Android", "Via link"],
              ["iOS", "Via link"],
              ["Xbox / PlayStation", "Realms only"],
            ].map(([name, status]) => (
              <div key={name} className="compat-row">
                <span>{name}</span>
                <Badge tone={status === "Realms only" ? "orange" : "green"}>{status}</Badge>
              </div>
            ))}
          </div>
          <p className="note-box">
            <Globe2 size={15} />
            Cross-play needs a Microsoft account for Realms. Offline Java accounts can still launch
            the local Bedrock runtime.
          </p>
        </div>
      </div>

      <section className="panel glass bedrock-versions">
        <div className="panel-head">
          <h2>Bedrock builds</h2>
          <span className="muted small">
            Windows x64 — MSIX package · {rows.length} builds · installs side by side
          </span>
        </div>
        {loading && rows.length === 0 ? (
          <div className="empty glass" style={{ marginTop: 12 }}>
            <RefreshCw size={20} className="spin-soft" />
            <p>Fetching Bedrock builds…</p>
          </div>
        ) : loadError && rows.length === 0 ? (
          <div className="empty glass" style={{ marginTop: 12 }}>
            <p>{loadError}</p>
            <button className="btn btn-soft btn-sm" onClick={() => void loadCatalog()}>
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        ) : (
          <div className="bedrock-table">
            {rows.slice(0, 80).map((r) => {
              const state = installing[r.key];
              const busy = state !== undefined;
              const rowInstalled = isRowInstalled(r);
              const rowDownloaded = isRowDownloaded(r);
              return (
                <motion.div key={r.key} className="bedrock-row" layout>
                  <span className="bedrock-ico"><Gamepad2 size={18} /></span>
                  <div className="bedrock-row-main">
                    <div className="bedrock-row-title">
                      <strong>Bedrock {r.build}</strong>
                      <Badge tone={r.channel === "Preview" ? "orange" : "green"}>{r.channel}</Badge>
                      {r.key === latestKey && <Badge tone="blue">Latest</Badge>}
                      {r.item && (
                        <Badge tone={r.item.packageType === "GDK" ? "purple" : "default"}>
                          {r.item.packageType}
                        </Badge>
                      )}
                    </div>
                    <span className="muted small">{r.notes} · Windows x64 — MSIX package</span>
                  </div>
                  <span className="muted small bedrock-date">{r.date}</span>
                  <span className="muted small bedrock-size">{r.size}</span>
                  <div className="bedrock-row-action">
                    {busy ? (
                      <div className="bedrock-progress">
                        <Progress value={state.progress} height={6} />
                        <span>{Math.round(state.progress)}%</span>
                      </div>
                    ) : rowInstalled ? (
                      <>
                        <span className="installed-tag"><Check size={13} /> Installed</span>
                        <button
                          className="icon-btn tiny"
                          title="Launch via minecraft://"
                          onClick={() => launchBuild(r)}
                        >
                          <Play size={12} fill="currentColor" />
                        </button>
                      </>
                    ) : rowDownloaded ? (
                      <>
                        <span className="installed-tag"><Check size={13} /> Downloaded</span>
                        <button
                          className="btn btn-soft btn-sm"
                          title="Open minecraft://"
                          onClick={() => launchBuild(r)}
                        >
                          <Play size={12} fill="currentColor" /> Launch
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-soft btn-sm" onClick={() => void install(r)}>
                        <Download size={14} /> Download &amp; Install
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
