import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  collection, query, where, onSnapshot, orderBy,
  doc, deleteDoc, getDocs
} from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

const MASTER_USERNAME = "veil_app";

// ── Cache master UID in memory so it never needs a round-trip again ──
let _cachedMasterUid = "";
let _masterUidPromise = null;
function getMasterUid() {
  if (_cachedMasterUid) return Promise.resolve(_cachedMasterUid);
  if (_masterUidPromise) return _masterUidPromise;
  _masterUidPromise = getDocs(
    query(collection(db, "users"), where("username", "==", MASTER_USERNAME))
  ).then(s => {
    _cachedMasterUid = s.docs[0]?.data()?.uid || "__none__";
    return _cachedMasterUid;
  });
  return _masterUidPromise;
}

function timeAgo(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const s = Math.floor((Date.now() - d) / 1000);
  if (s < 60)    return "now";
  if (s < 3600)  return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Avatar({ photo, name, size = 50, online = false, isGroup = false }) {
  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <div style={{
        width: size, height: size, borderRadius: "50%", overflow: "hidden",
        background: isGroup
          ? "linear-gradient(135deg,#4A6FCC,#2A3F8B)"
          : "linear-gradient(135deg,#C4714A,#8B3A1C)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: isGroup ? size * 0.44 : size * 0.36, fontWeight: 700, color: "#fff",
      }}>
        {photo
          ? <img src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          : isGroup ? "👥" : (name?.[0] || "?").toUpperCase()
        }
      </div>
      {online && !isGroup && (
        <div style={{
          position: "absolute", bottom: 1, right: 1,
          width: size * 0.24, height: size * 0.24,
          borderRadius: "50%", background: "var(--green)", border: "2px solid var(--bg2)",
        }} />
      )}
    </div>
  );
}

