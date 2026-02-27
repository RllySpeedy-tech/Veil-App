// src/pages/FloatingCallRoom.js
// Premium call UI — clean iconic SVGs matching the bottom-nav aesthetic.
import React, { useEffect, useState, useRef, useCallback } from "react";
import {
  doc, getDoc, addDoc, updateDoc, setDoc, onSnapshot,
  collection, serverTimestamp,
} from "firebase/firestore";
import { auth, db } from "../firebase";

const ICE = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

// ─────────────────────────────────────────────────────
// Ringback tone  (400 Hz + 450 Hz dual-tone)
// ─────────────────────────────────────────────────────
function useRingback() {
  const ctxRef = useRef(null);
  const tmrRef = useRef(null);
  const start = () => {
    if (ctxRef.current) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      ctxRef.current = ctx;
      const ring = () => {
        if (!ctxRef.current) return;
        const now = ctx.currentTime;
        [0, 0.65].forEach(off =>
          [400, 450].forEach(hz => {
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.connect(g); g.connect(ctx.destination);
            o.type = "sine"; o.frequency.value = hz;
            g.gain.setValueAtTime(0, now + off);
            g.gain.linearRampToValueAtTime(0.1, now + off + 0.02);
            g.gain.setValueAtTime(0.1, now + off + 0.36);
            g.gain.linearRampToValueAtTime(0, now + off + 0.4);
            o.start(now + off); o.stop(now + off + 0.42);
          })
        );
      };
      ring();
      tmrRef.current = setInterval(ring, 3600);
    } catch {}
  };
  const stop = () => {
    clearInterval(tmrRef.current); tmrRef.current = null;
    try { ctxRef.current?.close(); } catch {}
    ctxRef.current = null;
  };
  return { start, stop };
}

// ─────────────────────────────────────────────────────
// Time formatter
// ─────────────────────────────────────────────────────
const fmt = s => `${String(Math.floor(s / 60)).padStart(2,"0")}:${String(s % 60).padStart(2,"0")}`;

// ─────────────────────────────────────────────────────
// CSS injected once
// ─────────────────────────────────────────────────────
const ANIM = `
  @keyframes fcr-ring  { 0%{opacity:.55;transform:scale(1)} 65%{opacity:0;transform:scale(1.55)} 100%{opacity:0;transform:scale(1.55)} }
  @keyframes fcr-up    { from{opacity:0;transform:translateY(32px)} to{opacity:1;transform:translateY(0)} }
  @keyframes fcr-fade  { from{opacity:0} to{opacity:1} }
  @keyframes fcr-dot   { 0%,100%{opacity:.3;transform:scale(.8)} 50%{opacity:1;transform:scale(1)} }
  @keyframes fcr-glow  { 0%,100%{opacity:.6} 50%{opacity:1} }
`;

// ─────────────────────────────────────────────────────
// Simple iconic SVG icons  (same stroke style as bottom-nav)
// ─────────────────────────────────────────────────────
const Mic = ({ off }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {off ? (
      <>
        <line x1="2" y1="2" x2="22" y2="22" />
        <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
        <path d="M15 9.34V4a3 3 0 0 0-5.94-.6" />
        <path d="M17 16.95A7 7 0 0 1 5 12v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    ) : (
      <>
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    )}
  </svg>
);

const Speaker = ({ off }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    {off ? (
      <><line x1="23" y1="9" x2="17" y2="15" /><line x1="17" y1="9" x2="23" y2="15" /></>
    ) : (
      <><path d="M19.07 4.93a10 10 0 0 1 0 14.14" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /></>
    )}
  </svg>
);

const Cam = ({ off }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {off ? (
      <>
        <path d="M23 7l-7 5 7 5V7z" />
        <rect x="1" y="5" width="15" height="14" rx="2" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </>
    ) : (
      <>
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" />
      </>
    )}
  </svg>
);

const Flip = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 4v6h6" />
    <path d="M3.51 15a9 9 0 1 0 .49-3.51" />
  </svg>
);

