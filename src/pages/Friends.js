import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { collection, query, where, getDocs, getDoc, doc, setDoc, serverTimestamp, onSnapshot, updateDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

export default function Friends() {
  const nav = useNavigate();
  const [user] = useAuthState(auth);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [incomingRequests, setIncomingRequests] = useState([]);
  // { [targetUid]: "pending" | "accepted" | "declined" | null }
  const [requestStatuses, setRequestStatuses] = useState({});

  /* incoming requests listener */
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "friendRequests"), where("to", "==", user.uid), where("status", "==", "pending"));
    return onSnapshot(q, snap =>
      setIncomingRequests(
        snap.docs.map(d => ({ id: d.id, ...d.data() }))
          .filter(r => r.fromUsername !== "veil_app" && r.fromName !== "veil_app")
      )
    );
  }, [user]);

  /* check request status for each result uid */
  const checkStatuses = useCallback(async (uids) => {
    if (!user || !uids.length) return;
    const updates = {};
    await Promise.all(uids.map(async (uid) => {
      const reqId = [user.uid, uid].sort().join("_req_");
      const snap = await getDoc(doc(db, "friendRequests", reqId));
      updates[uid] = snap.exists() ? snap.data().status : null;
    }));
    setRequestStatuses(prev => ({ ...prev, ...updates }));
  }, [user]);

  /* search */
  useEffect(() => {
    if (!search.trim() || !user) { setResults([]); setRequestStatuses({}); return; }
    const s = search.trim().toLowerCase();
    const timer = setTimeout(async () => {
      setLoading(true);
      // Search by username prefix and displayNameLower prefix
      // Fall back gracefully if indexes aren't built yet
      const safeGet = (q) => getDocs(q).catch(() => ({ docs: [] }));
      const [snap, nameSnap] = await Promise.all([
        safeGet(query(collection(db, "users"), where("username", ">=", s), where("username", "<=", s + "\uf8ff"))),
        safeGet(query(collection(db, "users"), where("displayNameLower", ">=", s), where("displayNameLower", "<=", s + "\uf8ff"))),
      ]);
      const map = new Map();
      [...snap.docs, ...nameSnap.docs].forEach(d => {
        const data = d.data();
        if (data.uid === user.uid || data.username === "veil_app" || data.banned) return;
        map.set(d.id, { id: d.id, ...data });
      });
      const list = Array.from(map.values()).slice(0, 15);
      setResults(list);
      setLoading(false);
      checkStatuses(list.map(u => u.uid));
    }, 300);
    return () => clearTimeout(timer);
  }, [search, user, checkStatuses]);

  /* send request */
  const sendFriendRequest = async (target) => {
    if (!user) return;
    if (target.username === "veil_app") { toast.error("You cannot add this account"); return; }
    const status = requestStatuses[target.uid];
    if (status === "pending")  { toast("Request already sent — waiting for response"); return; }
    if (status === "accepted") { toast("You're already connected!"); return; }
    // null or "declined" → send
    const reqId = [user.uid, target.uid].sort().join("_req_");
    try {
      await setDoc(doc(db, "friendRequests", reqId), {
        from: user.uid, to: target.uid,
        fromName: user.displayName || "Someone",
        fromPhoto: user.photoURL || "",
        fromUsername: user.displayName || "",
        status: "pending",
        createdAt: serverTimestamp(),
      });
      setRequestStatuses(prev => ({ ...prev, [target.uid]: "pending" }));
      toast.success(`Request sent to ${target.displayName}!`);
    } catch { toast.error("Failed — check Firestore rules"); }
  };

  /* accept */
  const acceptRequest = async (req) => {
    const chatId = [user.uid, req.from].sort().join("_");
    try {
      const snap = await getDocs(query(collection(db, "users"), where("uid", "==", req.from)));
      const other = snap.docs[0]?.data() || {};
      await setDoc(doc(db, "chats", chatId), {
        participants: [user.uid, req.from],
        names: { [user.uid]: user.displayName || "Me", [req.from]: other.displayName || req.fromName || "User" },
        photos: { [user.uid]: user.photoURL || "", [req.from]: other.photoURL || req.fromPhoto || "" },
        lastMessage: "", lastMessageAt: serverTimestamp(),
        unreadCounts: { [user.uid]: 0, [req.from]: 0 },
      }, { merge: true });
      await updateDoc(doc(db, "friendRequests", req.id), { status: "accepted" });
      toast.success(`You're now connected with ${req.fromName}!`);
    } catch { toast.error("Failed"); }
  };

  /* decline */
  const declineRequest = async (req) => {
    await updateDoc(doc(db, "friendRequests", req.id), { status: "declined" });
    toast("Request declined");
  };

  /* button appearance by status */
  function btnConfig(uid) {
    const s = requestStatuses[uid];
    if (s === "accepted") return { label: "Friends ✓", bg: "rgba(0,210,120,0.12)", border: "#00d478", color: "#00d478", disabled: true };
    if (s === "pending")  return { label: "Sent ✓",    bg: "rgba(80,140,255,0.12)", border: "#508cff", color: "#508cff", disabled: true };
    return                       { label: "+ Add",      bg: "var(--accent)",         border: "transparent", color: "#fff",    disabled: false };
  }

  return (
    <div style={{ height: "100dvh", background: "var(--bg)", display: "flex", flexDirection: "column" }}>

      {/* Header */}
      <div style={{ padding: "52px 16px 14px", display: "flex", alignItems: "center", gap: 12, background: "var(--bg2)", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
        <button onClick={() => nav(-1)} style={{ background: "none", border: "none", color: "var(--text)", cursor: "pointer", fontSize: 22, padding: "4px 8px", fontWeight: 700 }}>←</button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: "var(--text)" }}>Find People</div>
          <div style={{ fontSize: 11, color: "var(--text3)", marginTop: 1 }}>Search by name or username</div>
        </div>
      </div>

      {/* Search */}
      <div style={{ padding: "12px 16px", background: "var(--bg2)", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
        <div style={{ position: "relative" }}>
          <svg style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "var(--text3)", pointerEvents: "none" }} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)}
            style={{ paddingLeft: 40, borderRadius: 24, width: "100%", boxSizing: "border-box" }} autoFocus />
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "0 16px" }}>

        {/* Incoming */}
        {incomingRequests.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <p style={{ fontSize: 11, fontWeight: 800, color: "var(--accent)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10 }}>
              Requests · {incomingRequests.length}
            </p>
            {incomingRequests.map(req => (
              <div key={req.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: "0.5px solid var(--border)" }}>
                <div style={{ width: 48, height: 48, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#6B2D0A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                  {req.fromPhoto ? <img src={req.fromPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : req.fromName?.[0]?.toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "var(--text)" }}>{req.fromName}</div>
                  <div style={{ fontSize: 11, color: "var(--text3)" }}>wants to connect</div>
                </div>
                <button onClick={() => acceptRequest(req)} style={{ padding: "7px 14px", borderRadius: 20, background: "var(--accent)", border: "none", color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: 12, fontFamily: "inherit", flexShrink: 0 }}>Accept</button>
                <button onClick={() => declineRequest(req)} style={{ padding: "7px 12px", borderRadius: 20, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text3)", fontWeight: 700, cursor: "pointer", fontSize: 12, fontFamily: "inherit", flexShrink: 0 }}>✕</button>
              </div>
            ))}
          </div>
        )}

        {/* States */}
        {loading && (
          <div style={{ display: "flex", justifyContent: "center", marginTop: 40 }}>
            <div className="spinner" style={{ width: 24, height: 24, borderWidth: 2 }} />
          </div>
        )}
        {!loading && search.trim() && results.length === 0 && (
          <p style={{ color: "var(--text3)", textAlign: "center", marginTop: 40, fontSize: 14 }}>No users found for "{search}"</p>
        )}
        {!search.trim() && incomingRequests.length === 0 && (
          <div style={{ textAlign: "center", marginTop: 60, color: "var(--text3)" }}>
            <div style={{ fontSize: 40, marginBottom: 10, opacity: 0.4 }}>🔍</div>
            <p style={{ fontSize: 14, margin: 0 }}>Search for people to add</p>
          </div>
        )}

        {/* Results */}
        {results.map(u => {
          const btn = btnConfig(u.uid);
          return (
            <div key={u.uid} style={{ display: "flex", alignItems: "center", gap: 13, padding: "13px 0", borderBottom: "0.5px solid var(--border)" }}>
              <div style={{ width: 50, height: 50, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#6B2D0A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                {u.photoURL ? <img src={u.photoURL} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : u.displayName?.[0]?.toUpperCase()}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15, color: "var(--text)" }}>{u.displayName}</div>
                <div style={{ color: "var(--text3)", fontSize: 12 }}>@{u.username}</div>
                {u.bio && <div style={{ color: "var(--text3)", fontSize: 11, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.bio}</div>}
              </div>
              <button
                onClick={() => !btn.disabled && sendFriendRequest(u)}
                disabled={btn.disabled}
                style={{ padding: "8px 15px", borderRadius: 20, fontWeight: 700, fontSize: 12, fontFamily: "inherit", flexShrink: 0, transition: "all 0.15s", background: btn.bg, border: `1px solid ${btn.border}`, color: btn.color, cursor: btn.disabled ? "default" : "pointer", boxShadow: !btn.disabled ? "0 2px 8px rgba(184,92,56,0.35)" : "none" }}>
                {btn.label}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}