import { motion } from "framer-motion";
import {
  Check,
  Download,
  FolderOpen,
  Package,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { BackendInstance, PackHit } from "../api";
import { useI18n } from "../i18n";
import { useTuxCraft } from "../store";
import { Badge, PageHeader, Progress } from "../components/ui";
import { ModEditor } from "../components/ModEditor";

const GRADIENTS = [
  "linear-gradient(135deg,#5b1d1d,#c2410c 55%,#f59e0b)",
  "linear-gradient(135deg,#14532d,#22c55e 55%,#a3e635)",
  "linear-gradient(135deg,#422006,#f59e0b 60%,#fde68a)",
  "linear-gradient(135deg,#0c4a6e,#0ea5e9 55%,#67e8f9)",
  "linear-gradient(135deg,#3b0764,#a855f7 55%,#f0abfc)",
  "linear-gradient(135deg,#4c0519,#fb7185 55%,#fecdd3)",
  "linear-gradient(135deg,#1e1b4b,#6366f1 55%,#93c5fd)",
  "linear-gradient(135deg,#134e4a,#14b8a6 55%,#99f6e4)",
];

type Source = "modrinth" | "curseforge";
const LOADERS = [
  { id: "any", label: "" },
  { id: "fabric", label: "Fabric" },
  { id: "forge", label: "Forge" },
  { id: "neoforge", label: "NeoForge" },
  { id: "quilt", label: "Quilt" },
];

function compactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

interface DemoPack {
  id: string;
  name: string;
  author: string;
  downloads: string;
  meta: string;
  secondStat: string;
  follows: string;
  blurb: string;
  gradient: string;
  hit: PackHit | null;
}

export function ModpacksPage() {
  const {
    backend,
    versions,
    instances,
    settings,
    searchModpacks,
    installModpack,
    installPackFile,
    removeInstance,
    playInstance,
    installedModpacks,
    markModpackInstalled,
    pushToast,
    setPage,
  } = useTuxCraft();
  const { t } = useI18n();
  const [source, setSource] = useState<Source>("modrinth");
  const [mc, setMc] = useState("");
  const [loader, setLoader] = useState("any");
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [hits, setHits] = useState<PackHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installing, setInstalling] = useState<Record<string, { progress: number; stage: string }>>({});
  const [editing, setEditing] = useState<BackendInstance | null>(null);
  const [importing, setImporting] = useState(false);
  const mounted = useRef(true);
  const timers = useRef<Record<string, number>>({});

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      Object.values(timers.current).forEach((x) => window.clearInterval(x));
    };
  }, []);

  const cfKey = settings.cfApiKey.trim();
  const cfMissing = source === "curseforge" && backend && !cfKey;

  const search = useCallback(
    async (src: Source, q: string, mcFilter: string, loaderFilter: string) => {
      if (!backend) return;
      setLoading(true);
      setError(null);
      try {
        const list = await searchModpacks(src, q, mcFilter, loaderFilter);
        if (!mounted.current) return;
        setHits(list);
      } catch (e) {
        if (!mounted.current) return;
        setError(String(e));
        setHits([]);
      } finally {
        if (mounted.current) setLoading(false);
      }
    },
    [backend, searchModpacks],
  );

  useEffect(() => {
    if (!backend) return;
    void search(source, submitted, mc, loader);
  }, [source, backend, search]); // eslint-disable-line react-hooks/exhaustive-deps

  const versionOptions = useMemo(
    () =>
      Array.from(new Set(versions.filter((v) => v.edition === "java" && v.tag === "Release").map((v) => v.name))).slice(
        0,
        80,
      ),
    [versions],
  );

  const cards: DemoPack[] = useMemo(() => {
    if (!backend) {
      return [
        {
          id: "rlcraft",
          name: "RLCraft",
          author: "Shivaxi",
          downloads: "31.2M",
          meta: "Forge · 1.12.2",
          secondStat: "1.8 GB",
          follows: "4.9",
          blurb: "Brutal survival. Dragons, hypothermia and absolutely no mercy.",
          gradient: GRADIENTS[0],
          hit: null,
        },
        {
          id: "fabulously",
          name: "Fabulously Optimized",
          author: "Robotkoer",
          downloads: "7.1M",
          meta: "Fabric · 1.21.11",
          secondStat: "48 MB",
          follows: "4.8",
          blurb: "Vanilla feel at 10x the framerate. The sane choice.",
          gradient: GRADIENTS[3],
          hit: null,
        },
      ];
    }
    return hits.map((h, i) => ({
      id: h.id,
      name: h.title,
      author: h.author || h.slug || h.source,
      downloads: compactNumber(h.downloads),
      meta: h.extra || h.categories.slice(0, 3).join(" · ") || "modpack",
      secondStat: `${compactNumber(h.follows)} ${t("modpacks.follows")}`,
      follows: compactNumber(h.follows),
      blurb: h.description,
      gradient: GRADIENTS[i % GRADIENTS.length],
      hit: h,
    }));
  }, [backend, hits, t]);

  const installedInstanceFor = (pack: DemoPack): BackendInstance | undefined => {
    if (!backend) return undefined;
    return instances.find((i) => i.pack_id === pack.id && i.pack_id !== "");
  };

  const install = async (pack: DemoPack) => {
    if (installing[pack.id] !== undefined || installedInstanceFor(pack) || installedModpacks.includes(pack.id)) {
      return;
    }
    if (!backend || !pack.hit) {
      setInstalling((prev) => ({ ...prev, [pack.id]: { progress: 0, stage: "Downloading pack…" } }));
      let progress = 0;
      timers.current[pack.id] = window.setInterval(() => {
        progress = Math.min(100, progress + Math.random() * 7 + 2.5);
        setInstalling((prev) =>
          prev[pack.id] ? { ...prev, [pack.id]: { progress, stage: "Downloading pack…" } } : prev,
        );
        if (progress >= 100) {
          window.clearInterval(timers.current[pack.id]);
          delete timers.current[pack.id];
          setInstalling((prev) => {
            const copy = { ...prev };
            delete copy[pack.id];
            return copy;
          });
          markModpackInstalled(pack.id);
          pushToast(`${pack.name} installed`);
        }
      }, 130);
      return;
    }
    const hit = pack.hit;
    setInstalling((prev) => ({
      ...prev,
      [pack.id]: { progress: 3, stage: "Resolving pack…" },
    }));
    const inst = await installModpack(
      {
        source: hit.source === "curseforge" ? "curseforge" : "modrinth",
        project: hit.id,
        name: hit.title,
        refId: hit.ref_id,
        icon: hit.icon_url,
      },
      (progress, stage) => {
        if (!mounted.current) return;
        setInstalling((prev) =>
          prev[pack.id] ? { ...prev, [pack.id]: { progress, stage } } : prev,
        );
      },
    );
    if (!mounted.current) return;
    setInstalling((prev) => {
      const copy = { ...prev };
      delete copy[pack.id];
      return copy;
    });
    if (inst) {
      markModpackInstalled(pack.id);
      const loaderLabel =
        inst.loader === "vanilla"
          ? "Vanilla"
          : `${inst.loader.charAt(0).toUpperCase()}${inst.loader.slice(1)}${inst.loader_version ? ` ${inst.loader_version}` : ""}`;
      pushToast(t("modpacks.installedToast", { name: pack.name, mc: inst.mc, loader: loaderLabel }));
    }
  };

  const importPack = async () => {
    if (!backend) {
      pushToast(t("modpacks.importTitle") + ": " + t("accounts.demoHint"));
      return;
    }
    if (importing) return;
    try {
      const picked = await open({
        multiple: false,
        filters: [{ name: "Modpack", extensions: ["mrpack", "zip"] }],
      });
      if (!picked || Array.isArray(picked)) return;
      setImporting(true);
      const inst = await installPackFile(picked);
      if (inst) pushToast(t("modpacks.installedToast", { name: inst.name, mc: inst.mc, loader: inst.loader }));
    } catch (e) {
      pushToast(String(e));
    } finally {
      setImporting(false);
    }
  };

  const submitSearch = () => {
    setSubmitted(query);
    void search(source, query.trim(), mc, loader);
  };

  return (
    <div className="page">
      <PageHeader
        title={t("modpacks.title")}
        subtitle={t("modpacks.subtitle")}
        actions={
          <button className="btn btn-ghost btn-sm" onClick={() => void importPack()} disabled={importing}>
            <FolderOpen size={15} /> {importing ? t("modpacks.importing") : t("modpacks.import")}
          </button>
        }
      />

      <div className="mp-filters glass">
        <div className="mp-source">
          <span className="loader-label">{t("modpacks.source")}</span>
          <div className="loader-chips">
            <button
              className={`loader-chip ${source === "modrinth" ? "active" : ""}`}
              onClick={() => setSource("modrinth")}
            >
              Modrinth
            </button>
            <button
              className={`loader-chip ${source === "curseforge" ? "active" : ""}`}
              onClick={() => setSource("curseforge")}
            >
              CurseForge
            </button>
          </div>
        </div>
        <div className="mp-filter-row">
          <label className="field mp-field">
            <span>{t("modpacks.mcVersion")}</span>
            <input
              list="tuxcraft-mc-versions"
              placeholder={t("modpacks.any")}
              value={mc}
              onChange={(e) => setMc(e.target.value)}
            />
            <datalist id="tuxcraft-mc-versions">
              {versionOptions.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </label>
          <label className="field mp-field">
            <span>{t("modpacks.loader")}</span>
            <select value={loader} onChange={(e) => setLoader(e.target.value)}>
              {LOADERS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id === "any" ? t("modpacks.any") : l.label}
                </option>
              ))}
            </select>
          </label>
          <form
            className="search-wrap mp-search"
            onSubmit={(e) => {
              e.preventDefault();
              submitSearch();
            }}
          >
            <Search size={16} />
            <input
              placeholder={t("modpacks.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>
          <button className="btn btn-primary btn-sm" onClick={submitSearch} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin-soft" : ""} /> {t("common.search")}
          </button>
        </div>
        {cfMissing && (
          <div className="mp-cf-hint">
            <span>{t("modpacks.cfHint")}</span>
            <button className="link-btn" onClick={() => setPage("settings")}>
              {t("modpacks.cfGoSettings")}
            </button>
          </div>
        )}
        {!backend && (
          <p className="muted small" style={{ marginTop: 8 }}>
            {t("accounts.demoHint")}
          </p>
        )}
      </div>

      {backend && loading && cards.length === 0 ? (
        <div className="empty glass">
          <RefreshCw size={22} className="spin-soft" />
          <p>{t("modpacks.searching")}</p>
        </div>
      ) : backend && error && cards.length === 0 ? (
        <div className="empty glass">
          <p>{error}</p>
          <button className="btn btn-soft btn-sm" onClick={submitSearch}>
            <RefreshCw size={14} /> {t("common.retry")}
          </button>
        </div>
      ) : (
        <div className="modpack-grid">
          {cards.map((pack, i) => {
            const inst = installedInstanceFor(pack);
            const installed = backend ? !!inst : installedModpacks.includes(pack.id);
            const state = installing[pack.id];
            const busy = state !== undefined;
            return (
              <motion.article
                key={pack.id}
                className="modpack-card glass"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.04, 0.35) }}
                whileHover={{ y: -4 }}
              >
                <div className="modpack-art" style={{ background: pack.gradient }}>
                  {pack.hit?.icon_url ? (
                    <img src={pack.hit.icon_url} alt="" className="modpack-icon" loading="lazy" />
                  ) : (
                    <span className="modpack-letter">{pack.name.charAt(0)}</span>
                  )}
                  <Badge tone="default" className="modpack-loader">
                    {pack.meta}
                  </Badge>
                  {installed && (
                    <span className="modpack-installed">
                      <Check size={12} /> {inst ? `MC ${inst.mc}` : t("common.installed")}
                    </span>
                  )}
                </div>
                <div className="modpack-body">
                  <h3 title={pack.name}>{pack.name}</h3>
                  <p className="muted small modpack-author">by {pack.author}</p>
                  <p className="modpack-blurb">{pack.blurb}</p>
                  <div className="modpack-stats">
                    <span><Download size={13} /> {pack.downloads}</span>
                    <span><Package size={13} /> {pack.secondStat}</span>
                    <span><Star size={13} /> {pack.follows}</span>
                  </div>

                  {busy ? (
                    <div className="modpack-install">
                      <div className="install-label">
                        <span className="stage-ellipsis">{state.stage}</span>
                        <strong>{Math.round(state.progress)}%</strong>
                      </div>
                      <Progress value={state.progress} />
                    </div>
                  ) : installed && inst ? (
                    <div className="mp-actions">
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => playInstance(inst.id)}
                        title={t("modpacks.playing")}
                      >
                        <Play size={14} fill="currentColor" /> {t("modpacks.playing")}
                      </button>
                      <button className="btn btn-soft btn-sm" onClick={() => setEditing(inst)}>
                        <Pencil size={14} /> {t("modpacks.edit")}
                      </button>
                      <button
                        className="icon-btn danger"
                        title={t("modpacks.remove")}
                        onClick={() => {
                          if (window.confirm(t("modpacks.removeConfirm", { name: pack.name }))) {
                            void removeInstance(inst.id);
                          }
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ) : installed ? (
                    <button
                      className="btn btn-ghost btn-sm full"
                      onClick={() => pushToast(`${pack.name} — ${t("modpacks.playing")}: ${t("accounts.demoHint")}`)}
                    >
                      <Check size={15} /> {t("common.installed")}
                    </button>
                  ) : (
                    <button
                      className={`btn btn-primary btn-sm full ${cfMissing ? "is-disabled" : ""}`}
                      onClick={() => void install(pack)}
                    >
                      <Download size={15} /> {t("modpacks.install")}
                    </button>
                  )}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {cards.length === 0 && !loading && !error && backend && (
        <div className="empty glass">
          <Search size={22} />
          <p>{t("modpacks.empty", { q: submitted })}</p>
        </div>
      )}

      <section className="import-zone glass">
        <span className="import-icon">
          <FolderOpen size={22} />
        </span>
        <div>
          <strong>{t("modpacks.importTitle")}</strong>
          <p className="muted small">{t("modpacks.importDesc")}</p>
        </div>
        <button className="btn btn-soft btn-sm" onClick={() => void importPack()}>
          <FolderOpen size={15} /> {t("modpacks.import")}
        </button>
      </section>

      {editing && <ModEditor instance={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