// Filled phone — for hang-up / answer
const PhoneFill = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
    <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36
      1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1
      1C10.61 21 3 13.39 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57
      3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
  </svg>
);

const VideoFill = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
    <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1
      1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z" />
  </svg>
);

// Rotated phone for decline
const PhoneSlash = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1
      2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18
      2A19.79 19.79 0 0 1 11.61 19 19.42 19.42 0 0 1 4 11.55 19.79 19.79 0 0 1
      2.08 3 2 2 0 0 1 4.07 1h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2
      0 0 1-.45 2.11L8.09 8.91" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
);

// ─────────────────────────────────────────────────────
// Control button — circular glass pill
// ─────────────────────────────────────────────────────
function Ctrl({ icon, label, onClick, danger = false, active = false, big = false }) {
  const size = big ? 68 : 58;
  return (
    <button onClick={onClick} style={{
      display: "flex", flexDirection: "column", alignItems: "center", gap: 7,
      background: "none", border: "none", cursor: "pointer", padding: 0,
    }}>
      <div style={{
        width: size, height: size, borderRadius: "50%",
        background: danger
          ? "rgba(239,68,68,0.2)"
          : active
            ? "rgba(255,255,255,0.26)"
            : "rgba(255,255,255,0.1)",
        border: danger
          ? "1.5px solid rgba(239,68,68,0.5)"
          : "1.5px solid rgba(255,255,255,0.16)",
        backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        color: danger ? "#EF4444" : "#fff",
        boxShadow: danger ? "0 0 24px rgba(239,68,68,0.25)" : "none",
        transition: "background .18s, transform .1s",
      }}
        onPointerDown={e => { e.currentTarget.style.transform = "scale(0.9)"; }}
        onPointerUp={e => { e.currentTarget.style.transform = "scale(1)"; }}
        onPointerLeave={e => { e.currentTarget.style.transform = "scale(1)"; }}
      >
        {icon}
      </div>
      {label && (
        <span style={{
          fontSize: 11, color: "rgba(255,255,255,0.45)",
          fontWeight: 500, letterSpacing: "0.01em",
        }}>{label}</span>
      )}
    </button>
  );
}