/* ── Swipeable chat row ──────────────────────────────────── */
function ChatRow({ chat, user, onOpen, onDelete }) {
  const [swipeX, setSwipeX]       = useState(0);
  const [animating, setAnimating] = useState(false);
  const startX  = useRef(null);
  const isGroup = chat.isGroup || false;
  const otherId = chat.participants?.find(p => p !== user?.uid);
  const name    = isGroup ? (chat.groupName || "Group") : (chat.names?.[otherId]  || "User");
  const photo   = isGroup ? (chat.groupPhoto || "") : (chat.photos?.[otherId] || "");
  const unread  = Math.max(0, chat.unreadCounts?.[user?.uid] || 0);

  const onTouchStart = e => { startX.current = e.touches[0].clientX; };
  const onTouchMove  = e => {
    if (startX.current == null) return;
    const dx = e.touches[0].clientX - startX.current;
    if (dx < 0)       setSwipeX(Math.max(dx, -80));
    else if (swipeX < 0) setSwipeX(Math.min(0, swipeX + dx));
  };
  const onTouchEnd = () => {
    setAnimating(true);
    setSwipeX(swipeX < -45 ? -80 : 0);
    setTimeout(() => setAnimating(false), 260);
    startX.current = null;
  };

  return (
    <div style={{ position: "relative", overflow: "hidden" }}>
      <div style={{
        position: "absolute", right: 0, top: 0, bottom: 0, width: 80,
        background: "var(--danger)", display: "flex", alignItems: "center",
        justifyContent: "center", cursor: "pointer",
      }} onClick={() => onDelete(chat.id)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
        </svg>
      </div>
      <div
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
        onClick={() => { if (swipeX === 0) onOpen(chat.id); else setSwipeX(0); }}
        onPointerDown={e => { if (swipeX === 0) e.currentTarget.style.background = "var(--bg3)"; }}
        onPointerUp={e   => e.currentTarget.style.background = "var(--bg2)"}
        onPointerLeave={e => e.currentTarget.style.background = "var(--bg2)"}
        style={{
          display: "flex", alignItems: "center", gap: 13,
          padding: "12px 18px", background: "var(--bg2)",
          cursor: "pointer", position: "relative", zIndex: 1,
          transform: `translateX(${swipeX}px)`,
          transition: animating ? "transform 0.26s cubic-bezier(0.25,1,0.5,1)" : "none",
        }}>
        <Avatar photo={photo} name={isGroup ? "👥" : name} size={50} isGroup={isGroup} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 3 }}>
            <span style={{ fontWeight: unread > 0 ? 700 : 600, fontSize: 15, color: "var(--text)", letterSpacing: "-0.02em" }}>{name}</span>
            <span style={{ fontSize: 11, color: "var(--text3)", fontWeight: 500 }}>{timeAgo(chat.lastMessageAt)}</span>
          </div>
          <p style={{ fontSize: 13, color: unread > 0 ? "var(--text2)" : "var(--text3)", fontWeight: unread > 0 ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {chat.lastMessage || "Say hello 👋"}
          </p>
        </div>
        {unread > 0 && (
          <div style={{ minWidth: 20, height: 20, background: "var(--accent)", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#fff", padding: "0 5px", flexShrink: 0 }}>
            {unread > 9 ? "9+" : unread}
          </div>
        )}
      </div>
      <div style={{ height: "0.5px", background: "var(--border)", margin: "0 0 0 83px" }} />
    </div>
  );
}

/* ── Friend name bar ─────────────────────────────────────── */
function FriendBar({ friend, onClick }) {
  const [pressed, setPressed] = useState(false);
  return (
    <div
      onClick={onClick}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      style={{
        display: "flex", alignItems: "center", gap: 13,
        padding: "11px 18px",
        background: pressed ? "var(--bg3)" : "var(--bg2)",
        cursor: "pointer", transition: "background 0.1s",
        borderBottom: "0.5px solid var(--border)",
      }}>
      <Avatar photo={friend.photo} name={friend.name} size={44} online={friend.online} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 15, color: "var(--text)", letterSpacing: "-0.01em" }}>{friend.name}</div>
        <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 1 }}>
          {friend.online
            ? <span style={{ color: "var(--green)", fontWeight: 600 }}>Active now</span>
            : "@" + (friend.username || "…")
          }
        </div>
      </div>
      {friend.unread > 0 && (
        <div style={{ minWidth: 20, height: 20, background: "var(--accent)", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#fff", padding: "0 5px", flexShrink: 0 }}>
          {friend.unread > 9 ? "9+" : friend.unread}
        </div>
      )}
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" strokeWidth="2" strokeLinecap="round">
        <polyline points="9 18 15 12 9 6"/>
      </svg>
    </div>
  );
}

/* ── Skeleton loading row ────────────────────────────────── */
function SkeletonRow() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 13, padding: "12px 18px", borderBottom: "0.5px solid var(--border)" }}>
      <div style={{ width: 50, height: 50, borderRadius: "50%", background: "var(--bg3)", flexShrink: 0, animation: "shimmer 1.4s ease-in-out infinite" }} />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ height: 14, width: "45%", borderRadius: 6, background: "var(--bg3)", animation: "shimmer 1.4s ease-in-out infinite" }} />
        <div style={{ height: 11, width: "70%", borderRadius: 6, background: "var(--bg3)", animation: "shimmer 1.4s ease-in-out 0.2s infinite" }} />
      </div>
    </div>
  );
}

