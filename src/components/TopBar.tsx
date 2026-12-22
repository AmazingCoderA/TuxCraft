import { AnimatePresence, motion } from "framer-motion";
import { Bell, ChevronDown, Download, Palette, Rocket, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { NOTIFICATIONS, THEMES } from "../data";
import { useTuxCraft } from "../store";
import { SkinHead } from "./ui";

export function TopBar() {
  const {
    accounts,
    activeAccountId,
    setPage,
    theme,
    cycleTheme,
    pushToast,
    launch,
    task,
  } = useTuxCraft();
  const [bellOpen, setBellOpen] = useState(false);
  const found = accounts.find((a) => a.id === activeAccountId) ?? accounts[0];
  const account = found ?? { id: "none", name: "Player", type: "offline" as const, color: "#7c6cff" };
  const themeLabel = THEMES.find((t) => t.id === theme)?.label ?? "Midnight";

  const handleTheme = () => {
    cycleTheme();
    const idx = THEMES.findIndex((t) => t.id === theme);
    const next = THEMES[(idx + 1) % THEMES.length];
    pushToast(`Theme: ${next.label}`);
  };

  return (
    <div className="topbar">
      {task && (
        <motion.div
          className="global-task-track"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          aria-hidden
        >
          <span style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }} />
        </motion.div>
      )}
      <button className="profile-chip" onClick={() => setPage("accounts")}>
        <SkinHead size={28} accent={account.color} />
        <span className="profile-meta">
          <span className="profile-name">{account.name}</span>
          <span className="profile-type">
            {account.type === "microsoft" ? "Microsoft" : "Offline"}
          </span>
        </span>
        <ChevronDown size={14} className="muted" />
      </button>

      {task && !(launch && launch.progress < 100) && (
        <motion.div
          className="launch-chip task-chip"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <Download size={14} />
          <span className="task-chip-label">{task.label}</span>
          <span className="muted task-chip-stage">{task.stage}</span>
          <span className="launch-chip-pct">{Math.round(task.progress)}%</span>
          <span className="launch-chip-track">
            <span style={{ width: `${task.progress}%` }} />
          </span>
        </motion.div>
      )}

      {launch && launch.progress < 100 && (
        <motion.div
          className="launch-chip"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <Rocket size={14} />
          <span>{launch.stage}</span>
          <span className="launch-chip-pct">{Math.round(launch.progress)}%</span>
          <span className="launch-chip-track">
            <span style={{ width: `${launch.progress}%` }} />
          </span>
        </motion.div>
      )}

      <div className="topbar-actions">
        <div className="topbar-pop-wrap">
          <button
            className={`icon-btn ${bellOpen ? "is-on" : ""}`}
            aria-label="Notifications"
            onClick={() => setBellOpen((v) => !v)}
          >
            <Bell size={18} />
            <span className="notif-dot" />
          </button>
          <AnimatePresence>
            {bellOpen && (
              <>
                <div className="pop-overlay" onClick={() => setBellOpen(false)} />
                <motion.div
                  className="popover glass"
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                >
                  <div className="popover-head">
                    <strong>Notifications</strong>
                    <span className="badge badge-purple">3 new</span>
                  </div>
                  {NOTIFICATIONS.map((n) => (
                    <div key={n.id} className="notif-row">
                      <span className="notif-icon">
                        <ShieldCheck size={15} />
                      </span>
                      <div>
                        <div className="notif-title">{n.title}</div>
                        <div className="muted small">{n.body}</div>
                      </div>
                      <span className="notif-time">{n.time}</span>
                    </div>
                  ))}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>

        <button className="theme-btn" onClick={handleTheme} title="Cycle theme">
          <Palette size={16} />
          <span>{themeLabel}</span>
          <span className="theme-dots">
            <i style={{ background: `linear-gradient(135deg, var(--accent), var(--accent-2))` }} />
          </span>
        </button>
      </div>
    </div>
  );
}
