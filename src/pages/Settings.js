import React, { useState, useContext, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  signOut, EmailAuthProvider,
  reauthenticateWithCredential, deleteUser, updateProfile
} from "firebase/auth";
import {
  doc, updateDoc, getDocs, collection,
  query, where, writeBatch, getDoc
} from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";
import { ThemeContext } from "./Home";

/* ─── Image compress + upload ────────────────────────────── */
async function compressAndUpload(file) {
  let cn = process.env.REACT_APP_CLOUDINARY_CLOUD_NAME || localStorage.getItem("veil_cloud_name");
  let pr = process.env.REACT_APP_CLOUDINARY_PRESET    || localStorage.getItem("veil_cloud_preset");
  if (!cn) { cn = window.prompt("Cloudinary Cloud Name:"); if (!cn) throw new Error("Cancelled"); localStorage.setItem("veil_cloud_name", cn.trim()); cn = cn.trim(); }
  if (!pr) { pr = window.prompt("Cloudinary unsigned preset:"); if (!pr) throw new Error("Cancelled"); localStorage.setItem("veil_cloud_preset", pr.trim()); pr = pr.trim(); }
  const compressed = await new Promise(res => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const s = Math.min(1, 1080 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => res(b || file), "image/jpeg", 0.85);
    };
    img.onerror = () => res(file); img.src = url;
  });
  const fd = new FormData(); fd.append("file", compressed); fd.append("upload_preset", pr); fd.append("folder", "veil_profiles");
  const r = await fetch(`https://api.cloudinary.com/v1_1/${cn}/image/upload`, { method: "POST", body: fd });
  const d = await r.json();
  if (!d.secure_url) { if (d.error?.message?.includes("preset")) localStorage.removeItem("veil_cloud_preset"); throw new Error(d.error?.message || "Upload failed"); }
  return d.secure_url;
}

/* ─── Wallpaper presets ──────────────────────────────────── */
const WALLPAPERS = [
  { id: "none",      label: "None",       preview: null,                        style: {} },
  { id: "warm",      label: "Warm",       preview: "linear-gradient(135deg,#F5EBE0,#EDCFB4,#D9A87C)", style: { background: "linear-gradient(160deg,#F5EBE0 0%,#EDCFB4 50%,#D9A87C 100%)" } },
  { id: "midnight",  label: "Midnight",   preview: "linear-gradient(135deg,#0F0C29,#302B63,#24243e)", style: { background: "linear-gradient(160deg,#0F0C29 0%,#302B63 50%,#24243e 100%)" } },
  { id: "forest",    label: "Forest",     preview: "linear-gradient(135deg,#134E5E,#71B280)",          style: { background: "linear-gradient(160deg,#134E5E 0%,#71B280 100%)" } },
  { id: "rose",      label: "Rose",       preview: "linear-gradient(135deg,#f8b4c8,#d4709a,#9b1d5e)", style: { background: "linear-gradient(160deg,#f8b4c8 0%,#d4709a 50%,#9b1d5e 100%)" } },
  { id: "coal",      label: "Coal",       preview: "linear-gradient(135deg,#1a1a2e,#16213e,#0f3460)",  style: { background: "linear-gradient(160deg,#1a1a2e 0%,#16213e 50%,#0f3460 100%)" } },
  { id: "aurora",    label: "Aurora",     preview: "linear-gradient(135deg,#00C9FF,#92FE9D)",          style: { background: "linear-gradient(160deg,#00C9FF 0%,#92FE9D 100%)" } },
  { id: "custom",    label: "Custom",     preview: null,                        style: {} },
];

/* ─── UI components ──────────────────────────────────────── */

