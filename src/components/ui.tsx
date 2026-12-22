import { AnimatePresence, motion } from "framer-motion";
import { Check, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { useTuxCraft } from "../store";

/* ---------------------------------- Skin head --------------------------------- */

const HEAD_PIXELS = [
  "HHHHHHHH",
  "HHHHHHHH",
  "HHSSSSHH",
  "HSWSSWSH",
  "HSESSESH",
  "HSSMMSSH",
  "HSSSSSSH",
  "SSSSSSSS",
];

const HEAD_PALETTE: Record<string, string> = {
  H: "#2b241e",
  S: "#c99a6b",
  W: "#f4f4f5",
  E: "#4f7fd4",
  M: "#7a4a3a",
};

export function SkinHead({ size = 36, accent }: { size?: number; accent?: string }) {
  return (
    <span
      className="skin-head"
      style={{
        width: size,
        height: size,
        boxShadow: accent ? `0 0 0 1px ${accent}66, 0 6px 16px -6px ${accent}88` : undefined,
      }}
    >
      <svg viewBox="0 0 8 8" width="100%" height="100%" shapeRendering="crispEdges">
        {HEAD_PIXELS.map((row, y) =>
          row.split("").map((ch, x) => (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width={1}
              height={1}
              fill={HEAD_PALETTE[ch] ?? "#c99a6b"}
            />
          )),
        )}
      </svg>
    </span>
  );
}

/* ----------------------------------- Progress --------------------------------- */

export function Progress({
  value,
  height = 8,
  className = "",
}: {
  value: number;
  height?: number;
  className?: string;
}) {
  return (
    <div className={`progress ${className}`} style={{ height }}>
      <div
        className="progress-fill"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

/* ------------------------------------ Badge ----------------------------------- */

export function Badge({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  tone?: "default" | "green" | "purple" | "orange" | "blue" | "red";
  className?: string;
}) {
  return <span className={`badge badge-${tone} ${className}`}>{children}</span>;
}

/* ----------------------------------- Toggle ----------------------------------- */

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 34 }} className="knob" />
    </button>
  );
}

/* ------------------------------------ Modal ----------------------------------- */

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  width = 480,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            className="modal glass"
            style={{ maxWidth: width }}
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <h3>{title}</h3>
                {subtitle && <p className="muted">{subtitle}</p>}
              </div>
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------------------------- Toast host -------------------------------- */

export function ToastHost() {
  const { toasts } = useTuxCraft();
  return (
    <div className="toast-host">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className="toast glass"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
          >
            <span className="toast-check">
              <Check size={14} />
            </span>
            {t.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------- Section header -------------------------------- */

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <p className="muted">{subtitle}</p>
      </div>
      {actions && <div className="page-head-actions">{actions}</div>}
    </div>
  );
}
