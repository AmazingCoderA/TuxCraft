import { motion } from "framer-motion";
import {
  Check,
  ImageUp,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { useTuxCraft } from "../store";
import { Badge, PageHeader } from "../components/ui";

const MY_SKINS_KEY = "tuxcraft:skins:v1";

interface SavedSkin {
  id: string;
  name: string;
  dataUrl: string;
  model: "classic" | "slim";
}

function loadMySkins(): SavedSkin[] {
  try {
    const raw = localStorage.getItem(MY_SKINS_KEY);
    const list = raw ? (JSON.parse(raw) as SavedSkin[]) : [];
    return Array.isArray(list) ? list.filter((s) => s && s.dataUrl) : [];
  } catch {
    return [];
  }
}

/** Draws a front view of a Minecraft skin (64x64 PNG) from its real texture regions. */
function SkinCanvas({
  dataUrl,
  slim,
  scale = 9,
}: {
  dataUrl: string;
  slim: boolean;
  scale?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (!dataUrl) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const armW = slim && img.width >= 64 ? 3 : 4;
      const totalW = armW * 2 + 8;
      canvas.width = totalW * scale;
      canvas.height = 32 * scale;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const part = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => {
        if (sx + sw > img.width || sy + sh > img.height) return;
        ctx.drawImage(img, sx, sy, sw, sh, dx * scale, dy * scale, sw * scale, sh * scale);
      };
      const xLeft = 0;
      const xBody = armW;
      const xRight = armW + 8;
      const xLegL = xBody;
      const xLegR = xBody + 4;
      // Base layers
      part(44, 20, armW, 12, xLeft, 8); // right arm (viewer's left)
      part(20, 20, 8, 12, xBody, 8); // body
      part(36, 52, armW, 12, xRight, 8); // left arm
      part(4, 20, 4, 12, xLegL, 20); // right leg
      part(20, 52, 4, 12, xLegR, 20); // left leg
      part(8, 8, 8, 8, xBody, 0); // head
      // Overlay layers (hat, jacket, sleeves, pants)
      if (img.height >= 64) {
        part(44, 36, armW, 12, xLeft, 8);
        part(20, 36, 8, 12, xBody, 8);
        part(52, 52, armW, 12, xRight, 8);
        part(4, 36, 4, 12, xLegL, 20);
        part(4, 52, 4, 12, xLegR, 20);
        part(40, 8, 8, 8, xBody, 0);
      }
    };
    img.src = dataUrl;
  }, [dataUrl, slim, scale]);
  return <canvas ref={ref} className="skin-canvas" />;
}

