import { motion } from "framer-motion";
import { useState } from "react";
import {
  Check,
  ChevronDown,
  Cpu,
  FolderOpen,
  Globe,
  Palette,
  RotateCcw,
  Shield,
  Sparkles,
} from "lucide-react";
import { ACCENTS, LANGS, THEMES } from "../data";
import { api } from "../api";
import { useI18n } from "../i18n";
import { useTuxCraft } from "../store";
import { Badge, PageHeader, Toggle } from "../components/ui";

export function SettingsPage() {
  const {
    backend,
    theme,
    setTheme,
    accent,
    setAccent,
    settings,
    updateSettings,
    resetAll,
    javaRuntimes,
    systemInfo,
    reloadJava,
    pushToast,
  } = useTuxCraft();

  const { t } = useI18n();
  const [testing, setTesting] = useState(false);
  const totalRamGb = systemInfo ? Math.max(2, Math.floor(systemInfo.ramMb / 1024)) : 32;

  const themeDefault = THEMES.find((t) => t.id === theme)?.colors[0] ?? "#7c6cff";
  const activeAccent = (accent ?? themeDefault).toLowerCase();

  return (
    <div className="page">
      <PageHeader
        title={t("settings.title")}
        subtitle={t("settings.subtitle")}
        actions={<Badge tone="green">{t("settings.autosaved")}</Badge>}
      />

      <section className="panel glass">
        <div className="panel-head">
          <h2><Palette size={18} /> {t("settings.appearance")}</h2>
          <span className="muted small">{t("settings.live")}</span>
        </div>
        <div className="theme-grid">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={`theme-card ${theme === t.id ? "active" : ""}`}
              onClick={() => setTheme(t.id)}
            >
              <span
                className="theme-preview"
                style={{
                  background: `radial-gradient(120% 120% at 20% 10%, ${t.colors[0]}44, transparent 60%), linear-gradient(135deg, #0b0d16, #141827)`,
                }}
              >
                <i style={{ background: `linear-gradient(135deg, ${t.colors[0]}, ${t.colors[1]})` }} />
                <i style={{ background: `linear-gradient(135deg, ${t.colors[1]}, ${t.colors[0]})` }} />
              </span>
              <span className="theme-name">{t.label}</span>
              {theme === t.id && (
                <motion.span layoutId="theme-check" className="theme-check">
                  <Check size={12} />
                </motion.span>
              )}
            </button>
          ))}
        </div>

        <div className="setting-row">
          <div>
            <strong>{t("settings.accent")}</strong>
            <p className="muted small">
              {accent ? t("settings.accentHint") : t("settings.accentFollow")}
            </p>
          </div>
          <div className="accent-row">
            {ACCENTS.map((c) => (
              <button
                key={c}
                className={`accent-dot ${activeAccent === c.toLowerCase() ? "active" : ""}`}
                style={{ background: c }}
                onClick={() => setAccent(c)}
                aria-label={`Accent ${c}`}
              >
                {activeAccent === c.toLowerCase() && <Check size={12} />}
              </button>
            ))}
            <label className="accent-custom" title="Custom accent">
              <input type="color" value={activeAccent} onChange={(e) => setAccent(e.target.value)} />
              <Palette size={14} />
            </label>
          </div>
        </div>
      </section>

      <div className="settings-grid">
        <section className="panel glass">
          <div className="panel-head">
            <h2><Cpu size={18} /> {t("settings.performance")}</h2>
            <span className="muted small">
              {systemInfo ? `PC: ${Math.round(systemInfo.ramMb / 1024)} GB RAM · ` : ""}
              {t("settings.ramAllocated", { min: settings.ramMin, max: settings.ramMax })}
            </span>
          </div>

          <div className="ram-block">
            <div className="ram-head">
              <span>{t("settings.ramMin")}</span>
              <strong>{settings.ramMin} GB</strong>
            </div>
            <input
              type="range"
              min={1}
              max={16}
              value={settings.ramMin}
              onChange={(e) => {
                const v = Number(e.target.value);
                updateSettings({ ramMin: Math.min(v, settings.ramMax - 1) });
              }}
            />
            <div className="ram-head">
              <span>{t("settings.ramMax")}</span>
              <strong>{settings.ramMax} GB</strong>
            </div>
            <input
              type="range"
              min={2}
              max={Math.max(totalRamGb, settings.ramMax)}
              value={settings.ramMax}
              onChange={(e) => {
                const v = Number(e.target.value);
                updateSettings({ ramMax: Math.max(v, settings.ramMin + 1) });
              }}
            />
            <div className="ram-meter">
              <span style={{ width: `${(settings.ramMax / 32) * 100}%` }} />
            </div>
          </div>

          <label className="field">
            <span><FolderOpen size={14} /> {t("settings.javaHome")}</span>
            <div className="input-row">
              <input
                list="tuxcraft-java-homes"
                placeholder={t("settings.javaPlaceholder")}
                value={settings.javaPath}
                onChange={(e) => updateSettings({ javaPath: e.target.value })}
                spellCheck={false}
              />
              <datalist id="tuxcraft-java-homes">
                {javaRuntimes.map((rt) => (
                  <option key={rt.home} value={rt.home}>
                    Java {rt.major} · {rt.version} ({rt.source})
                  </option>
                ))}
              </datalist>
              <button className="btn btn-ghost btn-sm" onClick={() => void reloadJava()}>
                {t("common.refresh")}
              </button>
            </div>
            <span className="muted small">
              {javaRuntimes.length > 0
                ? t("settings.detected", {
                    list: javaRuntimes
                      .slice(0, 4)
                      .map((r) => `Java ${r.major} (${r.source})`)
                      .join(", "),
                  })
                : backend
                  ? t("settings.noJdk")
                  : t("accounts.demoHint")}
            </span>
          </label>
        </section>

        <section className="panel glass">
          <div className="panel-head">
            <h2><Globe size={18} /> {t("settings.network")}</h2>
            <span className="muted small">{t("settings.networkHint")}</span>
          </div>
          <div className="proxy-grid">
            <label className="field">
              <span>{t("settings.type")}</span>
              <div className="select-wrap full">
                <select
                  value={settings.proxyType}
                  onChange={(e) =>
                    updateSettings({ proxyType: e.target.value as "http" | "socks5" })
                  }
                >
                  <option value="http">HTTP</option>
                  <option value="socks5">SOCKS5</option>
                </select>
                <ChevronDown size={15} />
              </div>
            </label>
            <label className="field">
              <span>{t("settings.host")}</span>
              <input
                placeholder="127.0.0.1"
                value={settings.proxyHost}
                onChange={(e) => updateSettings({ proxyHost: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{t("settings.port")}</span>
              <input
                placeholder="8080"
                value={settings.proxyPort}
                onChange={(e) => updateSettings({ proxyPort: e.target.value })}
              />
            </label>
          </div>
          <div className="setting-row compact">
            <div>
              <strong>{t("settings.test")}</strong>
              <p className="muted small">
                {backend ? t("settings.testHint") : t("accounts.demoHint")}
              </p>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              disabled={testing}
              onClick={async () => {
                if (!backend) {
                  pushToast("OK (demo)");
                  return;
                }
                setTesting(true);
                try {
                  const res = await api.testNetwork();
                  if (res.ok) pushToast(t("settings.testOk", { ms: res.ms }));
                  else pushToast(t("settings.testFail", { err: res.error ?? "?" }));
                } catch (e) {
                  pushToast(t("settings.testFail", { err: String(e) }));
                } finally {
                  setTesting(false);
                }
              }}
            >
              <Shield size={15} /> {testing ? t("settings.testing") : t("settings.test")}
            </button>
          </div>

          <label className="field">
            <span>{t("settings.cfKey")}</span>
            <input
              type="password"
              placeholder="$2a$10$…"
              value={settings.cfApiKey}
              onChange={(e) => updateSettings({ cfApiKey: e.target.value })}
              spellCheck={false}
              autoComplete="off"
            />
            <span className="muted small">{t("settings.cfKeyHint")}</span>
          </label>

          <label className="field">
            <span>{t("settings.language")}</span>
            <div className="select-wrap full">
              <select
                value={settings.language}
                onChange={(e) => {
                  updateSettings({ language: e.target.value });
                  pushToast(`Язык: ${e.target.value}`);
                }}
              >
                {LANGS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
              <ChevronDown size={15} />
            </div>
          </label>
        </section>
      </div>

      <section className="panel glass">
        <div className="panel-head">
          <h2><Sparkles size={18} /> {t("settings.behavior")}</h2>
        </div>
        <div className="toggle-list">
          {(
            [
              ["animations", "settings.toggle.animations", "settings.toggle.animationsDesc"],
              ["discordRpc", "settings.toggle.rpc", "settings.toggle.rpcDesc"],
              ["closeOnPlay", "settings.toggle.close", "settings.toggle.closeDesc"],
              ["autoUpdate", "settings.toggle.updates", "settings.toggle.updatesDesc"],
            ] as const
          ).map(([key, labelKey, descKey]) => (
            <div key={key} className="setting-row">
              <div>
                <strong>{t(labelKey)}</strong>
                <p className="muted small">{t(descKey)}</p>
              </div>
              <Toggle
                checked={settings[key]}
                onChange={(v) => updateSettings({ [key]: v })}
                label={t(labelKey)}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="panel glass danger-panel">
        <div>
          <strong>{t("settings.reset")}</strong>
          <p className="muted small">{t("settings.resetDesc")}</p>
        </div>
        <button className="btn btn-danger btn-sm" onClick={resetAll}>
          <RotateCcw size={15} /> {t("settings.resetBtn")}
        </button>
      </section>
    </div>
  );
}
