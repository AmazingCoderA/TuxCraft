import { AnimatePresence, motion } from "framer-motion";
import {
  Braces,
  Check,
  ChevronDown,
  Download,
  Gauge,
  HardDrive,
  Play,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { useTuxCraft } from "../store";
import type { Version } from "../types";
import { Badge, Modal, PageHeader, Progress } from "../components/ui";

type Filter = "all" | "release" | "snapshot" | "bedrock";

const LOADERS = ["Vanilla", "Fabric", "Forge", "NeoForge", "Quilt"] as const;
type LoaderName = (typeof LOADERS)[number];

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "release", label: "Release" },
  { id: "snapshot", label: "Snapshot" },
  { id: "bedrock", label: "Bedrock" },
];

interface LoaderPicker {
  version: Version;
  kind: string;
  versions: string[];
  choice: string;
}

export function VersionsPage() {
  const {
    backend,
    versions,
    versionsLoading,
    instances,
    installedVersions,
    markInstalled,
    play,
    prepareJava,
    reloadVersions,
    setPage,
    pushToast,
  } = useTuxCraft();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [loader, setLoader] = useState<LoaderName>("Vanilla");
  const [installing, setInstalling] = useState<Record<string, { progress: number; stage: string }>>({});
  const [picker, setPicker] = useState<LoaderPicker | null>(null);
  const [pickerLoading, setPickerLoading] = useState(false);
  const timers = useRef<Record<string, number>>({});
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      Object.values(timers.current).forEach((t) => window.clearInterval(t));
    };
  }, []);

  const runInstall = async (v: Version, loaderKind: string, loaderVersion: string) => {
    if (backend) {
      setInstalling((prev) => ({
        ...prev,
        [v.id]: { progress: 1, stage: `Preparing ${loaderKind}…` },
      }));
      const id = await prepareJava(
        v.id,
        loaderKind === "vanilla" ? v.name : `${v.name} · ${loaderKind}`,
        loaderKind,
        loaderVersion,
        (progress, stage) => {
          if (!mounted.current) return;
          setInstalling((prev) =>
            prev[v.id] ? { ...prev, [v.id]: { progress, stage } } : prev,
          );
        },
      );
      if (!mounted.current) return;
      setInstalling((prev) => {
        const copy = { ...prev };
        delete copy[v.id];
        return copy;
      });
      if (id) {
        pushToast(
          loaderKind === "vanilla"
            ? `${v.name} installed`
            : `${v.name} · ${loaderKind} ${loaderVersion} installed`,
        );
      }
      return;
    }
    // Browser demo fallback.
    setInstalling((prev) => ({ ...prev, [v.id]: { progress: 0, stage: "Downloading" } }));
    let progress = 0;
    timers.current[v.id] = window.setInterval(() => {
      progress = Math.min(100, progress + Math.random() * 9 + 3);
      setInstalling((prev) =>
        prev[v.id] ? { ...prev, [v.id]: { progress, stage: "Downloading" } } : prev,
      );
      if (progress >= 100) {
        window.clearInterval(timers.current[v.id]);
        delete timers.current[v.id];
        setInstalling((prev) => {
          const copy = { ...prev };
          delete copy[v.id];
          return copy;
        });
        markInstalled(v.id);
        pushToast(`${v.name} installed`);
      }
    }, 140);
  };

  const startInstall = async (v: Version) => {
    if (v.edition === "bedrock") {
      pushToast("Pick a Bedrock build to download it directly from Microsoft's CDN");
      setPage("bedrock");
      return;
    }
    if (installing[v.id] !== undefined || installedVersions.includes(v.id)) return;
    if (!backend || loader === "Vanilla") {
      await runInstall(v, loader, "");
      return;
    }
    const kind = loader.toLowerCase();
    setPickerLoading(true);
    try {
      const list = await api.listLoaders(kind, v.id);
      if (list.length === 0) {
        pushToast(`No ${loader} builds for Minecraft ${v.id}`);
        return;
      }
      setPicker({ version: v, kind: loader, versions: list, choice: list[0] });
    } catch (e) {
      pushToast(`${loader} versions failed: ${e}`);
    } finally {
      setPickerLoading(false);
    }
  };

  const playVersion = (v: Version) => {
    if (v.edition === "bedrock") {
      play(v.id, v.name, "bedrock");
      return;
    }
    const kind = loader === "Vanilla" ? "vanilla" : loader.toLowerCase();
    const match =
      instances.find(
        (i) =>
          i.mc === v.id &&
          i.version_id !== "" &&
          (kind === "vanilla" || i.loader === kind),
      ) ??
      instances.find((i) => i.mc === v.id && i.version_id !== "");
    play(
      v.id,
      v.edition === "java" && match && match.loader !== "vanilla"
        ? `${v.name} · ${match.loader}`
        : v.name,
      v.edition,
      match
        ? { loader: match.loader, loaderVersion: match.loader_version }
        : { loader: kind, loaderVersion: "" },
    );
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return versions.filter((v) => {
      const byFilter =
        filter === "all" ||
        (filter === "release" && v.tag === "Release") ||
        (filter === "snapshot" && v.tag === "Snapshot") ||
        (filter === "bedrock" && v.tag === "Bedrock");
      const byQuery =
        !q ||
        v.name.toLowerCase().includes(q) ||
        (v.loader ?? "").toLowerCase().includes(q) ||
        (v.edition === "bedrock" && "bedrock windows msix".includes(q));
      return byFilter && byQuery;
    });
  }, [versions, filter, query]);

  const releases = versions.filter((v) => v.tag === "Release").length;
  const snapshots = versions.filter((v) => v.tag === "Snapshot").length;
  const latestRelease = versions.find((v) => v.tag === "Release")?.name ?? "—";
  const latestSnapshot = versions.find((v) => v.tag === "Snapshot")?.name ?? "—";

  return (
    <div className="page">
      <PageHeader
        title="Versions"
        subtitle="Java builds synced from Mojang's version manifest, plus Bedrock MSIX builds."
        actions={
          <button className="btn btn-ghost btn-sm" onClick={() => void reloadVersions()}>
            <RefreshCw size={15} /> Sync manifest
          </button>
        }
      />

      <div className="manifest-bar glass">
        <span className="manifest-ico">
          <Braces size={17} />
        </span>
        <div className="manifest-meta">
          <strong>
            Mojang version manifest
            <Badge tone={backend ? "green" : "purple"}>
              {backend ? "live" : "demo data"}
            </Badge>
          </strong>
          <span className="muted small">
            version_manifest_v2.json · latest release <b>{latestRelease}</b> · latest snapshot{" "}
            <b>{latestSnapshot}</b> · {versions.filter((v) => v.edition === "java").length} Java
            builds shown
          </span>
        </div>
        <span className="manifest-pills">
          <Badge tone="green">{releases} releases</Badge>
          <Badge tone="orange">{snapshots} snapshot</Badge>
        </span>
      </div>

      <div className="loader-bar glass">
        <span className="loader-label">
          <Gauge size={16} /> Java loader
        </span>
        <div className="loader-chips">
          {LOADERS.map((l) => (
            <button
              key={l}
              className={`loader-chip ${loader === l ? "active" : ""}`}
              onClick={() => setLoader(l)}
            >
              {l}
            </button>
          ))}
        </div>
        <span className="muted small loader-hint">
          {loader === "Vanilla"
            ? "Unmodified Mojang jars"
            : pickerLoading
              ? `Looking up ${loader} versions…`
              : `${loader} profile resolved for Java builds — newest version picked per game build`}
        </span>
      </div>

      <div className="toolbar">
        <div className="tabs">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              className={`tab ${filter === f.id ? "active" : ""}`}
              onClick={() => setFilter(f.id)}
            >
              {filter === f.id && (
                <motion.span layoutId="version-tab" className="tab-pill" transition={{ type: "spring", stiffness: 480, damping: 36 }} />
              )}
              <span className="tab-label">{f.label}</span>
            </button>
          ))}
        </div>
        <div className="search-wrap">
          <Search size={16} />
          <input
            placeholder="Search versions or loaders…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {versionsLoading && versions.length === 0 ? (
        <div className="empty glass">
          <RefreshCw size={22} className="spin-soft" />
          <p>Loading version manifest from Mojang…</p>
        </div>
      ) : (
        <motion.div layout className="version-grid">
          <AnimatePresence mode="popLayout">
            {filtered.map((v, i) => {
              const isBedrock = v.edition === "bedrock";
              const installed = !isBedrock && installedVersions.includes(v.id);
              const state = installing[v.id];
              const busy = !isBedrock && state !== undefined;
              return (
                <motion.article
                  layout
                  key={v.id}
                  className="version-card glass"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ delay: Math.min(0.03 * i, 0.3) }}
                  whileHover={{ y: -3 }}
                >
                  <div className="version-head">
                    <div className={`version-tile vt${i % 4}`}>
                      <span>{v.name.replace("Bedrock ", "").replace(" (Windows)", "")}</span>
                      <Sparkles size={14} />
                    </div>
                    <div className="version-title">
                      <div className="version-name-row">
                        <h3>{v.name}</h3>
                        <Badge
                          tone={
                            v.tag === "Release" ? "green" : v.tag === "Snapshot" ? "orange" : "blue"
                          }
                        >
                          {v.tag}
                        </Badge>
                      </div>
                      <p className="muted small">{v.blurb}</p>
                    </div>
                  </div>

                  <div className="version-meta">
                    <span><HardDrive size={13} /> {v.size}</span>
                    <span><Download size={13} /> {loader === "Vanilla" ? v.loader : v.edition === "java" ? loader : v.loader}</span>
                    <span className="muted">{v.date}</span>
                  </div>

                  {isBedrock ? (
                    <div className="version-actions">
                      <button
                        className="btn btn-soft btn-sm full"
                        onClick={() => {
                          pushToast("Pick a Bedrock build to download it directly from Microsoft's CDN");
                          setPage("bedrock");
                        }}
                      >
                        <Download size={15} /> Choose Bedrock build
                      </button>
                    </div>
                  ) : busy ? (
                    <div className="version-install">
                      <div className="install-label">
                        <span className="stage-ellipsis">{state.stage || "Installing…"}</span>
                        <strong>{Math.round(state.progress)}%</strong>
                      </div>
                      <Progress value={state.progress} />
                    </div>
                  ) : (
                    <div className="version-actions">
                      {installed ? (
                        <>
                          <span className="installed-tag">
                            <Check size={13} /> Installed
                          </span>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => playVersion(v)}
                          >
                            <Play size={14} fill="currentColor" /> Play
                          </button>
                        </>
                      ) : (
                        <button
                          className="btn btn-soft btn-sm full"
                          onClick={() => void startInstall(v)}
                        >
                          <Download size={15} /> Install
                        </button>
                      )}
                    </div>
                  )}
                </motion.article>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      {!versionsLoading && filtered.length === 0 && (
        <div className="empty glass">
          <Search size={22} />
          <p>No versions match “{query}”.</p>
        </div>
      )}

      <Modal
        open={picker !== null}
        onClose={() => setPicker(null)}
        title={picker ? `${picker.kind} for Minecraft ${picker.version.name}` : "Choose loader"}
        subtitle="Pick the loader build, then TuxCraft downloads and installs it."
        width={440}
      >
        {picker && (
          <div className="modal-form">
            <label className="field">
              <span>{picker.kind} version</span>
              <div className="select-wrap full">
                <select
                  value={picker.choice}
                  onChange={(e) =>
                    setPicker({ ...picker, choice: e.target.value })
                  }
                >
                  {picker.versions.slice(0, 60).map((ver) => (
                    <option key={ver} value={ver}>
                      {ver}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>
            </label>
            <p className="muted small">
              {picker.versions.length} build{picker.versions.length === 1 ? "" : "s"} available
              for {picker.version.name}. Newest: {picker.versions[0]}.
            </p>
            <button
              className="btn btn-primary full"
              onClick={() => {
                const p = picker;
                setPicker(null);
                void runInstall(p.version, p.kind, p.choice);
              }}
            >
              <Download size={16} /> Install {picker.kind} {picker.choice}
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
