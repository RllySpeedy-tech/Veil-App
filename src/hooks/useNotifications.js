// src/hooks/useNotifications.js
import { useEffect, useRef, useCallback } from "react";
import { doc, setDoc, collection, query, where, onSnapshot, updateDoc } from "firebase/firestore";
import { db, auth } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

const VAPID_KEY = process.env.REACT_APP_VAPID_KEY || "YOUR_VAPID_KEY_HERE";

function playNotifSound(type = "message") {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    if (type === "message") {
      [0, 0.15].forEach(offset => {
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination); osc.type = "sine";
        osc.frequency.setValueAtTime(880, now + offset);
        osc.frequency.exponentialRampToValueAtTime(660, now + offset + 0.12);
        gain.gain.setValueAtTime(0.18, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
        osc.start(now + offset); osc.stop(now + offset + 0.2);
      });
    } else if (type === "call") {
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination); osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.4);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.5);
      osc.start(now); osc.stop(now + 0.5);
    }
    setTimeout(() => { try { ctx.close(); } catch {} }, 1000);
  } catch {}
}

async function registerFCMToken(userId) {
  try {
    const { getMessaging, getToken } = await import("firebase/messaging");
    const messaging = getMessaging();
    const token = await getToken(messaging, { vapidKey: VAPID_KEY });
    if (token) await setDoc(doc(db, "users", userId), { fcmToken: token }, { merge: true });
    return token;
  } catch { return null; }
}

export function useNotifications({ onIncomingCall } = {}) {
  const [user] = useAuthState(auth);
  const seenMessages = useRef(new Set());
  const seenCalls    = useRef(new Set());
  const bootDone     = useRef(false);

  // FCM setup
  useEffect(() => {
    if (!user) return;
    const setup = async () => {
      if (!("Notification" in window)) return;
      let permission = Notification.permission;
      if (permission === "default") permission = await Notification.requestPermission();
      if (permission === "granted") await registerFCMToken(user.uid);
    };
    setup();
    setTimeout(() => { bootDone.current = true; }, 2000);
  }, [user]);

  // ── New message notifications ─────────────────────────────
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(
      query(collection(db, "chats"), where("participants", "array-contains", user.uid)),
      snap => {
        snap.docChanges().forEach(change => {
          if (!bootDone.current) return;
          if (change.type !== "modified" && change.type !== "added") return;
          const chatData = change.doc.data();
          const chatId   = change.doc.id;
          const unread   = chatData.unreadCounts?.[user.uid] || 0;
          if (unread === 0) return;
          // Don't notify if currently viewing this chat
          if (window.location.pathname === `/chat/${chatId}`) return;
          const ts = chatData.lastMessageAt?.seconds || Date.now();
          const msgId = `${chatId}:${ts}`;
          if (seenMessages.current.has(msgId)) return;
          seenMessages.current.add(msgId);

          const otherId    = chatData.participants?.find(p => p !== user.uid);
          const senderName = chatData.names?.[otherId] || "Someone";
          const senderPhoto = chatData.photos?.[otherId] || "";
          const preview    = chatData.lastMessage || "New message";

          playNotifSound("message");

          toast.custom(t => (
            <div onClick={() => {
              toast.dismiss(t.id);
              // Use React Router navigate if available
              const nav = window.__veilNav;
              if (nav) nav(`/chat/${chatId}`);
              else window.location.href = `/chat/${chatId}`;
            }} style={{
              display:"flex", alignItems:"center", gap:12,
              background:"var(--bg2,#1a2233)", border:"1px solid var(--border,rgba(255,255,255,.1))",
              borderRadius:16, padding:"12px 14px", cursor:"pointer",
              boxShadow:"0 8px 32px rgba(0,0,0,.4)", maxWidth:340, width:"100%",
            }}>
              <div style={{ width:42, height:42, borderRadius:"50%", overflow:"hidden", flexShrink:0, background:"linear-gradient(135deg,#B85C38,#A0402A)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:16, fontWeight:800, color:"#fff" }}>
                {senderPhoto ? <img src={senderPhoto} alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }}/> : senderName?.[0]?.toUpperCase()}
              </div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:13, fontWeight:800, color:"var(--text,#fff)", marginBottom:2 }}>{senderName}</div>
                <div style={{ fontSize:13, color:"var(--text2,rgba(255,255,255,.6))", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{preview}</div>
              </div>
              <button onClick={e => { e.stopPropagation(); toast.dismiss(t.id); }}
                style={{ background:"none", border:"none", color:"var(--text3,rgba(255,255,255,.4))", cursor:"pointer", fontSize:18, padding:"2px 4px" }}>×</button>
            </div>
          ), { duration:5000, position:"top-center" });

          if (document.hidden && Notification.permission === "granted") {
            const n = new Notification(senderName, {
              body: preview, icon: senderPhoto || "/logo192.png", tag: chatId,
            });
            n.onclick = () => {
              window.focus();
              const nav = window.__veilNav;
              if (nav) nav(`/chat/${chatId}`);
              else window.location.href = `/chat/${chatId}`;
              n.close();
            };
          }
        });
      }
    );
    return () => unsub();
  }, [user]);

  // ── Incoming call notifications ───────────────────────────
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(
      query(collection(db, "calls"), where("status", "==", "ringing")),
      snap => {
        snap.docChanges().forEach(change => {
          if (!bootDone.current) return;
          const d = change.doc.data();
          if (d.caller === user.uid) return;
          const callId = change.doc.id;

          if (change.type === "added") {
            if (seenCalls.current.has(callId)) return;
            seenCalls.current.add(callId);

            const callerName  = d.callerName  || "Someone";
            const callerPhoto = d.callerPhoto || "";
            const isVideo     = d.callType === "video";

            playNotifSound("call");

            // ── KEY FIX: Always show FloatingCallRoom, no navigation ──
            // Fire the callback that App.js listens to
            if (onIncomingCall) {
              onIncomingCall({ callId, isVideo, callerName, callerPhoto, chatId: d.chatId });
            } else {
              // Fallback: dispatch global event
              window.dispatchEvent(new CustomEvent("veil:show_call", {
                detail: { callId, isVideo, callerName, callerPhoto, chatId: d.chatId }
              }));
            }
          }

          if (change.type === "modified" && d.status !== "ringing") {
            // Call ended — dismiss any pending call toast
            window.dispatchEvent(new CustomEvent("veil:call_ended", { detail: { callId } }));
          }
        });
      }
    );
    return () => unsub();
  }, [user, onIncomingCall]);
}