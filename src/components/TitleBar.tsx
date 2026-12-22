import { Minus, Square, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "../api";
import { useTuxCraft } from "../store";

export function TitleBar() {
  const { pushToast } = useTuxCraft();

  const act = async (action: "minimize" | "maximize" | "close") => {
    if (!isTauri) {
      pushToast("Window controls work in the desktop app");
      return;
    }
    try {
      const win = getCurrentWindow();
      if (action === "minimize") await win.minimize();
      else if (action === "maximize") await win.toggleMaximize();
      else await win.close();
    } catch (e) {
      pushToast(String(e));
    }
  };

  return (
    <header className="titlebar">
      <div className="titlebar-drag" data-tauri-drag-region>
        <span className="titlebar-brand" data-tauri-drag-region>
          <span className="brand-dot" />
          TuxCraft
          <span className="titlebar-tag" data-tauri-drag-region>
            {isTauri ? "launcher" : "web preview"}
          </span>
        </span>
      </div>
      <div className="window-controls">
        <button
          className="win-dot win-min"
          aria-label="Minimize"
          onClick={() => void act("minimize")}
        >
          <Minus size={12} />
        </button>
        <button
          className="win-dot win-max"
          aria-label="Maximize"
          onClick={() => void act("maximize")}
        >
          <Square size={10} />
        </button>
        <button
          className="win-dot win-close"
          aria-label="Close"
          onClick={() => void act("close")}
        >
          <X size={12} />
        </button>
      </div>
    </header>
  );
}
