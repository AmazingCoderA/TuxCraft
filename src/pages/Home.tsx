import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock,
  Download,
  Play,
  Rocket,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NEWS, RECENT } from "../data";
import { useTuxCraft } from "../store";
import { useI18n } from "../i18n";
import type { Edition } from "../types";
import { Badge, Progress, SkinHead } from "../components/ui";

const STAGES = [
  { label: "Checking files", at: 0 },
  { label: "Downloading assets", at: 30 },
  { label: "Launching", at: 75 },
];

export function HomePage() {
  const {
    accounts,
    activeAccountId,
    selectedVersion,
    setSelectedVersion,
    installedVersions,
    installedModpacks,
    versions,
    versionsLoading,
    instances,
    launch,
    play,
    playInstance,
    cancelLaunch,
    setPage,
    backend,
    pushToast,
  } = useTuxCraft();
  const { t } = useI18n();

  const account =
    accounts.find((a) => a.id === activeAccountId) ??
    accounts[0] ?? { id: "none", name: "Player", type: "offline" as const, color: "#7c6cff" };
  const version = versions.find((v) => v.id === selectedVersion) ?? versions[0];
  const [edition, setEdition] = useState<Edition>(version?.edition ?? "java");

  const options = useMemo(
    () => versions.filter((v) => v.edition === edition),
    [versions, edition],
  );

  useEffect(() => {
    if (!version) return;
    if (version.edition !== edition) setEdition(version.edition);
  }, [version, edition]);

  useEffect(() => {
    if (versions.length === 0) return;
    if (!versions.some((v) => v.id === selectedVersion)) {
      const first =
        versions.find((v) => v.edition === "java" && v.tag === "Release") ??
        versions[0];
      if (first) setSelectedVersion(first.id);
    }
  }, [versions, selectedVersion, setSelectedVersion]);

  const pickEdition = (next: Edition) => {
    setEdition(next);
    const first = versions.find((v) => v.edition === next);
    if (first) setSelectedVersion(first.id);
  };

  if (!version) {
    return (
      <div className="page home">
        <section className="hero glass">
          <div className="hero-orb hero-orb-a" />
          <div className="hero-orb hero-orb-b" />
          <div className="hero-content">
            <div className="eyebrow">
              <Sparkles size={13} />
              TuxCraft
            </div>
            <h1>
              {versionsLoading ? t("home.hero.syncing") : t("home.hero.noVersions")}
              <br />
              <span className="grad-text">TuxCraft</span>
            </h1>
            <p className="hero-blurb">
              {versionsLoading
                ? "Fetching the official version manifest and Java runtimes."
                : "Open Versions to sync the manifest, or check your proxy settings."}
            </p>
          </div>
        </section>
      </div>
    );
  }

  const running = !!launch && launch.progress < 100;
  const done = !!launch && launch.progress >= 100;
  const activeStage = running
    ? STAGES.reduce((acc, s) => (launch.progress >= s.at ? s.label : acc), STAGES[0].label)
    : "";

  return (
    <div className="page home">
      <section className="hero glass">
        <div className="hero-orb hero-orb-a" />
        <div className="hero-orb hero-orb-b" />
        <div className="hero-grid" />
        <span className="hero-watermark">{version.name}</span>

        <div className="hero-content">
          <div className="eyebrow">
            <Sparkles size={13} />
            {edition === "java" ? t("home.hero.java") : t("home.hero.bedrock")}
            <span className="eyebrow-sep" />
            {version.tag}
          </div>
          <h1>
            {t("home.hero.ready")}
            <br />
            <span className="grad-text">{t("home.hero.you")}</span>
          </h1>
          <p className="hero-blurb">{version.blurb}</p>

          <div className="hero-controls">
            <div className="segmented">
              <button
                className={edition === "java" ? "active" : ""}
                onClick={() => pickEdition("java")}
              >
                Java
              </button>
              <button
                className={edition === "bedrock" ? "active" : ""}
                onClick={() => pickEdition("bedrock")}
              >
                Bedrock
              </button>
            </div>
            <div className="select-wrap">
              <select
                value={selectedVersion}
                onChange={(e) => setSelectedVersion(e.target.value)}
                aria-label="Select version"
              >
                {options.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.loader}
                  </option>
                ))}
              </select>
              <ChevronDown size={15} />
            </div>
          </div>

          <div className="hero-actions">
            <button
              className="btn btn-primary play-btn"
              disabled={running}
              onClick={() => play(version.id, version.name, version.edition)}
            >
              {running ? <Rocket size={20} className="spin-soft" /> : <Play size={20} fill="currentColor" />}
              {running ? "Launching" : done ? t("common.playAgain") : t("common.launch", { name: version.name })}
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => setPage(version.edition === "bedrock" ? "bedrock" : "versions")}
            >
              <Download size={17} />
              {installedVersions.includes(version.id) ? "Installed" : "Install"}
            </button>
          </div>

          <AnimatePresence>
            {launch && (
              <motion.div
                className="launch-panel"
                initial={{ opacity: 0, height: 0, y: 8 }}
                animate={{ opacity: 1, height: "auto", y: 0 }}
                exit={{ opacity: 0, height: 0 }}
              >
                <div className="launch-top">
                  <div className="launch-stage">
                    <span className={`launch-pulse ${done ? "done" : ""}`} />
                    {done ? t("home.hero.launched") : launch.stage || activeStage}
                  </div>
                  <div className="launch-actions">
                    <strong>{Math.round(launch.progress)}%</strong>
                    <button className="icon-btn tiny" onClick={cancelLaunch} aria-label="Cancel">
                      <X size={14} />
                    </button>
                  </div>
                </div>
                <Progress value={launch.progress} height={9} className={done ? "done" : ""} />
                <div className="stage-list">
                  {STAGES.map((s) => {
                    const passed = launch.progress >= (s.at === 0 ? 1 : s.at);
                    return (
                      <span key={s.label} className={`stage ${passed ? "passed" : ""}`}>
                        {passed ? <Check size={12} /> : <span className="stage-dot" />}
                        {s.label}
                      </span>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="hero-side">
          <div className="hero-account card-inset">
            <SkinHead size={52} accent={account.color} />
            <div className="hero-account-meta">
              <span className="muted small">{t("home.hero.playingAs")}</span>
              <strong>{account.name}</strong>
              <Badge tone={account.type === "microsoft" ? "blue" : "default"}>
                {account.type === "microsoft" ? "Microsoft" : "Offline"}
              </Badge>
            </div>
          </div>

          <div className="hero-stats card-inset">
            <div className="stat-row">
              <span className="stat-ico">
                <Download size={15} />
              </span>
              <span>{t("home.hero.installedVersions")}</span>
              <strong>{installedVersions.length}</strong>
            </div>
            <div className="stat-row">
              <span className="stat-ico">
                <Sparkles size={15} />
              </span>
              <span>{t("home.hero.modpacks")}</span>
              <strong>{installedModpacks.length}</strong>
            </div>
            <div className="stat-row">
              <span className="stat-ico">
                <Clock size={15} />
              </span>
              <span>Playtime</span>
              <strong>264h</strong>
            </div>
          </div>

          <div className="hero-hint">
            <span className="pulse-dot" />
            {running ? "Downloading in background" : "All services operational"}
          </div>
        </div>
      </section>

      <div className="home-grid">
        <section className="panel glass recent-panel">
          <div className="panel-head">
            <h2>{t("home.recent.title")}</h2>
            <button className="link-btn" onClick={() => pushToast("Showing full library (mock)")}>
              View all <ArrowUpRight size={14} />
            </button>
          </div>
          {backend && instances.length === 0 ? (
            <p className="muted small" style={{ padding: "10px 4px" }}>
              {t("home.recent.empty")}
            </p>
          ) : (
          <div className="recent-list">
            {(backend
              ? instances.slice(0, 6).map((inst) => ({
                  id: inst.id,
                  name: inst.name,
                  detail: `Minecraft ${inst.mc} · ${
                    inst.loader === "vanilla"
                      ? "Vanilla"
                      : `${inst.loader.charAt(0).toUpperCase()}${inst.loader.slice(1)}${inst.loader_version ? ` ${inst.loader_version}` : ""}`
                  }${inst.version_id ? "" : " · не установлено"}`,
                  when: inst.pack_id ? "modpack" : "instance",
                  minutes: 0,
                  instanceId: inst.id,
                }))
              : RECENT.map((r) => ({ ...r, instanceId: undefined as string | undefined }))
            ).map((r, i) => (
              <motion.div
                key={r.id}
                className="recent-row"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.08 * i }}
                onClick={() =>
                  r.instanceId
                    ? playInstance(r.instanceId)
                    : pushToast(`Profile "${r.name}" selected`)
                }
              >
                <span className={`recent-thumb t${(i % 4) + 1}`}>
                  <Play size={16} fill="currentColor" />
                </span>
                <div className="recent-meta">
                  <strong>{r.name}</strong>
                  <span className="muted small">{r.detail}</span>
                </div>
                <span className="muted small recent-when">{r.when}</span>
                <span className="recent-play">
                  <Play size={14} fill="currentColor" />
                </span>
              </motion.div>
            ))}
          </div>
          )}
        </section>

        <section className="panel glass spotlight-panel">
          <div className="panel-head">
            <h2>Daily spotlight</h2>
            <Badge tone="purple">New</Badge>
          </div>
          <div className="spotlight-body">
            <div className="spotlight-art">
              <Sparkles size={28} />
            </div>
            <div>
              <h3>TuxCraft Founder cape</h3>
              <p className="muted small">
                Early adopters get an exclusive animated cape. It is already in your wardrobe.
              </p>
              <button
                className="btn btn-soft btn-sm"
                onClick={() => pushToast("Cape equipped: TuxCraft Founder")}
              >
                Claim reward
              </button>
            </div>
          </div>
        </section>
      </div>

      <section className="news-section">
        <div className="panel-head">
          <h2>{t("home.news.title")}</h2>
          <button className="link-btn" onClick={() => pushToast("Opening news hub (mock)")}>
            All news <ArrowUpRight size={14} />
          </button>
        </div>
        <div className="news-grid">
          {NEWS.map((n, i) => (
            <motion.article
              key={n.id}
              className="news-card glass"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 * i }}
              whileHover={{ y: -4 }}
              onClick={() => pushToast(`Reading: ${n.title}`)}
            >
              <div className="news-art" style={{ background: n.gradient }}>
                <span className="news-tag">{n.tag}</span>
              </div>
              <div className="news-body">
                <h3>{n.title}</h3>
                <p className="muted small">{n.excerpt}</p>
                <span className="news-date muted small">{n.date}</span>
              </div>
            </motion.article>
          ))}
        </div>
      </section>
    </div>
  );
}