// ─────────────────────────────────────────────────────
// Avatar  (photo or initial, with optional pulse rings)
// ─────────────────────────────────────────────────────
function CallAvatar({ photo, name, size = 108, pulse = false }) {
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      {pulse && [1, 2, 3].map(i => (
        <div key={i} style={{
          position: "absolute",
          inset: -(i * 22),
          borderRadius: "50%",
          border: "1.5px solid rgba(255,255,255,0.12)",
          animation: `fcr-ring ${1.9 + i * 0.28}s ease-out ${i * 0.28}s infinite`,
          pointerEvents: "none",
        }} />
      ))}
      <div style={{
        width: size, height: size, borderRadius: "50%",
        overflow: "hidden",
        background: "linear-gradient(135deg,#B85C38 0%,#7a2e1a 100%)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: size * 0.38, fontWeight: 800, color: "#fff",
        border: "3px solid rgba(255,255,255,0.18)",
        boxShadow: "0 10px 40px rgba(0,0,0,0.55)",
        position: "relative", zIndex: 1,
      }}>
        {photo
          ? <img src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          : name?.[0]?.toUpperCase()
        }
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────
export default function FloatingCallRoom({
  callId, isVideo, isCaller, otherName, otherPhoto, chatId, onClose,
}) {
  const user  = auth.currentUser;
  const myUid = user?.uid;

  const [status,    setStatus]    = useState(isCaller ? "calling" : "incoming");
  const [muted,     setMuted]     = useState(false);
  const [camOff,    setCamOff]    = useState(false);
  const [speaker,   setSpeaker]   = useState(true);
  const [elapsed,   setElapsed]   = useState(0);
  const [hasRemote, setHasRemote] = useState(false);

  const pcRef       = useRef(null);
  const localStream = useRef(null);
  const timerRef    = useRef(null);
  const localVid    = useRef(null);
  const remoteVid   = useRef(null);
  const remoteAud   = useRef(null);
  const unsubCall   = useRef(null);
  const unsubIce    = useRef(null);
  const elapsedRef  = useRef(0);
  const endedRef    = useRef(false);

  const callDoc  = doc(db, "calls", callId);
  const offerCol = collection(db, "calls", callId, "offerCandidates");
  const ansCol   = collection(db, "calls", callId, "answerCandidates");
  const ring     = useRingback();

  const startTimer = () => {
    elapsedRef.current = 0;
    timerRef.current = setInterval(() => {
      elapsedRef.current++;
      setElapsed(e => e + 1);
    }, 1000);
  };

  const getMedia = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: isVideo });
      localStream.current = s;
      if (localVid.current) localVid.current.srcObject = s;
      return s;
    } catch { onClose(); return null; }
  };

  const makePC = stream => {
    const pc = new RTCPeerConnection(ICE);
    pcRef.current = pc;
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.ontrack = e => {
      if (isVideo && remoteVid.current) {
        remoteVid.current.srcObject = e.streams[0];
        setHasRemote(true);
      } else if (!isVideo && remoteAud.current) {
        remoteAud.current.srcObject = e.streams[0];
      }
    };
    pc.oniceconnectionstatechange = () => {
      if (["disconnected", "failed", "closed"].includes(pc.iceConnectionState)) doHangUp();
    };
    return pc;
  };

  // ── Outgoing call ──
  const startCall = async () => {
    ring.start();
    const stream = await getMedia(); if (!stream) return;
    const pc = makePC(stream);
    pc.onicecandidate = e => { if (e.candidate) addDoc(offerCol, e.candidate.toJSON()); };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await setDoc(callDoc, {
      offer: { type: offer.type, sdp: offer.sdp },
      callType: isVideo ? "video" : "audio",
      status: "ringing", caller: myUid,
      callerName: user?.displayName || "User",
      callerPhoto: user?.photoURL || "",
      chatId, createdAt: serverTimestamp(),
    });
    unsubCall.current = onSnapshot(callDoc, snap => {
      const d = snap.data();
      if (d?.status === "ringing" && d?.caller === myUid) setStatus("ringing");
      if (d?.answer && !pc.currentRemoteDescription) {
        ring.stop();
        pc.setRemoteDescription(new RTCSessionDescription(d.answer));
        setStatus("connected"); startTimer();
      }
      if (d?.status === "ended") doHangUp();
    });
    unsubIce.current = onSnapshot(ansCol, s =>
      s.docChanges().forEach(c => {
        if (c.type === "added") pc.addIceCandidate(new RTCIceCandidate(c.doc.data())).catch(() => {});
      })
    );
  };

  // ── Answer incoming ──
  const answerCall = async () => {
    ring.stop(); setStatus("connected"); startTimer();
    try { await updateDoc(callDoc, { wasAnswered: true }); } catch {}
    const stream = await getMedia(); if (!stream) return;
    const pc = makePC(stream);
    pc.onicecandidate = e => { if (e.candidate) addDoc(ansCol, e.candidate.toJSON()); };
    const snap = await getDoc(callDoc);
    await pc.setRemoteDescription(new RTCSessionDescription(snap.data()?.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateDoc(callDoc, { answer: { type: answer.type, sdp: answer.sdp }, status: "answered" });
    unsubIce.current = onSnapshot(offerCol, s =>
      s.docChanges().forEach(c => {
        if (c.type === "added") pc.addIceCandidate(new RTCIceCandidate(c.doc.data())).catch(() => {});
      })
    );
    unsubCall.current = onSnapshot(callDoc, s => { if (s.data()?.status === "ended") doHangUp(); });
  };

  // ── Hang up ──
  const doHangUp = useCallback(async () => {
    if (endedRef.current) return;
    endedRef.current = true;
    ring.stop(); setStatus("ended");
    clearInterval(timerRef.current);
    unsubCall.current?.(); unsubIce.current?.();
    pcRef.current?.close();
    localStream.current?.getTracks().forEach(t => t.stop());
    const answered = elapsedRef.current > 0;
    try { await updateDoc(callDoc, { status: "ended", duration: elapsedRef.current, wasAnswered: answered }); } catch {}
    if (chatId) {
      addDoc(collection(db, "chats", chatId, "messages"), {
        type: "call_log", callType: isVideo ? "video" : "audio",
        callId, callStatus: answered ? "answered" : isCaller ? "missed_out" : "missed",
        duration: elapsedRef.current, uid: myUid,
        senderName: user?.displayName || "User",
        createdAt: serverTimestamp(), savedByUsers: [], readBy: [myUid],
      }).catch(() => {});
    }
    setTimeout(onClose, 650);
  }, []); // eslint-disable-line

  const rejectCall = async () => {
    ring.stop();
    try { await updateDoc(callDoc, { status: "ended" }); } catch {}
    onClose();
  };

  useEffect(() => {
    if (isCaller) startCall();
    else unsubCall.current = onSnapshot(callDoc, s => { if (s.data()?.status === "ended") onClose(); });
    return () => {
      ring.stop(); clearInterval(timerRef.current);
      unsubCall.current?.(); unsubIce.current?.();
      pcRef.current?.close();
      localStream.current?.getTracks().forEach(t => t.stop());
    };
  }, []); // eslint-disable-line

  const toggleMute = () => {
    localStream.current?.getAudioTracks().forEach(t => { t.enabled = muted; });
    setMuted(m => !m);
  };
  const toggleCam = () => {
    localStream.current?.getVideoTracks().forEach(t => { t.enabled = camOff; });
    setCamOff(c => !c);
  };

  const statusTxt =
    status === "calling"   ? "Calling…"     :
    status === "ringing"   ? "Ringing…"     :
    status === "connected" ? fmt(elapsed)    : "Ended";

  const showBg = !isVideo || !hasRemote;

  // ─────────────────────────────────────────────────────
  // ── INCOMING SCREEN ───────────────────────────────────
  // ─────────────────────────────────────────────────────
  if (status === "incoming") return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9500,
      background: "linear-gradient(165deg,#0e0b1c 0%,#1a0f0c 50%,#0b0e1c 100%)",
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      fontFamily: "inherit",
    }}>
      <style>{ANIM}</style>

      {/* Soft radial glow */}
      <div style={{
        position: "absolute", width: 420, height: 420, borderRadius: "50%",
        background: "radial-gradient(circle, rgba(184,92,56,.13) 0%, transparent 68%)",
        top: "44%", left: "50%", transform: "translate(-50%,-55%)", pointerEvents: "none",
        animation: "fcr-glow 3s ease-in-out infinite",
      }} />

      {/* Avatar + name */}
      <div style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        gap: 24, marginBottom: 84,
        animation: "fcr-up 0.5s cubic-bezier(.34,1.56,.64,1)",
      }}>
        <CallAvatar photo={otherPhoto} name={otherName} size={112} pulse />

        <div style={{ textAlign: "center" }}>
          <div style={{
            fontSize: 30, fontWeight: 800, color: "#fff",
            letterSpacing: "-0.6px", marginBottom: 10,
          }}>{otherName}</div>

          {/* Animated "typing" dots + label */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
            {[0, 0.18, 0.36].map((d, i) => (
              <div key={i} style={{
                width: 6, height: 6, borderRadius: "50%",
                background: "rgba(255,255,255,.4)",
                animation: `fcr-dot 1.1s ${d}s ease-in-out infinite`,
              }} />
            ))}
            <span style={{
              fontSize: 14, color: "rgba(255,255,255,.5)",
              fontWeight: 500, marginLeft: 6,
            }}>
              {isVideo ? "Incoming video call" : "Incoming voice call"}
            </span>
          </div>
        </div>
      </div>

      {/* Decline / Answer */}
      <div style={{
        display: "flex", gap: 72, alignItems: "center",
        animation: "fcr-up 0.5s .12s cubic-bezier(.34,1.56,.64,1) both",
      }}>
        {/* Decline */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <button onClick={rejectCall} style={{
            width: 74, height: 74, borderRadius: "50%",
            background: "rgba(239,68,68,.18)",
            border: "1.5px solid rgba(239,68,68,.45)",
            cursor: "pointer", color: "#EF4444",
            display: "flex", alignItems: "center", justifyContent: "center",
            boxShadow: "0 0 36px rgba(239,68,68,.22)",
            transition: "transform .1s",
          }}
            onPointerDown={e => e.currentTarget.style.transform = "scale(.91)"}
            onPointerUp={e => e.currentTarget.style.transform = "scale(1)"}
          ><PhoneSlash /></button>
          <span style={{ fontSize: 12, color: "rgba(255,255,255,.38)", fontWeight: 500 }}>Decline</span>
        </div>

        {/* Answer */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <button onClick={answerCall} style={{
            width: 74, height: 74, borderRadius: "50%",
            background: "linear-gradient(135deg,#22C55E,#15803d)",
            border: "none", cursor: "pointer", color: "#fff",
            display: "flex", alignItems: "center", justifyContent: "center",
            boxShadow: "0 6px 30px rgba(34,197,94,.5)",
            transition: "transform .1s",
          }}
            onPointerDown={e => e.currentTarget.style.transform = "scale(.91)"}
            onPointerUp={e => e.currentTarget.style.transform = "scale(1)"}
          >{isVideo ? <VideoFill /> : <PhoneFill />}</button>
          <span style={{ fontSize: 12, color: "rgba(255,255,255,.38)", fontWeight: 500 }}>Answer</span>
        </div>
      </div>
    </div>
  );

  // ─────────────────────────────────────────────────────
  // ── ACTIVE CALL SCREEN ────────────────────────────────
  // ─────────────────────────────────────────────────────
  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9500,
      background: "#0a0a0a",
      display: "flex", flexDirection: "column",
      fontFamily: "inherit",
    }}>
      <style>{ANIM}</style>

      {/* Remote video */}
      {isVideo && (
        <video ref={remoteVid} autoPlay playsInline style={{
          position: "absolute", inset: 0,
          width: "100%", height: "100%",
          objectFit: "cover", background: "#111",
          opacity: hasRemote ? 1 : 0,
          transition: "opacity .5s",
        }} />
      )}
      {!isVideo && <audio ref={remoteAud} autoPlay />}

      {/* Dark gradient bg (audio calls & waiting) */}
      {showBg && (
        <div style={{
          position: "absolute", inset: 0,
          background: "linear-gradient(165deg,#0f0c1a 0%,#1a0e0a 50%,#0a0d1a 100%)",
        }}>
          <div style={{
            position: "absolute", width: 340, height: 340, borderRadius: "50%",
            background: "radial-gradient(circle,rgba(184,92,56,.16) 0%,transparent 68%)",
            top: "40%", left: "50%", transform: "translate(-50%,-50%)",
            animation: "fcr-glow 3s ease-in-out infinite",
          }} />
        </div>
      )}

      {/* Top bar — name + status */}
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0, zIndex: 10,
        padding: "calc(env(safe-area-inset-top,44px) + 14px) 20px 18px",
        background: isVideo
          ? "linear-gradient(to bottom,rgba(0,0,0,.72),transparent)"
          : "transparent",
        display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
        animation: "fcr-fade .4s ease",
      }}>
        <div style={{
          fontSize: 20, fontWeight: 800, color: "#fff", letterSpacing: "-0.3px",
        }}>{otherName}</div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {status === "connected" && (
            <div style={{
              width: 7, height: 7, borderRadius: "50%", background: "#22C55E",
              boxShadow: "0 0 8px rgba(34,197,94,.9)",
            }} />
          )}
          {(status === "calling" || status === "ringing") && [0,.18,.36].map((d,i)=>(
            <div key={i} style={{
              width: 5, height: 5, borderRadius: "50%",
              background: "rgba(255,255,255,.4)",
              animation: `fcr-dot 1.1s ${d}s ease-in-out infinite`,
            }} />
          ))}
          <span style={{
            fontSize: 14, color: "rgba(255,255,255,.55)",
            fontWeight: 500, fontVariantNumeric: "tabular-nums",
          }}>{statusTxt}</span>
        </div>
      </div>

      {/* Centre avatar — audio or waiting for video */}
      {showBg && (
        <div style={{
          position: "absolute", top: "50%", left: "50%",
          transform: "translate(-50%,-60%)", zIndex: 5,
          animation: "fcr-up .5s cubic-bezier(.34,1.56,.64,1)",
        }}>
          <CallAvatar
            photo={otherPhoto} name={otherName} size={114}
            pulse={status === "calling" || status === "ringing"}
          />
        </div>
      )}

      {/* Local PiP */}
      {isVideo && (
        <div style={{
          position: "absolute",
          top: "calc(env(safe-area-inset-top,44px) + 80px)",
          right: 16,
          width: 98, height: 144,
          borderRadius: 20,
          overflow: "hidden",
          border: "2px solid rgba(255,255,255,.2)",
          zIndex: 10,
          background: "#222",
          boxShadow: "0 6px 22px rgba(0,0,0,.55)",
          animation: "fcr-fade .4s ease",
        }}>
          <video ref={localVid} autoPlay playsInline muted style={{
            width: "100%", height: "100%",
            objectFit: "cover", transform: "scaleX(-1)",
          }} />
        </div>
      )}

      {/* Controls */}
      <div style={{
        position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 10,
        padding: "26px 28px calc(env(safe-area-inset-bottom,24px) + 34px)",
        background: isVideo
          ? "linear-gradient(to top,rgba(0,0,0,.88),transparent)"
          : "transparent",
        animation: "fcr-up .48s .1s cubic-bezier(.34,1.56,.64,1) both",
      }}>
        {/* 5-slot row: Mute | Cam/spacer | HangUp | Speaker | Flip/spacer */}
        <div style={{
          display: "flex", justifyContent: "space-between",
          alignItems: "flex-end",
          maxWidth: 360, margin: "0 auto",
        }}>
          <Ctrl icon={<Mic off={muted} />}      label={muted ? "Unmute" : "Mute"}          onClick={toggleMute} active={muted} />
          {isVideo
            ? <Ctrl icon={<Cam off={camOff} />} label={camOff ? "Cam on" : "Cam off"}      onClick={toggleCam} active={camOff} />
            : <div style={{ width: 58 }} />
          }

          {/* Central hang-up — larger, vivid red */}
          <button onClick={doHangUp} style={{
            width: 70, height: 70, borderRadius: "50%",
            background: "linear-gradient(135deg,#EF4444,#b91c1c)",
            border: "none", cursor: "pointer", color: "#fff",
            display: "flex", alignItems: "center", justifyContent: "center",
            boxShadow: "0 8px 30px rgba(239,68,68,.55)",
            transition: "transform .1s", flexShrink: 0,
          }}
            onPointerDown={e => e.currentTarget.style.transform = "scale(.9)"}
            onPointerUp={e => e.currentTarget.style.transform = "scale(1)"}
          ><PhoneSlash /></button>

          <Ctrl icon={<Speaker off={!speaker} />} label={speaker ? "Speaker" : "Earpiece"} onClick={() => setSpeaker(s => !s)} active={speaker} />
          {isVideo
            ? <Ctrl icon={<Flip />} label="Flip" onClick={() => {}} />
            : <div style={{ width: 58 }} />
          }
        </div>
      </div>
    </div>
  );
}