/* ── Main Chat component ─────────────────────────────────── */
export default function Chat() {
  const nav  = useNavigate();
  const [user] = useAuthState(auth);

  // profileReady: true once we know masterUid AND myUsername — nothing renders until then
  const [profileReady,  setProfileReady]  = useState(false);
  const [isMaster,      setIsMaster]      = useState(false);
  const [masterUid,     setMasterUid]     = useState("__none__");

  const [chats,          setChats]         = useState([]);
  const [chatsLoaded,    setChatsLoaded]   = useState(false); // first snapshot received
  const [onlineMap,      setOnlineMap]     = useState({});
  const [usernameMap,    setUsernameMap]   = useState({});
  const [photoMap,       setPhotoMap]      = useState({});
  const [search,         setSearch]        = useState("");
  const [confirmDelete,  setConfirmDelete] = useState(null);
  const [refreshing,     setRefreshing]    = useState(false);
  const [pendingCount,   setPendingCount]  = useState(0);
  const listRef = useRef(null);
  const pullY   = useRef(null);

  // ── Step 1: resolve identity BEFORE showing any chat data ──
  // Uses module-level cache so second visit is instant
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    Promise.all([
      getMasterUid(),
      getDocs(query(collection(db, "users"), where("uid", "==", user.uid))),
    ]).then(([mUid, mySnap]) => {
      if (cancelled) return;
      const myUsername = mySnap.docs[0]?.data()?.username || "";
      setMasterUid(mUid);
      setIsMaster(myUsername === MASTER_USERNAME);
      setProfileReady(true);
    }).catch(() => {
      if (!cancelled) setProfileReady(true); // fail open — still show UI
    });

    return () => { cancelled = true; };
  }, [user]);

  // ── Step 2: subscribe to chats only after identity is known ──
  useEffect(() => {
    if (!user || !profileReady) return;
    return onSnapshot(
      query(collection(db, "chats"), where("participants", "array-contains", user.uid), orderBy("lastMessageAt", "desc")),
      snap => {
        setChats(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        setChatsLoaded(true);
      },
      () => setChatsLoaded(true) // on error still stop loading
    );
  }, [user, profileReady]);

  // ── Watch online status, usernames AND photos of partners ──
  useEffect(() => {
    if (!user || !chats.length) return;
    const otherIds = [...new Set(
      chats.map(c => c.participants?.find(p => p !== user.uid)).filter(Boolean)
    )];
    const unsubs = otherIds.map(uid =>
      onSnapshot(doc(db, "users", uid), snap => {
        const d = snap.data() || {};
        setOnlineMap(m  => ({ ...m,  [uid]: !!d.online }));
        setUsernameMap(m => ({ ...m, [uid]: d.username || "" }));
        setPhotoMap(m   => ({ ...m,  [uid]: d.photoURL  || "" }));
      })
    );
    return () => unsubs.forEach(u => u());
  }, [user, chats.length]); // eslint-disable-line

  // ── Pending friend request badge ──
  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, "friendRequests"), where("to", "==", user.uid), where("status", "==", "pending")),
      snap => setPendingCount(snap.size)
    );
  }, [user]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await new Promise(r => setTimeout(r, 900));
    setRefreshing(false);
  }, []);

  const handleTouchStart = e => { if (listRef.current?.scrollTop <= 0) pullY.current = e.touches[0].clientY; };
  const handleTouchEnd   = async e => {
    if (!pullY.current) return;
    const dy = e.changedTouches[0].clientY - pullY.current;
    pullY.current = null;
    if (dy > 70) await refresh();
  };

  const deleteChat = async id => {
    setConfirmDelete(null);
    try { await deleteDoc(doc(db, "chats", id)); toast.success("Deleted"); }
    catch { toast.error("Could not delete"); }
  };

  const sl = search.toLowerCase();

  // Filter — masterUid is "__none__" until loaded, so no accidental match
  const visibleChats = chats.filter(c => {
    if (!isMaster && c.participants?.includes(masterUid)) return false;
    if (!sl) return true;
    if (c.isGroup) return (c.groupName || "").toLowerCase().includes(sl);
    const oid = c.participants?.find(p => p !== user?.uid);
    return (c.names?.[oid] || "").toLowerCase().includes(sl);
  });

  const friendBars = visibleChats.map(c => {
    if (c.isGroup) {
      return {
        uid:      c.id,
        chatId:   c.id,
        name:     c.groupName || "Group",
        photo:    c.groupPhoto || "",
        isGroup:  true,
        username: "",
        online:   false,
        unread:   Math.max(0, c.unreadCounts?.[user?.uid] || 0),
        lastMessage: c.lastMessage,
        lastMessageAt: c.lastMessageAt,
      };
    }
    const oid = c.participants?.find(p => p !== user?.uid);
    return {
      uid:      oid,
      chatId:   c.id,
      name:     c.names?.[oid]   || "User",
      photo:    photoMap[oid] || c.photos?.[oid]  || "",
      username: usernameMap[oid] || "",
      online:   onlineMap[oid]   || false,
      unread:   Math.max(0, c.unreadCounts?.[user?.uid] || 0),
    };
  }).filter(f => f.uid);

  const friendStrip = !search ? friendBars : [];

  // Show skeleton until both identity AND first chat snapshot are ready
  const loading = !profileReady || !chatsLoaded;

  return (
    <div style={{ height: "100%", background: "var(--bg)", display: "flex", flexDirection: "column" }}>
      <style>{`
        @keyframes shimmer {
          0%   { opacity: 1; }
          50%  { opacity: 0.4; }
          100% { opacity: 1; }
        }
      `}</style>

      {/* ── Header ── */}
      <div style={{ padding: "calc(env(safe-area-inset-top, 44px) + 6px) 18px 10px", display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--bg2)", flexShrink: 0, borderBottom: "0.5px solid var(--border)" }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: "-0.8px", color: "var(--text)" }}>Messages</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button onClick={() => nav("/create-group")} title="New Group"
            style={{ background: "var(--bg3)", border: "none", color: "var(--text2)", width: 38, height: 38, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
              <circle cx="9" cy="7" r="4"/>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
            </svg>
          </button>
          <button onClick={() => nav("/friends")} title="Find Friends"
            style={{ position: "relative", background: "var(--accent)", border: "none", color: "#fff", width: 38, height: 38, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", boxShadow: "0 2px 10px rgba(184,92,56,0.35)" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
              <circle cx="9" cy="7" r="4"/>
              <line x1="19" y1="8" x2="19" y2="14"/>
              <line x1="22" y1="11" x2="16" y2="11"/>
            </svg>
            {pendingCount > 0 && (
              <div style={{ position: "absolute", top: -3, right: -3, minWidth: 17, height: 17, background: "#EF4444", borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 800, color: "#fff", padding: "0 4px", border: "2px solid var(--bg2)" }}>
                {pendingCount > 9 ? "9+" : pendingCount}
              </div>
            )}
          </button>
          <button onClick={() => nav("/settings")}
            style={{ background: "var(--bg3)", border: "none", color: "var(--text2)", width: 38, height: 38, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </button>
        </div>
      </div>

      {/* ── Search bar ── */}
      <div style={{ padding: "10px 16px 8px", background: "var(--bg2)", flexShrink: 0 }}>
        <div style={{ position: "relative" }}>
          <svg style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input
            placeholder="Search conversations…"
            value={search} onChange={e => setSearch(e.target.value)}
            style={{ paddingLeft: 34, paddingTop: 10, paddingBottom: 10, paddingRight: 14, borderRadius: 12, fontSize: 14, background: "var(--bg3)", border: "none" }}
          />
        </div>
      </div>

      {/* ── Loading skeleton — shown until profile+chats both ready ── */}
      {loading && (
        <div style={{ flex: 1, overflowY: "hidden" }}>
          {[1,2,3].map(i => <SkeletonRow key={i} />)}
        </div>
      )}

      {/* ── Content — only renders once identity is confirmed ── */}
      {!loading && (
        <>
          {/* Horizontal avatar strip */}
          {friendStrip.length > 0 && (
            <div style={{ background: "var(--bg2)", paddingBottom: 14, flexShrink: 0, borderBottom: "0.5px solid var(--border)" }}>
              <p style={{ padding: "10px 18px 8px", fontSize: 11, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Friends</p>
              <div style={{ display: "flex", overflowX: "auto", padding: "0 12px", gap: 6, scrollbarWidth: "none" }}>
                {friendStrip.map(f => (
                  <div key={f.uid}
                    onClick={() => nav(`/chat/${f.chatId}`)}
                    onPointerDown={e => e.currentTarget.style.opacity = "0.7"}
                    onPointerUp={e   => e.currentTarget.style.opacity = "1"}
                    onPointerLeave={e => e.currentTarget.style.opacity = "1"}
                    style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, flexShrink: 0, width: 66, cursor: "pointer", padding: "4px", borderRadius: 12, transition: "opacity 0.1s" }}>
                    <div style={{ position: "relative" }}>
                      <div style={{
                        width: 52, height: 52, borderRadius: "50%", overflow: "hidden",
                        background: "linear-gradient(135deg,#C4714A,#8B3A1C)",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 19, fontWeight: 700, color: "#fff",
                        outline: f.unread > 0 ? "2.5px solid var(--accent)" : "2px solid transparent",
                        outlineOffset: 2,
                      }}>
                        {f.photo
                          ? <img src={f.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
                          : f.name?.[0]?.toUpperCase()
                        }
                      </div>
                      {f.online && (
                        <div style={{ position: "absolute", bottom: 2, right: 2, width: 11, height: 11, borderRadius: "50%", background: "var(--green)", border: "2px solid var(--bg2)" }}/>
                      )}
                      {f.unread > 0 && (
                        <div style={{ position: "absolute", top: -1, right: -1, minWidth: 16, height: 16, background: "var(--accent)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 800, color: "#fff", padding: "0 3px", border: "1.5px solid var(--bg2)" }}>
                          {f.unread > 9 ? "9+" : f.unread}
                        </div>
                      )}
                    </div>
                    <span style={{ fontSize: 11, color: "var(--text2)", textAlign: "center", maxWidth: 58, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>
                      {f.name?.split(" ")[0]}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Friend name bars */}
          {friendBars.length > 0 && !search && (
            <div style={{ flexShrink: 0, borderBottom: "3px solid var(--bg3)" }}>
              <p style={{ padding: "12px 18px 8px", fontSize: 11, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Conversations</p>
              {friendBars.map(f => (
                <FriendBar key={f.uid} friend={f} onClick={() => nav(`/chat/${f.chatId}`)} />
              ))}
            </div>
          )}

          {/* Scrollable area */}
          <div ref={listRef} style={{ flex: 1, overflowY: "auto", background: "var(--bg)" }}
            onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>

            {refreshing && (
              <div className="pull-anim" style={{ display: "flex", justifyContent: "center", padding: "14px 0" }}>
                <div className="spinner" />
              </div>
            )}

            {/* Search results */}
            {search && visibleChats.map(chat => (
              <ChatRow key={chat.id} chat={chat} user={user}
                onOpen={id => nav(`/chat/${id}`)}
                onDelete={id => setConfirmDelete(id)} />
            ))}

            {/* Empty state */}
            {visibleChats.length === 0 && !search && !refreshing && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", padding: "60px 40px", color: "var(--text3)" }}>
                <div style={{ width: 72, height: 72, borderRadius: "50%", background: "var(--bg3)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 20 }}>
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                  </svg>
                </div>
                <p style={{ fontSize: 16, fontWeight: 700, color: "var(--text2)", marginBottom: 8 }}>No messages yet</p>
                <p style={{ fontSize: 13, textAlign: "center", lineHeight: 1.7, marginBottom: 20 }}>
                  Tap the <strong style={{ color: "var(--accent)" }}>person+ button</strong> above to find and add friends.
                  Once they accept, their name appears here.
                </p>
                <button onClick={() => nav("/friends")}
                  style={{ padding: "11px 24px", background: "var(--accent)", border: "none", borderRadius: 22, color: "#fff", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit", boxShadow: "0 2px 12px rgba(184,92,56,0.3)" }}>
                  Find Friends
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Delete confirm sheet ── */}
      {confirmDelete && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 500, display: "flex", alignItems: "flex-end" }}
          onClick={() => setConfirmDelete(null)}>
          <div onClick={e => e.stopPropagation()} className="sheet-anim"
            style={{ width: "100%", maxWidth: 480, margin: "0 auto", background: "var(--bg2)", borderRadius: "22px 22px 0 0", padding: "18px 20px 40px" }}>
            <div style={{ width: 36, height: 4, background: "var(--border2)", borderRadius: 2, margin: "0 auto 18px" }} />
            <p style={{ fontSize: 17, fontWeight: 700, color: "var(--text)", marginBottom: 6, textAlign: "center" }}>Delete conversation?</p>
            <p style={{ fontSize: 13, color: "var(--text3)", textAlign: "center", marginBottom: 22 }}>Removes this chat for you only.</p>
            <button onClick={() => deleteChat(confirmDelete)}
              style={{ width: "100%", padding: 14, background: "var(--danger)", border: "none", borderRadius: 14, color: "#fff", fontWeight: 700, fontSize: 15, cursor: "pointer", fontFamily: "inherit", marginBottom: 10 }}>
              Delete
            </button>
            <button onClick={() => setConfirmDelete(null)}
              style={{ width: "100%", padding: 14, background: "transparent", border: "1.5px solid var(--border2)", borderRadius: 14, color: "var(--text2)", fontWeight: 600, fontSize: 15, cursor: "pointer", fontFamily: "inherit" }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}