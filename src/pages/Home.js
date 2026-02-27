import React, { useState, useRef, useCallback, createContext, useContext, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import Chat from "./Chat";
import Camera from "./Camera";
import Reels from "./Reels";
import Stories from "./Stories";
import Profile from "./Profile";

export const ThemeContext = createContext({ theme: "dark", setTheme: () => {} });
export function useTheme() { return useContext(ThemeContext); }

// Tab order — camera is NOT a swipe tab, it opens as a full overlay
// For swiping we use: chat(0) stories(1) reels(2) me(3)
const TABS    = ["chat", "stories", "reels", "me"];

// ── New Message Popup ──────────────────────────────────
function NewMsgToast({ msg, onDismiss, onOpen }) {
  const onDismissRef = useRef(onDismiss);
  useEffect(() => { onDismissRef.current = onDismiss; }, [onDismiss]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => onDismissRef.current(), 5000);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;

  return (
    <div onClick={onOpen}
      style={{ position:"fixed", top:52, left:12, right:12, zIndex:9999,
        background:"var(--bg2)", border:"1px solid var(--border)", borderRadius:18,
        padding:"12px 14px", display:"flex", alignItems:"center", gap:12,
        boxShadow:"var(--shadow-lg)", cursor:"pointer",
        backdropFilter:"blur(20px)", WebkitBackdropFilter:"blur(20px)",
        animation:"veilSlideDown 0.32s cubic-bezier(0.34,1.56,0.64,1) forwards" }}>
      <div style={{ width:42,height:42,borderRadius:"50%",flexShrink:0,overflow:"hidden",background:"linear-gradient(135deg,var(--accent),#A0402A)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,fontWeight:800,color:"#fff" }}>
        {msg.senderPhoto?<img src={msg.senderPhoto} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:msg.senderName?.[0]?.toUpperCase()}
      </div>
      <div style={{ flex:1,minWidth:0 }}>
        <div style={{ fontSize:13,fontWeight:800,color:"var(--text)",marginBottom:2 }}>{msg.senderName}</div>
        <div style={{ fontSize:13,color:"var(--text2)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap" }}>{msg.preview}</div>
      </div>
      <button onClick={e=>{ e.stopPropagation(); onDismiss(); }}
        style={{ background:"var(--surface)",border:"none",color:"var(--text3)",cursor:"pointer",padding:"4px 5px",borderRadius:8,lineHeight:1 }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>
  );
}

// ── Home ───────────────────────────────────────────────
export default function Home() {
  const nav = useNavigate();
  const [user] = useAuthState(auth);
  const [tab, setTab]   = useState("chat");
  const [theme, setTheme] = useState(() => localStorage.getItem("veil_theme") || "dark");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [newMsg, setNewMsg]         = useState(null);

  // Swipe detection
  const touchStartX   = useRef(null);
  const touchStartY   = useRef(null);
  const touchStartTab = useRef("chat");
  const isSwiping     = useRef(false);
  const [swipeDelta, setSwipeDelta] = useState(0); // live pixel offset while dragging
  const stripRef = useRef(null); // ref to the container div to measure actual width

  const seenIds  = useRef(new Set());
  const bootDone = useRef(false);
  const isReels  = tab === "reels";

  // ── Lazy-mount tracking — only render a tab once visited ──
  const [visited, setVisited] = useState(() => new Set(["chat"]));
  useEffect(() => {
    setVisited(prev => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  }, [tab]);

  // ── Theme ────────────────────────────────────────────
  useEffect(() => {
    const apply = (t) => {
      const dark = t === "system" ? window.matchMedia("(prefers-color-scheme:dark)").matches : t === "dark";
      document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    };
    apply(theme); localStorage.setItem("veil_theme", theme);
    if (theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme:dark)");
      mq.addEventListener("change", () => apply("system"));
      return () => mq.removeEventListener("change", () => apply("system"));
    }
  }, [theme]);

  // ── New message listener ─────────────────────────────
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(
      query(collection(db, "chats"), where("participants", "array-contains", user.uid)),
      (snap) => {
        snap.docChanges().forEach(change => {
          if (change.type !== "modified" && change.type !== "added") return;
          const chatId = change.doc.id;
          const chatData = change.doc.data();
          const unread = chatData.unreadCounts?.[user.uid] || 0;
          if (unread === 0) return;
          const ts = chatData.lastMessageAt?.seconds || Date.now();
          const msgId = `${chatId}:${ts}`;
          if (seenIds.current.has(msgId)) return;
          seenIds.current.add(msgId);
          if (!bootDone.current) return;
          const currentTabEl = document.getElementById("current-tab-ref");
          if (currentTabEl?.dataset?.tab === "chat") return;
          const otherId = chatData.participants?.find(p => p !== user.uid);
          setNewMsg({
            senderName:  chatData.names?.[otherId] || "Someone",
            senderPhoto: chatData.photos?.[otherId] || "",
            preview:     chatData.lastMessage || "New message",
            chatId,
          });
        });
        setTimeout(() => { bootDone.current = true; }, 1500);
      }
    );
    return () => unsub();
  }, [user]);

  // ── Swipe gesture ────────────────────────────────────
  const getW = () => stripRef.current?.offsetWidth || window.innerWidth || 390;

  const onTouchStart = useCallback((e) => {
    // Don't hijack vertical scrolls in reels
    touchStartX.current   = e.touches[0].clientX;
    touchStartY.current   = e.touches[0].clientY;
    touchStartTab.current = tab;
    isSwiping.current     = false;
    setSwipeDelta(0);
  }, [tab]);

  const onTouchMove = useCallback((e) => {
    if (!touchStartX.current) return;
    const dx = e.touches[0].clientX - touchStartX.current;
    const dy = e.touches[0].clientY - touchStartY.current;

    // Only intercept horizontal swipes; skip on reels (vertical scroll)
    if (isReels) return;
    if (!isSwiping.current) {
      if (Math.abs(dy) > Math.abs(dx)) return; // vertical — bail
      if (Math.abs(dx) > 8) { isSwiping.current = true; }
    }
    if (!isSwiping.current) return;

    const cur = TABS.indexOf(touchStartTab.current);
    // Clamp: can't swipe past first/last tab
    const W = getW();
    const maxDelta = cur < TABS.length - 1 ? -W : 0;
    const minDelta = cur > 0 ? W : 0;
    const clamped  = Math.max(maxDelta * 0.4, Math.min(minDelta * 0.4, dx));
    setSwipeDelta(clamped);
  }, [isReels]); // eslint-disable-line

  const onTouchEnd = useCallback((e) => {
    if (!touchStartX.current || isReels) { touchStartX.current = null; return; }
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    setSwipeDelta(0);
    if (!isSwiping.current) return;
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.7) return;
    const cur = TABS.indexOf(tab);
    if (dx < -60 && cur < TABS.length - 1) setTab(TABS[cur + 1]);
    if (dx >  60 && cur > 0)               setTab(TABS[cur - 1]);
  }, [tab, isReels]);

  if (cameraOpen) return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <Camera onClose={() => setCameraOpen(false)} />
    </ThemeContext.Provider>
  );

  const tabIdx = TABS.indexOf(tab);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <span id="current-tab-ref" data-tab={tab} style={{ display: "none" }} />

      <div style={{ height:"100dvh", display:"flex", flexDirection:"column", background:"var(--bg)", overflow:"hidden" }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}>

        {/* ── Sliding tab strip ─────────────────────────── */}
        {/*
          Each tab is absolutely positioned at left: (index * 100%).
          The outer div clips overflow and we translate the inner wrapper.
          This uses the ACTUAL container width, not vw — works on desktop too.
        */}
        <div ref={stripRef} style={{ flex:1, position:"relative", minHeight:0, overflow:"hidden" }}>
          {TABS.map((t, i) => {
            const isActive = t === tab;
            const offset   = (i - tabIdx) * 100;
            return (
              <div key={t} style={{
                position: "absolute",
                top: 0, bottom: 0, left: 0,
                width: "100%",
                background: t === "reels" ? "#000" : "var(--bg)",
                // Use translateX for sliding. overflow:hidden NOT set here so that
                // position:fixed children (comment sheets, story viewer) correctly
                // anchor to the viewport rather than this clipping ancestor.
                transform: `translateX(calc(${offset * 100}% + ${swipeDelta}px))`,
                transition: swipeDelta === 0 ? "transform 0.32s cubic-bezier(0.25,1,0.5,1)" : "none",
                willChange: "transform",
                // Hide & block input on inactive tabs so their fixed-position overlays
                // (comment sheets, viewers) are invisible and non-interactive
                visibility: isActive ? "visible" : "hidden",
                pointerEvents: isActive ? "auto" : "none",
              }}>
                {visited.has(t) && t === "chat"    && <Chat />}
                {visited.has(t) && t === "stories" && <Stories />}
                {visited.has(t) && t === "reels"   && <Reels isTabActive={tab === "reels"} />}
                {visited.has(t) && t === "me"      && <Profile />}
              </div>
            );
          })}
        </div>

        {/* ── Bottom nav — always rendered so layout is stable ── */}
        {/* On reels: slides down out of view so content is fully immersive */}
        <nav className="bottom-nav" style={{
          transform: isReels ? "translateY(100%)" : "translateY(0)",
          transition: "transform 0.3s cubic-bezier(0.25,1,0.5,1)",
          pointerEvents: isReels ? "none" : "auto",
        }}>
          <NavBtn active={tab === "chat"}    onClick={() => setTab("chat")}    label="Chats">
            <svg viewBox="0 0 24 24" fill={tab==="chat"?"currentColor":"none"} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          </NavBtn>
          <NavBtn active={tab === "stories"} onClick={() => setTab("stories")} label="Stories">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><circle cx="12" cy="12" r="3.5" fill={tab==="stories"?"currentColor":"none"}/><circle cx="12" cy="12" r="8" strokeDasharray="2.5 2"/></svg>
          </NavBtn>
          <button className="nav-camera-btn" onClick={() => setCameraOpen(true)} aria-label="Camera">
            <div className="nav-camera-inner">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            </div>
          </button>
          <NavBtn active={tab === "reels"} onClick={() => setTab("reels")} label="Reels">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><rect x="2" y="2" width="20" height="20" rx="2.5" fill={tab==="reels"?"currentColor":"none"} opacity="0.12"/><rect x="2" y="2" width="20" height="20" rx="2.5"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor"/></svg>
          </NavBtn>
          <NavBtn active={tab === "me"} onClick={() => setTab("me")} label="Me">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><circle cx="12" cy="8" r="4" fill={tab==="me"?"currentColor":"none"} opacity="0.2"/><circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 1 0-16 0"/></svg>
          </NavBtn>
        </nav>

        {/* Reels: floating nav pills so user can leave the tab */}
        {isReels && (
          <div style={{ position:"fixed", bottom:20, left:"50%", transform:"translateX(-50%)", zIndex:200, display:"flex", gap:8 }}>
            {["chat","stories","me"].map(t => (
              <button key={t} onClick={() => setTab(t)}
                style={{ padding:"7px 16px", borderRadius:20, background:"rgba(0,0,0,0.6)", border:"1px solid rgba(255,255,255,0.18)", color:"#fff", fontWeight:700, fontSize:12, cursor:"pointer", backdropFilter:"blur(10px)", WebkitBackdropFilter:"blur(10px)", fontFamily:"inherit", textTransform:"capitalize" }}>
                {t === "chat" ? "💬" : t === "stories" ? "⭕" : "👤"} {t.charAt(0).toUpperCase()+t.slice(1)}
              </button>
            ))}
          </div>
        )}
      </div>

      <NewMsgToast msg={newMsg} onDismiss={() => setNewMsg(null)}
        onOpen={() => { nav(`/chat/${newMsg.chatId}`); setNewMsg(null); }} />
    </ThemeContext.Provider>
  );
}

function NavBtn({ active, onClick, label, children }) {
  return (
    <button className={`nav-btn${active ? " active" : ""}`} onClick={onClick}>
      {children}
      <span className="label">{label}</span>
    </button>
  );
}