export function SkinsPage() {
  const { accounts, activeAccountId, backend, settings, syncSettings, pushToast } = useTuxCraft();
  const { t } = useI18n();
  const account =
    accounts.find((a) => a.id === activeAccountId) ??
    accounts[0] ?? { id: "none", name: "Player", type: "offline" as const, color: "#7c6cff" };
  const [model, setModel] = useState<"classic" | "slim">("classic");
  const [skinData, setSkinData] = useState<string | null>(null);
  const [nameTag, setNameTag] = useState<string>("");
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lookupName, setLookupName] = useState("");
  const [looking, setLooking] = useState(false);
  const [lookupResult, setLookupResult] = useState<SavedSkin | null>(null);
  const [mySkins, setMySkins] = useState<SavedSkin[]>(() => loadMySkins());
  const fileRef = useRef<HTMLInputElement>(null);
  const isMs = account.type === "microsoft" && backend;

  const persistSkins = (next: SavedSkin[]) => {
    setMySkins(next);
    try {
      localStorage.setItem(MY_SKINS_KEY, JSON.stringify(next.slice(0, 24)));
    } catch {
      /* ignore quota */
    }
  };

  const loadLocalForAccount = useCallback(() => {
    try {
      const raw = localStorage.getItem(`tuxcraft:skin:${account.id}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { dataUrl: string; model?: "classic" | "slim"; name?: string };
        if (parsed?.dataUrl) {
          setSkinData(parsed.dataUrl);
          setModel(parsed.model === "slim" ? "slim" : "classic");
          setNameTag(parsed.name ?? "");
          return;
        }
      }
    } catch {
      /* ignore */
    }
    setSkinData(null);
    setModel("classic");
    setNameTag("");
  }, [account.id]);

  useEffect(() => {
    loadLocalForAccount();
    let cancelled = false;
    if (backend && account.type === "microsoft" && account.skinUrl) {
      api
        .fetchDataUrl(account.skinUrl)
        .then((dataUrl) => {
          if (!cancelled) {
            setSkinData(dataUrl);
            setNameTag(account.name);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [account.id, account.type, account.name, account.skinUrl, backend, loadLocalForAccount]);

  const handleFile = (file?: File) => {
    if (!file) return;
    if (!file.type.includes("png") && !file.name.toLowerCase().endsWith(".png")) {
      pushToast("Нужен PNG-файл скина (64×64)");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setSkinData(dataUrl);
      setUploadName(file.name);
      setNameTag(file.name.replace(/\.png$/i, ""));
    };
    reader.readAsDataURL(file);
  };

  const saveLocalCurrent = () => {
    if (!skinData) return;
    try {
      localStorage.setItem(
        `tuxcraft:skin:${account.id}`,
        JSON.stringify({ dataUrl: skinData, model, name: nameTag }),
      );
    } catch {
      /* ignore */
    }
  };

  const applySkin = async () => {
    if (!skinData) {
      pushToast(t("skins.noSkinHint"));
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (isMs) {
        const saved = await api.uploadSkin(model, skinData);
        await syncSettings();
        const acc = saved.accounts.find((a) => a.id === account.id);
        if (acc?.skin_url) {
          try {
            setSkinData(await api.fetchDataUrl(acc.skin_url));
          } catch {
            /* keep preview */
          }
        }
        saveLocalCurrent();
        pushToast(t("skins.upload.applied"));
      } else {
        saveLocalCurrent();
        pushToast(
          backend && account.type === "offline"
            ? `${t("skins.upload.applied")} · ${t("skins.upload.offlineHint")}`
            : `${t("skins.upload.applied")} (${t("skins.upload.offlineHint")})`,
        );
      }
      // Remember in "my skins"
      const id = `${Date.now()}`;
      const item: SavedSkin = { id, name: nameTag || account.name, dataUrl: skinData, model };
      persistSkins([item, ...mySkins.filter((s) => s.dataUrl !== skinData)]);
    } catch (e) {
      pushToast(String(e));
    } finally {
      setBusy(false);
    }
  };

  const resetSkin = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (isMs) {
        await api.resetSkin();
        await syncSettings();
      }
      try {
        localStorage.removeItem(`tuxcraft:skin:${account.id}`);
      } catch {
        /* ignore */
      }
      setSkinData(null);
      setUploadName(null);
      setNameTag("");
      pushToast(t("skins.resetDone"));
    } catch (e) {
      pushToast(String(e));
    } finally {
      setBusy(false);
    }
  };

  const lookup = async () => {
    const nick = lookupName.trim();
    if (!nick) return;
    if (!backend) {
      pushToast(`${t("skins.lookup.btn")}: ${t("accounts.demoHint")}`);
      return;
    }
    setLooking(true);
    setLookupResult(null);
    try {
      const res = await api.skinLookup(nick);
      if (!res.skin_url) throw new Error(t("skins.noSkin"));
      const dataUrl = await api.fetchDataUrl(res.skin_url);
      setLookupResult({
        id: `lookup-${res.id ?? nick}`,
        name: res.name ?? nick,
        dataUrl,
        model: "classic",
      });
      pushToast(t("skins.lookup.found", { name: res.name ?? nick }));
    } catch (e) {
      pushToast(`${t("skins.lookup.btn")}: ${e}`);
    } finally {
      setLooking(false);
    }
  };

  const handleLookupPng = (e: React.MouseEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, 64, 64);
    setSkinData(canvas.toDataURL("image/png"));
    setModel("classic");
  };

  return (
    <div className="page">
      <PageHeader
        title={t("skins.title")}
        subtitle={t("skins.subtitle")}
        actions={
          <Badge tone={isMs ? "blue" : "default"}>
            {account.name} · {isMs ? "Microsoft" : "Offline"}
          </Badge>
        }
      />

      <div className="skins-layout">
        <div className="skin-stage glass">
          <div className="stage-glow" />
          <div className="stage-ring" />
          <div className="stage-grid" />
          <motion.div
            className="skin-figure"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 120, damping: 18 }}
          >
            {skinData ? (
              <SkinCanvas dataUrl={skinData} slim={model === "slim"} />
            ) : (
              <div className="skin-placeholder">
                <span>{t("skins.noSkin")}</span>
                <p className="muted small">{t("skins.noSkinHint")}</p>
              </div>
            )}
          </motion.div>
          <div className="stage-shadow" />

          <div className="stage-controls">
            <div className="segmented small">
              <button className={model === "classic" ? "active" : ""} onClick={() => setModel("classic")}>
                {t("skins.model.classic")}
              </button>
              <button className={model === "slim" ? "active" : ""} onClick={() => setModel("slim")}>
                {t("skins.model.slim")}
              </button>
            </div>
            <span className="badge badge-purple">{nameTag || account.name}</span>
          </div>
          <p className="muted small center stage-note">
            <Sparkles size={12} style={{ verticalAlign: "middle" }} /> 64×64 PNG ·{" "}
            {model === "slim" ? t("skins.model.slim") : t("skins.model.classic")}
          </p>
        </div>

        <div className="skins-side">
          <section className="panel glass">
            <div className="panel-head">
              <h2>{t("skins.upload.title")}</h2>
              <span className="muted small">{t("skins.upload.hint")}</span>
            </div>
            <div
              className={`dropzone ${dragging ? "dragging" : ""}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                handleFile(e.dataTransfer.files[0]);
              }}
            >
              <input
                ref={fileRef}
                type="file"
                accept="image/png"
                hidden
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <span className="dropzone-icon">
                <ImageUp size={22} />
              </span>
              <strong>{uploadName ?? t("skins.upload.drop")}</strong>
              <span className="muted small">
                {uploadName ? t("skins.upload.replace") : t("skins.upload.or")}
              </span>
            </div>
            <div className="upload-actions">
              <button className="btn btn-primary btn-sm full" onClick={() => void applySkin()} disabled={busy || !skinData}>
                {busy ? <Loader2 size={15} className="spin" /> : <Upload size={15} />} {t("skins.upload.apply")}
              </button>
              <button className="btn btn-ghost btn-sm full" onClick={() => void resetSkin()} disabled={busy}>
                <RotateCcw size={14} /> {t("skins.reset")}
              </button>
            </div>
            <p className="muted small" style={{ marginTop: 10 }}>
              {isMs ? t("skins.upload.msHint") : t("skins.upload.offlineHint")}
            </p>
          </section>

          <section className="panel glass">
            <div className="panel-head">
              <h2>{t("skins.lookup.title")}</h2>
            </div>
            <div className="input-row">
              <input
                placeholder={t("skins.lookup.placeholder")}
                value={lookupName}
                onChange={(e) => setLookupName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void lookup()}
              />
              <button className="btn btn-soft btn-sm" onClick={() => void lookup()} disabled={looking}>
                {looking ? <Loader2 size={14} className="spin" /> : <Search size={14} />} {t("skins.lookup.btn")}
              </button>
            </div>
            {lookupResult && (
              <div className="lookup-result">
                <div
                  className="lookup-preview"
                  onClick={() => {
                    setSkinData(lookupResult.dataUrl);
                    setNameTag(lookupResult.name);
                    pushToast(t("skins.mine.applied"));
                  }}
                  title={t("skins.mine.apply")}
                >
                  <SkinCanvas dataUrl={lookupResult.dataUrl} slim={false} scale={3} />
                </div>
                <div className="lookup-meta">
                  <strong>{lookupResult.name}</strong>
                  <button
                    className="btn btn-soft btn-sm"
                    onClick={() => {
                      setSkinData(lookupResult.dataUrl);
                      setNameTag(lookupResult.name);
                      persistSkins([
                        lookupResult,
                        ...mySkins.filter((s) => s.dataUrl !== lookupResult.dataUrl),
                      ]);
                      pushToast(t("skins.lookup.saved"));
                    }}
                  >
                    <Check size={14} /> {t("skins.lookup.save")}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="panel glass">
            <div className="panel-head">
              <h2>{t("skins.mine.title")}</h2>
              <span className="muted small">{mySkins.length}</span>
            </div>
            {mySkins.length === 0 ? (
              <p className="muted small">{t("skins.mine.empty")}</p>
            ) : (
              <div className="my-skins">
                {mySkins.map((s) => (
                  <div key={s.id} className="my-skin-chip">
                    <button
                      className="my-skin-btn"
                      title={`${s.name} · ${t("skins.mine.apply")}`}
                      onClick={() => {
                        setSkinData(s.dataUrl);
                        setModel(s.model);
                        setNameTag(s.name);
                        pushToast(t("skins.mine.applied"));
                      }}
                    >
                      <SkinCanvas dataUrl={s.dataUrl} slim={s.model === "slim"} scale={2.5} />
                    </button>
                    <span className="small">{s.name}</span>
                    <button
                      className="icon-btn tiny"
                      title={t("common.delete")}
                      onClick={() => persistSkins(mySkins.filter((x) => x.id !== s.id))}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
