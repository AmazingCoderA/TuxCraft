import { motion } from "framer-motion";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  LogIn,
  Plus,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type DeviceCode } from "../api";
import { useI18n } from "../i18n";
import { useTuxCraft } from "../store";
import type { AccountType } from "../types";
import { Badge, Modal, PageHeader, SkinHead } from "../components/ui";

export function AccountsPage() {
  const {
    backend,
    accounts,
    activeAccountId,
    setActiveAccount,
    deleteAccount,
    addAccount,
    microsoftStart,
    microsoftPoll,
    pushToast,
  } = useTuxCraft();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<AccountType>("offline");
  const [name, setName] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [device, setDevice] = useState<DeviceCode | null>(null);
  const [copied, setCopied] = useState(false);
  const pollTimer = useRef<number | null>(null);
  const expiredTimer = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimer.current !== null) {
      window.clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
    if (expiredTimer.current !== null) {
      window.clearTimeout(expiredTimer.current);
      expiredTimer.current = null;
    }
  };

  useEffect(() => stopPolling, []);

  const close = () => {
    stopPolling();
    setOpen(false);
    setName("");
    setSigningIn(false);
    setSubmitting(false);
    setDevice(null);
    setCopied(false);
    setMode("offline");
  };

  const submitOffline = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      pushToast("Enter a nickname first");
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    const ok = await addAccount(trimmed.slice(0, 16), "offline");
    setSubmitting(false);
    if (ok) close();
  };

  const openDevicePage = (dc: DeviceCode) => {
    if (backend) {
      api.openUrl(dc.verification_uri).catch((e) => pushToast(String(e)));
    } else {
      window.open(dc.verification_uri, "_blank", "noopener");
    }
  };

  const submitMicrosoft = async () => {
    if (signingIn) return;
    setSigningIn(true);
    if (!backend) {
      window.setTimeout(async () => {
        await addAccount(`TuxCraft${Math.floor(Math.random() * 90 + 10)}`, "microsoft");
        setSigningIn(false);
        close();
      }, 1300);
      return;
    }
    const dc = await microsoftStart();
    if (!dc) {
      setSigningIn(false);
      return;
    }
    setDevice(dc);
    openDevicePage(dc);
    const intervalMs = Math.max(5, dc.interval || 5) * 1000;
    pollTimer.current = window.setInterval(() => {
      void microsoftPoll(dc.device_code).then((result) => {
        if (result === "pending") return;
        stopPolling();
        if (result === "ok") {
          close();
        } else {
          setSigningIn(false);
          setDevice(null);
        }
      });
    }, intervalMs);
    expiredTimer.current = window.setTimeout(() => {
      stopPolling();
      setSigningIn(false);
      setDevice(null);
      pushToast("Microsoft sign-in code expired — try again");
    }, Math.max(60, dc.expires_in || 900) * 1000);
  };

  const copyCode = async () => {
    if (!device) return;
    try {
      await navigator.clipboard.writeText(device.user_code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      pushToast(`Code: ${device.user_code}`);
    }
  };

  return (
    <div className="page">
      <PageHeader
        title={t("accounts.title")}
        subtitle={t("accounts.subtitle")}
        actions={
          <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
            <Plus size={16} /> {t("accounts.add")}
          </button>
        }
      />

      <div className="accounts-layout">
        <div className="account-list">
          {accounts.length === 0 && (
            <div className="empty glass">
              <UserRound size={22} />
              <p>{t("accounts.none")}</p>
            </div>
          )}
          {accounts.map((acc, i) => {
            const active = acc.id === activeAccountId;
            return (
              <motion.div
                key={acc.id}
                className={`account-row glass ${active ? "is-active" : ""}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                layout
              >
                <div className="account-avatar" style={{ background: `linear-gradient(135deg, ${acc.color}33, transparent)` }}>
                  <SkinHead size={46} accent={acc.color} />
                </div>
                <div className="account-info">
                  <div className="account-name-row">
                    <strong>{acc.name}</strong>
                    {active && <Badge tone="green">Active</Badge>}
                  </div>
                  <span className="muted small">
                    {acc.type === "microsoft" ? "Microsoft account · online" : "Offline account · local only"}
                  </span>
                </div>
                <div className="account-actions">
                  {!active && (
                    <button className="btn btn-ghost btn-sm" onClick={() => setActiveAccount(acc.id)}>
                      <Check size={14} /> Use
                    </button>
                  )}
                  {!(backend && accounts.length <= 1) && (
                    <button
                      className="icon-btn danger"
                      title="Delete account"
                      onClick={() => deleteAccount(acc.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>

        <aside className="accounts-aside">
          <div className="aside-card glass accent-card">
            <span className="aside-icon">
              <ShieldCheck size={20} />
            </span>
            <h3>{t("accounts.ms.title")}</h3>
            <p className="muted small">{t("accounts.ms.desc")}</p>
            <button className="btn btn-soft btn-sm" onClick={() => { setMode("microsoft"); setOpen(true); }}>
              <LogIn size={15} /> {t("accounts.ms.connect")}
            </button>
          </div>

          <div className="aside-card glass">
            <div className="aside-row">
              <span className="stat-ico"><UserRound size={16} /></span>
              <div>
                <strong>{accounts.length} account{accounts.length === 1 ? "" : "s"}</strong>
                <p className="muted small">Stored in %APPDATA%\TuxCraft\settings.json</p>
              </div>
            </div>
            <div className="aside-row">
              <span className="stat-ico"><ShieldCheck size={16} /></span>
              <div>
                <strong>{backend ? "Real Microsoft OAuth" : "Browser demo mode"}</strong>
                <p className="muted small">
                  {backend
                    ? "Device-code flow: XBL → XSTS → Minecraft services"
                    : "Run the Tauri app to sign in for real"}
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <Modal open={open} onClose={close} title={t("accounts.modal.title")} subtitle={t("accounts.modal.sub")}>
        <div className="segmented modal-seg">
          <button className={mode === "offline" ? "active" : ""} onClick={() => setMode("offline")}>
            {t("accounts.modal.offline")}
          </button>
          <button className={mode === "microsoft" ? "active" : ""} onClick={() => setMode("microsoft")}>
            {t("accounts.modal.microsoft")}
          </button>
        </div>

        {mode === "offline" ? (
          <div className="modal-form">
            <label className="field">
              <span>Nickname</span>
              <input
                autoFocus
                placeholder="Steve"
                maxLength={16}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void submitOffline()}
              />
            </label>
            <p className="muted small">
              Up to 16 characters. Usable for LAN worlds and offline testing — UUID is derived the
              same way as Java's offline mode.
            </p>
            <button className="btn btn-primary full" onClick={() => void submitOffline()} disabled={submitting}>
              {submitting ? <Loader2 size={16} className="spin" /> : <Plus size={16} />} Create offline account
            </button>
          </div>
        ) : device ? (
          <div className="modal-form">
            <div className="ms-box">
              <span className="ms-logo">M</span>
              <div>
                <strong>Enter this code on Microsoft's page</strong>
                <p className="muted small">
                  The browser should have opened automatically. This window finishes sign-in as
                  soon as you approve it.
                </p>
              </div>
            </div>
            <button
              type="button"
              className="device-code"
              onClick={() => void copyCode()}
              title="Copy code"
            >
              <span>{device.user_code}</span>
              {copied ? <Check size={18} /> : <Copy size={18} />}
            </button>
            <button className="btn btn-soft full" onClick={() => openDevicePage(device)}>
              <ExternalLink size={16} /> Open {device.verification_uri}
            </button>
            <p className="muted small center">
              <Loader2 size={13} className="spin" style={{ verticalAlign: "middle" }} /> Waiting for
              Microsoft approval… {device.message}
            </p>
          </div>
        ) : (
          <div className="modal-form">
            <div className="ms-box">
              <span className="ms-logo">M</span>
              <div>
                <strong>Sign in with Microsoft</strong>
                <p className="muted small">
                  TuxCraft shows a short code and opens Microsoft's sign-in page. Your password
                  never touches the launcher.
                </p>
              </div>
            </div>
            <button className="btn btn-primary full" onClick={() => void submitMicrosoft()} disabled={signingIn}>
              {signingIn ? <Loader2 size={17} className="spin" /> : <LogIn size={17} />}
              {signingIn ? "Starting sign-in…" : "Sign in with Microsoft"}
            </button>
            <p className="muted small center">
              Device-code flow via Xbox Live → XSTS → Minecraft services.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