/* ─── Settings icons — stroke SVGs matching bottom-nav style ─── */
const S = 20;
const IC = { width: S, height: S, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.9", strokeLinecap: "round", strokeLinejoin: "round" };

const IcoKey      = () => <svg {...IC}><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>;
const IcoShield   = () => <svg {...IC}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>;
const IcoBlock    = () => <svg {...IC}><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>;
const IcoDot      = () => <svg {...IC}><circle cx="12" cy="12" r="4" fill="currentColor" opacity="0.2"/><circle cx="12" cy="12" r="4"/></svg>;
const IcoCheck    = () => <svg {...IC}><polyline points="20 6 9 17 4 12"/></svg>;
const IcoMsg      = () => <svg {...IC}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>;
const IcoReels    = () => <svg {...IC}><rect x="2" y="2" width="20" height="20" rx="2.5"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor" opacity="0.75" stroke="none"/></svg>;
const IcoStories  = () => <svg {...IC}><circle cx="12" cy="12" r="9" strokeDasharray="3 2.5"/><circle cx="12" cy="12" r="3.5"/></svg>;
const IcoTrash    = () => <svg {...IC}><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>;
const IcoDownload = () => <svg {...IC}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>;
const IcoHelp     = () => <svg {...IC}><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><circle cx="12" cy="17" r=".5" fill="currentColor" strokeWidth="2"/></svg>;
const IcoBug      = () => <svg {...IC}><circle cx="12" cy="11" r="5"/><path d="M12 6V3"/><path d="M17 11h3"/><path d="M4 11h3"/><path d="M7.5 16.5L5 19"/><path d="M16.5 16.5L19 19"/><path d="M7.5 7.5L5 5"/><path d="M16.5 7.5L19 5"/></svg>;
const IcoInfo     = () => <svg {...IC}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="8" strokeWidth="2.5"/><path d="M11 12h1v5h1"/></svg>;
const IcoLogout   = () => <svg {...IC}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>;
const IcoTheme    = () => <svg {...IC}><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>;

function Group({ title, children }) {
  const kids = React.Children.toArray(children).filter(Boolean);
  return (
    <div style={{ marginBottom: 22 }}>
      <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.14em", color: "var(--text3)", marginBottom: 8, textTransform: "uppercase", paddingLeft: 4 }}>{title}</p>
      <div style={{ background: "var(--surface)", borderRadius: 16, overflow: "hidden", border: "0.5px solid var(--border)" }}>
        {kids.map((child, i) => React.cloneElement(child, { isLast: i === kids.length - 1 }))}
      </div>
    </div>
  );
}

function Row({ icon, label, sub, value, onClick, danger, toggle, toggled, isLast, children }) {
  return (
    <button onClick={onClick}
      style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", background: "none", border: "none", borderBottom: isLast ? "none" : "0.5px solid var(--border)", color: danger ? "var(--danger)" : "var(--text)", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}>
      <span style={{ flexShrink: 0, width: 24, height: 24, display: "flex", alignItems: "center", justifyContent: "center", color: danger ? "var(--danger)" : "var(--text2)" }}>{icon}</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{label}</div>
        {sub && <div style={{ fontSize: 11, color: "var(--text3)", marginTop: 1 }}>{sub}</div>}
      </div>
      {children}
      {toggle !== undefined && (
        <div style={{ width: 46, height: 26, borderRadius: 13, position: "relative", flexShrink: 0, background: toggled ? "var(--accent)" : "var(--surface2)", transition: "background 0.25s" }}>
          <div style={{ position: "absolute", top: 3, left: toggled ? 23 : 3, width: 20, height: 20, borderRadius: "50%", background: "#fff", transition: "left 0.22s", boxShadow: "0 1px 4px rgba(0,0,0,0.25)" }} />
        </div>
      )}
      {value && !children && <span style={{ fontSize: 12, color: "var(--text3)" }}>{value}</span>}
      {toggle === undefined && !value && !children && !danger && <span style={{ color: "var(--text3)", fontSize: 18 }}>›</span>}
    </button>
  );
}

/* ─── Theme selector ─────────────────────────────────────── */
const IcoSun    = () => <svg {...IC}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>;
const IcoMoon   = () => <svg {...IC}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>;
const IcoSystem = () => <svg {...IC}><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>;
const IcoStar   = () => <svg {...IC}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor" opacity="0.15"/><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>;

const THEMES = [
  { id: "light",  label: "Light",  Icon: IcoSun },
  { id: "dark",   label: "Dark",   Icon: IcoMoon },
  { id: "system", label: "System", Icon: IcoSystem },
  { id: "pro",    label: "Pro",    Icon: IcoStar, locked: true },
];

function ThemeSelector({ current, onChange }) {
  return (
    <div style={{ display: "flex", gap: 8, padding: "12px 14px", flexWrap: "wrap" }}>
      {THEMES.map(t => {
        const active = current === t.id;
        return (
          <button key={t.id} onClick={() => !t.locked && onChange(t.id)}
            style={{
              flex: 1, minWidth: 68, padding: "10px 6px",
              background: active ? "var(--accent)" : "var(--bg3)",
              border: active ? "none" : "1px solid var(--border)",
              borderRadius: 12, cursor: t.locked ? "default" : "pointer",
              display: "flex", flexDirection: "column", alignItems: "center", gap: 5,
              opacity: t.locked ? 0.5 : 1,
              fontFamily: "inherit", position: "relative",
            }}>
            <t.Icon />
            <span style={{ fontSize: 11, fontWeight: 700, color: active ? "#fff" : "var(--text2)" }}>{t.label}</span>
            {t.locked && (
              <div style={{ position: "absolute", top: 5, right: 5, background: "#B85C38", borderRadius: 6, padding: "1px 4px", fontSize: 7, fontWeight: 800, color: "#fff", letterSpacing: "0.05em" }}>PRO</div>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ─── Wallpaper selector ─────────────────────────────────── */
function WallpaperSelector({ current, onSelect, wallpaperInputRef }) {
  return (
    <div style={{ padding: "10px 14px 14px" }}>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2, scrollbarWidth: "none" }}>
        {WALLPAPERS.map(w => {
          const active = current === w.id;
          if (w.id === "custom") {
            return (
              <button key={w.id} onClick={() => wallpaperInputRef.current?.click()}
                style={{ flexShrink: 0, width: 52, height: 52, borderRadius: 12, background: "var(--bg3)", border: `2px solid ${active ? "var(--accent)" : "var(--border)"}`, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, fontFamily: "inherit" }}>
                <span style={{ fontSize: 18 }}>🖼️</span>
                <span style={{ fontSize: 8, fontWeight: 700, color: "var(--text3)" }}>Own</span>
              </button>
            );
          }
          return (
            <button key={w.id} onClick={() => onSelect(w.id)}
              style={{ flexShrink: 0, width: 52, height: 52, borderRadius: 12, background: w.preview || "var(--bg3)", border: `2px solid ${active ? "var(--accent)" : "var(--border)"}`, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "inherit", position: "relative", overflow: "hidden" }}>
              {!w.preview && <span style={{ fontSize: 18 }}>⬜</span>}
              {active && (
                <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"><polyline points="20 6 9 17 4 12" /></svg>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Main component ─────────────────────────────────────── */
export default function Settings() {
  const nav = useNavigate();
  const [user]  = useAuthState(auth);
  const { theme, setTheme } = useContext(ThemeContext);

  // Wallpaper state — stored in localStorage
  const [wallpaper, setWallpaper] = useState(() => localStorage.getItem("veil_wallpaper") || "none");
  const wallpaperInputRef = useRef(null);

  // Profile photo
  const [photoUploading, setPhotoUploading] = useState(false);
  const photoInputRef = useRef(null);
  const [currentPhoto, setCurrentPhoto] = useState(user?.photoURL || "");

  // Password change
  const [showPw, setShowPw] = useState(false);
  const [pw, setPw]         = useState({ current: "", next: "", confirm: "" });

  // Delete account
  const [showDelete, setShowDelete] = useState(false);
  const [deleteStep, setDeleteStep] = useState(1);
  const [deletePw, setDeletePw]     = useState("");
  const [deleting, setDeleting]     = useState(false);

  // Toggles
  const [notifs,  setNotifs]  = useState({ messages: true, reels: true, stories: true });
  const [privacy, setPrivacy] = useState({ showOnline: true, readReceipts: true });

  const logout = async () => { await signOut(auth); nav("/"); };

  /* ── Theme ── */
  const applyTheme = (t) => {
    if (t === "pro") { toast("Pro themes coming soon — stay tuned 🚀"); return; }
    setTheme(t);
    // Immediately apply to document so it takes effect even before re-render
    const dark = t === "system" ? window.matchMedia("(prefers-color-scheme:dark)").matches : t === "dark";
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    localStorage.setItem("veil_theme", t);
    toast.success(`Theme: ${t.charAt(0).toUpperCase() + t.slice(1)}`);
  };

  /* ── Wallpaper ── */
  const applyWallpaper = (id) => {
    setWallpaper(id);
    localStorage.setItem("veil_wallpaper", id);
    toast.success("Wallpaper updated");
  };

  const onWallpaperFile = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const url = URL.createObjectURL(file);
    localStorage.setItem("veil_wallpaper_custom", url);
    setWallpaper("custom");
    localStorage.setItem("veil_wallpaper", "custom");
    toast.success("Custom wallpaper set");
    e.target.value = "";
  };

  /* ── Profile photo ── */
  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    setPhotoUploading(true);
    const tid = toast.loading("Uploading photo…");
    try {
      const url = await compressAndUpload(file);
      await updateProfile(user, { photoURL: url });
      await updateDoc(doc(db, "users", user.uid), { photoURL: url });
      setCurrentPhoto(url);
      toast.success("Photo updated!", { id: tid });
    } catch (err) { toast.error(err.message || "Upload failed", { id: tid }); }
    setPhotoUploading(false);
    e.target.value = "";
  };

  const removePhoto = async () => {
    if (!window.confirm("Remove your profile photo?")) return;
    const tid = toast.loading("Removing…");
    try {
      await updateProfile(user, { photoURL: "" });
      await updateDoc(doc(db, "users", user.uid), { photoURL: "" });
      setCurrentPhoto("");
      toast.success("Photo removed", { id: tid });
    } catch (err) { toast.error(err.message || "Failed", { id: tid }); }
  };

  /* ── Change password ── */
  const changePassword = async () => {
    if (pw.next !== pw.confirm) { toast.error("Passwords don't match"); return; }
    if (pw.next.length < 6) { toast.error("Min 6 characters"); return; }
    try {
      const cred = EmailAuthProvider.credential(user.email, pw.current);
      await reauthenticateWithCredential(user, cred);
      const { updatePassword } = await import("firebase/auth");
      await updatePassword(user, pw.next);
      const profileSnap = await getDoc(doc(db, "users", user.uid));
      const uname = profileSnap.data()?.username;
      if (uname) localStorage.setItem(`veil_pw_${uname}`, pw.next);
      toast.success("Password updated!");
      setPw({ current: "", next: "", confirm: "" });
      setShowPw(false);
    } catch { toast.error("Wrong current password"); }
  };

  /* ── Delete account ── */
  const deleteAccount = async () => {
    if (!deletePw) { toast.error("Enter your password"); return; }
    setDeleting(true);
    const tid = toast.loading("Verifying…");
    try {
      const cred = EmailAuthProvider.credential(user.email, deletePw);
      await reauthenticateWithCredential(user, cred);
      const uid = user.uid;
      toast.loading("Deleting account…", { id: tid });
      await deleteUser(user);
      // Clean up local saved data
      const profileSnap = await getDoc(doc(db, "users", uid)).catch(() => null);
      const uname = profileSnap?.data()?.username;
      if (uname) {
        localStorage.removeItem(`veil_pw_${uname}`);
        const saved = JSON.parse(localStorage.getItem("veil_accounts") || "[]").filter(a => a.username !== uname);
        localStorage.setItem("veil_accounts", JSON.stringify(saved));
      }
      // Firestore cleanup (background)
      try {
        const [reelSnap, storySnap, friendSnap] = await Promise.all([
          getDocs(query(collection(db, "reels"),          where("uid", "==", uid))),
          getDocs(query(collection(db, "stories"),        where("uid", "==", uid))),
          getDocs(query(collection(db, "friendRequests"), where("from", "==", uid))),
        ]);
        const batch = writeBatch(db);
        for (const rd of reelSnap.docs) {
          const cSnap = await getDocs(collection(db, "reels", rd.id, "comments"));
          cSnap.docs.forEach(c => batch.delete(c.ref));
          batch.delete(rd.ref);
        }
        storySnap.docs.forEach(d => batch.delete(d.ref));
        friendSnap.docs.forEach(d => batch.delete(d.ref));
        batch.delete(doc(db, "users", uid));
        await batch.commit();
      } catch { /* silent — auth already deleted */ }
      toast.success("Account deleted", { id: tid });
      nav("/");
    } catch (err) {
      if (err.code === "auth/wrong-password" || err.code === "auth/invalid-credential") {
        toast.error("Wrong password", { id: tid });
      } else if (err.code === "auth/requires-recent-login") {
        toast.error("Log out and back in, then try again", { id: tid });
      } else {
        toast.error(err.message || "Failed", { id: tid });
      }
      setDeleting(false);
    }
  };

  const displayName = user?.displayName || "You";
  const initials    = displayName[0]?.toUpperCase() || "?";
  const themeLabel  = THEMES.find(t => t.id === theme)?.label || "Dark";

  return (
    <div style={{ height: "100dvh", background: "var(--bg)", display: "flex", flexDirection: "column" }}>

      {/* Header */}
      <div style={{ padding: "calc(env(safe-area-inset-top, 44px) + 6px) 20px 16px", display: "flex", alignItems: "center", gap: 12, flexShrink: 0, background: "var(--bg2)", borderBottom: "0.5px solid var(--border)" }}>
        <button onClick={() => nav(-1)} style={{ background: "none", border: "none", color: "var(--text)", cursor: "pointer", padding: "4px 8px", display: "flex", alignItems: "center" }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <h2 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", letterSpacing: "-0.5px" }}>Settings</h2>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px 60px" }}>

        {/* ── Profile photo card ── */}
        <div style={{ background: "var(--surface)", borderRadius: 16, border: "0.5px solid var(--border)", padding: 16, marginBottom: 22, display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ position: "relative", flexShrink: 0 }}>
            <div style={{ width: 64, height: 64, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#B85C38,#8B3A1C)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 800, color: "#fff", border: "2px solid var(--accent)" }}>
              {currentPhoto
                ? <img src={currentPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                : initials
              }
            </div>
            {photoUploading && (
              <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <div className="spinner" style={{ width: 20, height: 20, borderWidth: 2, borderColor: "rgba(255,255,255,0.3)", borderTopColor: "#fff" }} />
              </div>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: "var(--text)", marginBottom: 2 }}>{displayName}</div>
            <div style={{ color: "var(--text3)", fontSize: 12, marginBottom: 10 }}>Tap to update your photo</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input ref={photoInputRef} type="file" accept="image/*" onChange={handlePhotoChange} style={{ display: "none" }} />
              <button onClick={() => photoInputRef.current?.click()} disabled={photoUploading}
                style={{ padding: "7px 14px", background: "var(--accent)", border: "none", borderRadius: 20, color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "inherit", opacity: photoUploading ? 0.6 : 1 }}>
                {photoUploading ? "Uploading…" : "Change Photo"}
              </button>
              {currentPhoto && (
                <button onClick={removePhoto}
                  style={{ padding: "7px 14px", background: "transparent", border: "1px solid var(--border)", borderRadius: 20, color: "var(--text3)", fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ── Appearance ── */}
        <div style={{ marginBottom: 22 }}>
          <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.14em", color: "var(--text3)", marginBottom: 8, textTransform: "uppercase", paddingLeft: 4 }}>Appearance</p>
          <div style={{ background: "var(--surface)", borderRadius: 16, overflow: "hidden", border: "0.5px solid var(--border)" }}>
            {/* Theme row — expands to show selector */}
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px" }}>
                <span style={{ flexShrink: 0, width: 24, height: 24, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text2)" }}><IcoTheme/></span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>Theme</div>
                  <div style={{ fontSize: 11, color: "var(--text3)", marginTop: 1 }}>Currently: {themeLabel}</div>
                </div>
              </div>
              <ThemeSelector current={theme} onChange={applyTheme} />
            </div>


          </div>
        </div>

        {/* ── Security ── */}
        <Group title="Security">
          <Row icon={<IcoKey/>} label="Change Password" onClick={() => setShowPw(v => !v)} />
          <Row icon={<IcoShield/>} label="Two-Factor Auth"   sub="Coming soon" onClick={() => {}} />
          <Row icon={<IcoBlock/>} label="Blocked Users"      sub="Coming soon" onClick={() => {}} />
        </Group>

        {showPw && (
          <div style={{ marginBottom: 20, display: "flex", flexDirection: "column", gap: 10 }}>
            <input type="password" placeholder="Current password"  value={pw.current}  onChange={e => setPw(p => ({ ...p, current:  e.target.value }))} />
            <input type="password" placeholder="New password"      value={pw.next}     onChange={e => setPw(p => ({ ...p, next:     e.target.value }))} />
            <input type="password" placeholder="Confirm new"       value={pw.confirm}  onChange={e => setPw(p => ({ ...p, confirm:  e.target.value }))} />
            <button className="primary" onClick={changePassword}>Update Password</button>
          </div>
        )}

        {/* ── Privacy ── */}
        <Group title="Privacy">
          <Row icon={<IcoDot/>} label="Show Online Status" toggle toggled={privacy.showOnline}    onClick={() => setPrivacy(p => ({ ...p, showOnline:    !p.showOnline }))} />
          <Row icon={<IcoCheck/>} label="Read Receipts"      toggle toggled={privacy.readReceipts} onClick={() => setPrivacy(p => ({ ...p, readReceipts: !p.readReceipts }))} />
        </Group>

        {/* ── Notifications ── */}
        <Group title="Notifications">
          <Row icon={<IcoMsg/>} label="Messages" toggle toggled={notifs.messages} onClick={() => setNotifs(n => ({ ...n, messages: !n.messages }))} />
          <Row icon={<IcoReels/>} label="Reels"    toggle toggled={notifs.reels}    onClick={() => setNotifs(n => ({ ...n, reels:    !n.reels }))} />
          <Row icon={<IcoStories/>} label="Stories"  toggle toggled={notifs.stories}  onClick={() => setNotifs(n => ({ ...n, stories:  !n.stories }))} />
        </Group>

        {/* ── Storage ── */}
        <Group title="Storage">
          <Row icon={<IcoTrash/>} label="Clear Cache"        onClick={() => { localStorage.clear(); toast.success("Cache cleared!"); }} />
          <Row icon={<IcoDownload/>} label="Download My Data"   sub="Coming soon" onClick={() => {}} />
        </Group>

        {/* ── Support ── */}
        <Group title="Support">
          <Row icon={<IcoHelp/>} label="Help Center"  sub="Coming soon" onClick={() => {}} />
          <Row icon={<IcoBug/>} label="Report a Bug" sub="Coming soon" onClick={() => {}} />
          <Row icon={<IcoInfo/>} label="About Veil"   value="v5.0"     onClick={() => {}} />
        </Group>

        {/* ── Account ── */}
        <Group title="Account">
          <Row icon={<IcoLogout/>} label="Log Out" onClick={logout} danger />
        </Group>

        {/* ── Delete account ── */}
        <div style={{ background: "rgba(220,38,38,0.05)", border: "1.5px solid rgba(220,38,38,0.18)", borderRadius: 16, padding: 18, marginTop: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <span style={{ fontSize: 20 }}>⚠️</span>
            <p style={{ fontSize: 14, fontWeight: 800, color: "var(--danger)" }}>Delete Account</p>
          </div>
          <p style={{ fontSize: 12, color: "var(--text3)", lineHeight: 1.7, marginBottom: 16 }}>
            Permanently deletes your account, posts, stories, and messages. Cannot be undone.
          </p>

          {!showDelete ? (
            <button onClick={() => { setShowDelete(true); setDeleteStep(1); }}
              style={{ width: "100%", padding: 13, background: "transparent", border: "1.5px solid rgba(220,38,38,0.5)", borderRadius: 12, color: "var(--danger)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
              Delete My Account
            </button>
          ) : deleteStep === 1 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ background: "rgba(220,38,38,0.08)", borderRadius: 10, padding: 12 }}>
                <p style={{ fontSize: 13, fontWeight: 700, color: "var(--danger)", marginBottom: 4 }}>Are you absolutely sure?</p>
                <p style={{ fontSize: 12, color: "var(--text3)", lineHeight: 1.6 }}>Everything will be permanently gone. No recovery.</p>
              </div>
              <button onClick={() => setDeleteStep(2)}
                style={{ width: "100%", padding: 13, background: "var(--danger)", border: "none", borderRadius: 12, color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
                Yes, I'm sure — Continue
              </button>
              <button onClick={() => { setShowDelete(false); setDeleteStep(1); setDeletePw(""); }}
                style={{ width: "100%", padding: 13, background: "transparent", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text2)", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: 13 }}>
                Cancel
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <p style={{ fontSize: 12, color: "var(--text3)" }}>Enter your password to confirm:</p>
              <input type="password" placeholder="Your password" value={deletePw} onChange={e => setDeletePw(e.target.value)} style={{ borderColor: "rgba(220,38,38,0.4)" }} />
              <button onClick={deleteAccount} disabled={deleting}
                style={{ width: "100%", padding: 13, background: "var(--danger)", border: "none", borderRadius: 12, color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14, opacity: deleting ? 0.6 : 1 }}>
                {deleting ? "Deleting everything…" : "Delete My Account Forever"}
              </button>
              <button onClick={() => { setShowDelete(false); setDeleteStep(1); setDeletePw(""); }}
                style={{ width: "100%", padding: 13, background: "transparent", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text2)", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: 13 }}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}