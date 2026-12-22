import { motion } from "framer-motion";
import {
  Gamepad2,
  Home,
  Layers,
  Package,
  Settings,
  Shirt,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Page } from "../types";
import { useTuxCraft } from "../store";
import { useI18n } from "../i18n";

const NAV: { id: Page; key: string; icon: LucideIcon }[] = [
  { id: "home", key: "nav.home", icon: Home },
  { id: "versions", key: "nav.versions", icon: Layers },
  { id: "accounts", key: "nav.accounts", icon: Users },
  { id: "skins", key: "nav.skins", icon: Shirt },
  { id: "modpacks", key: "nav.modpacks", icon: Package },
  { id: "bedrock", key: "nav.bedrock", icon: Gamepad2 },
  { id: "settings", key: "nav.settings", icon: Settings },
];

export function Sidebar() {
  const { page, setPage, launch } = useTuxCraft();
  const { t } = useI18n();

  return (
    <aside className="sidebar glass">
      <div className="sidebar-logo">
        <span className="logo-mark" aria-hidden>
          T
        </span>
        <span className="logo-text">
          TuxCraft
          <small>Minecraft launcher</small>
        </span>
      </div>

      <nav className="nav">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button
              key={item.id}
              className={`nav-item ${active ? "active" : ""}`}
              onClick={() => setPage(item.id)}
            >
              {active && (
                <motion.span
                  layoutId="nav-pill"
                  className="nav-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 36 }}
                />
              )}
              <span className="nav-icon">
                <Icon size={18} />
              </span>
              <span className="nav-label">{t(item.key)}</span>
              {item.id === "bedrock" && <span className="nav-dot" />}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-foot">
        {launch && launch.progress < 100 && (
          <div className="sidebar-launch">
            <span>
              {t("common.launching")} {Math.round(launch.progress)}%
            </span>
            <div className="mini-bar">
              <span style={{ width: `${launch.progress}%` }} />
            </div>
          </div>
        )}
        <div className="sidebar-version">
          <span className="pulse-dot" />
          TuxCraft 0.1.0
          <span className="muted">· offline</span>
        </div>
      </div>
    </aside>
  );
}
