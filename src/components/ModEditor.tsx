import { Download, Loader2, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { BackendInstance, ModHit } from "../api";
import { useI18n } from "../i18n";
import { useTuxCraft } from "../store";
import type { ModFile } from "../types";
import { Badge, Modal } from "./ui";

function formatSize(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes > 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function ModEditor({
  instance,
  onClose,
}: {
  instance: BackendInstance;
  onClose: () => void;
}) {
  const { listMods, toggleMod, removeMod, searchMods, addMod, pushToast, backend } = useTuxCraft();
  const { t } = useI18n();
  const [mods, setMods] = useState<ModFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState<"modrinth" | "curseforge">("modrinth");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ModHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const canMods = instance.loader !== "vanilla" && instance.loader !== "";

  const refresh = useCallback(async () => {
    setLoading(true);
    setMods(await listMods(instance.id));
    setLoading(false);
  }, [instance.id, listMods]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const runSearch = async () => {
    if (!canMods || !backend) return;
    setSearching(true);
    setSearchError(null);
    try {
      const list = await searchMods(source, query.trim(), instance.loader, instance.mc);
      setHits(list);
      if (list.length === 0) setSearchError(t("modpacks.empty", { q: query }));
    } catch (e) {
      setSearchError(String(e));
      setHits([]);
    } finally {
      setSearching(false);
    }
  };

  const add = async (hit: ModHit) => {
    if (adding[hit.id]) return;
    setAdding((prev) => ({ ...prev, [hit.id]: true }));
    const file = await addMod(instance.id, source, hit.id, hit.ref_id);
    setAdding((prev) => {
      const next = { ...prev };
      delete next[hit.id];
      return next;
    });
    if (file) {
      pushToast(t("modeditor.added", { file }));
      await refresh();
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t("modeditor.title")}
      subtitle={t("modeditor.subtitle", {
        name: instance.name,
        mc: instance.mc,
        loader:
          instance.loader.charAt(0).toUpperCase() + instance.loader.slice(1) +
          (instance.loader_version ? ` ${instance.loader_version}` : ""),
      })}
      width={780}
    >
      <div className="mod-editor">
        {!canMods && (
          <p className="note-box">
            <Badge tone="orange">!</Badge> {t("modeditor.vanillaWarn")}
          </p>
        )}

        <div className="mod-editor-head">
          <h4>
            {t("modeditor.installed", { n: mods.length })}
            <Badge tone="purple">{instance.loader || "vanilla"}</Badge>
          </h4>
          <button className="btn btn-ghost btn-sm" onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? "spin-soft" : ""} /> {t("common.refresh")}
          </button>
        </div>

        <div className="mod-list">
          {loading ? (
            <div className="mod-empty">
              <Loader2 size={18} className="spin" /> {t("common.loading")}
            </div>
          ) : mods.length === 0 ? (
            <div className="mod-empty">{t("modeditor.noMods")}</div>
          ) : (
            mods.map((m) => (
              <div key={m.file} className={`mod-row ${m.enabled ? "" : "is-off"}`}>
                <span className={`mod-dot ${m.enabled ? "on" : ""}`} />
                <div className="mod-meta">
                  <strong title={m.file}>{m.file}</strong>
                  <span className="muted small">{formatSize(m.size)}</span>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={async () => {
                    await toggleMod(instance.id, m.file);
                    await refresh();
                  }}
                >
                  {m.enabled ? t("modeditor.disable") : t("modeditor.enable")}
                </button>
                <button
                  className="icon-btn danger"
                  title={t("common.remove")}
                  onClick={async () => {
                    await removeMod(instance.id, m.file);
                    await refresh();
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))
          )}
        </div>

        {canMods && (
          <>
            <div className="mod-editor-head" style={{ marginTop: 18 }}>
              <h4>{t("modeditor.searchTitle")}</h4>
              <div className="mod-source-switch">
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
            <form
              className="mod-search-row"
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch();
              }}
            >
              <div className="search-wrap" style={{ flex: 1 }}>
                <Search size={15} />
                <input
                  placeholder={t("modeditor.search")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <button className="btn btn-primary btn-sm" type="submit" disabled={searching}>
                {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}{" "}
                {t("common.search")}
              </button>
            </form>
            {searchError && <div className="mod-empty">{searchError}</div>}
            <div className="mod-results">
              {hits.map((hit) => (
                <div key={hit.id} className="mod-hit">
                  {hit.icon_url ? (
                    <img src={hit.icon_url} alt="" className="mod-hit-icon" loading="lazy" />
                  ) : (
                    <span className="mod-hit-icon placeholder">M</span>
                  )}
                  <div className="mod-hit-meta">
                    <strong>{hit.title}</strong>
                    <span className="muted small">{hit.description}</span>
                    <span className="muted small">
                      {hit.author} · {hit.downloads.toLocaleString()} {t("modpacks.downloads")}
                    </span>
                  </div>
                  <button
                    className="btn btn-soft btn-sm"
                    disabled={!!adding[hit.id]}
                    onClick={() => void add(hit)}
                  >
                    {adding[hit.id] ? (
                      <>
                        <Loader2 size={14} className="spin" /> {t("modeditor.adding")}
                      </>
                    ) : (
                      <>
                        <Plus size={14} /> {t("modeditor.add")}
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="muted small" style={{ marginTop: 12, display: "flex", gap: 6, alignItems: "center" }}>
          <Download size={13} /> {instance.name}
        </p>
      </div>
    </Modal>
  );
}
