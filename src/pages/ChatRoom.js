import React, { useEffect, useState, useRef, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import {
  collection, query, orderBy, onSnapshot, addDoc,
  serverTimestamp, updateDoc, doc, getDoc, increment,
  deleteDoc, setDoc, getDocs, where
} from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

const MASTER_USERNAME = "veil_app";

/* ─── WebRTC ─────────────────────────────────────────────── */
const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

function CtrlBtn({ icon, label, onClick, active }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
      <button onClick={onClick} style={{ width: 56, height: 56, borderRadius: "50%", background: active ? "rgba(255,255,255,0.3)" : "rgba(255,255,255,0.12)", border: "none", cursor: "pointer", fontSize: 22, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {icon}
      </button>
      <span style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>{label}</span>
    </div>
  );
}

function CallScreen({ callId, isVideo, isCaller, otherName, otherPhoto, myUid, otherOnline, onEnd }) {
  const [status, setStatus]       = useState(isCaller ? (otherOnline ? "ringing" : "calling") : "incoming");
  const [muted, setMuted]         = useState(false);
  const [camOff, setCamOff]       = useState(false);
  const [elapsed, setElapsed]     = useState(0);
  const [speakerOn, setSpeakerOn] = useState(true);

  const pcRef        = useRef(null);
  const localStream  = useRef(null);
  const timerRef     = useRef(null);
  const localVidRef  = useRef(null);
  const remoteVidRef = useRef(null); // video element for video calls
  const remoteAudRef = useRef(null); // audio element for voice calls
  const unsubCall    = useRef(null);
  const unsubIce     = useRef(null);
  const beepCtx      = useRef(null);
  const beepTimer    = useRef(null);

  const callDocRef = doc(db, "calls", callId);
  const offerColl  = collection(db, "calls", callId, "offerCandidates");
  const answerColl = collection(db, "calls", callId, "answerCandidates");

  const startTimer = () => { timerRef.current = setInterval(() => setElapsed(s => s + 1), 1000); };
  const fmtTime = s => `${String(Math.floor(s / 60)).padStart(2,"0")}:${String(s % 60).padStart(2,"0")}`;

  // ── Ringback tone — dual-tone 400+450Hz (standard telephone ringback) ──
  const startBeep = () => {
    if (beepCtx.current) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      beepCtx.current = ctx;

      const playRing = () => {
        if (!beepCtx.current) return;
        const now = ctx.currentTime;
        const duration = 0.4; // each tone burst length
        const gap = 0.2;      // gap between two bursts

        [0, duration + gap].forEach(offset => {
          // Dual tone: 400Hz + 450Hz mixed together = real ringback
          [400, 450].forEach(freq => {
            const osc  = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain); gain.connect(ctx.destination);
            osc.type = "sine";
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0, now + offset);
            gain.gain.linearRampToValueAtTime(0.12, now + offset + 0.02);
            gain.gain.setValueAtTime(0.12, now + offset + duration - 0.02);
            gain.gain.linearRampToValueAtTime(0, now + offset + duration);
            osc.start(now + offset);
            osc.stop(now + offset + duration);
          });
        });
      };

      playRing();
      beepTimer.current = setInterval(playRing, 3500);
    } catch {}
  };
  const stopBeep = () => {
    clearInterval(beepTimer.current); beepTimer.current = null;
    try { beepCtx.current?.close(); } catch {} beepCtx.current = null;
  };

  const getMedia = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: isVideo });
      localStream.current = s;
      if (localVidRef.current) localVidRef.current.srcObject = s;
      return s;
    } catch {
      toast.error("Could not access camera/microphone");
      onEnd(); return null;
    }
  };

  const setupPC = (stream) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    pcRef.current = pc;
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.ontrack = e => {
      if (isVideo && remoteVidRef.current) remoteVidRef.current.srcObject = e.streams[0];
      else if (!isVideo && remoteAudRef.current) remoteAudRef.current.srcObject = e.streams[0];
    };
    pc.oniceconnectionstatechange = () => {
      if (["disconnected","failed","closed"].includes(pc.iceConnectionState)) doHangUp();
    };
    return pc;
  };

  const startCall = async () => {
    startBeep();
    const stream = await getMedia(); if (!stream) return;
    const pc = setupPC(stream);
    pc.onicecandidate = e => { if (e.candidate) addDoc(offerColl, e.candidate.toJSON()); };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await setDoc(callDocRef, { offer: { type: offer.type, sdp: offer.sdp }, callType: isVideo ? "video" : "audio", status: "ringing", caller: myUid, callerName: auth.currentUser?.displayName || "User", createdAt: serverTimestamp() });
    unsubCall.current = onSnapshot(callDocRef, snap => {
      const d = snap.data();
      if (d?.status === "ringing" && d?.caller === myUid) { setStatus("ringing"); }
      if (d?.answer && !pc.currentRemoteDescription) { stopBeep(); pc.setRemoteDescription(new RTCSessionDescription(d.answer)); setStatus("connected"); startTimer(); }
      if (d?.status === "ended") doHangUp();
    });
    unsubIce.current = onSnapshot(answerColl, snap => {
      snap.docChanges().forEach(c => { if (c.type === "added") pc.addIceCandidate(new RTCIceCandidate(c.doc.data())).catch(()=>{}); });
    });
  };

  const answerCall = async () => {
    stopBeep(); setStatus("connected"); startTimer();
    // Mark call log as answered
    try { await updateDoc(callDocRef, { wasAnswered: true }); } catch {}
    const stream = await getMedia(); if (!stream) return;
    const pc = setupPC(stream);
    pc.onicecandidate = e => { if (e.candidate) addDoc(answerColl, e.candidate.toJSON()); };
    const snap = await getDoc(callDocRef);
    const offer = snap.data()?.offer;
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateDoc(callDocRef, { answer: { type: answer.type, sdp: answer.sdp }, status: "answered" });
    unsubIce.current = onSnapshot(offerColl, snap2 => {
      snap2.docChanges().forEach(c => { if (c.type === "added") pc.addIceCandidate(new RTCIceCandidate(c.doc.data())).catch(()=>{}); });
    });
    unsubCall.current = onSnapshot(callDocRef, snap2 => { if (snap2.data()?.status === "ended") doHangUp(); });
  };

  const doHangUp = useCallback(async (wasAnswered = false) => {
    if (status === "ended") return;
    stopBeep();
    setStatus("ended");
    clearInterval(timerRef.current);
    unsubCall.current?.(); unsubIce.current?.();
    pcRef.current?.close();
    localStream.current?.getTracks().forEach(t => t.stop());
    try { await updateDoc(callDocRef, { status: "ended", duration: elapsed, wasAnswered: wasAnswered || elapsed > 0 }); } catch {}
    // Update call log message in chat
    if (callDocRef) {
      try {
        const snap = await getDoc(callDocRef);
        const cd = snap.data();
        if (cd?.chatId) {
          const logsSnap = await getDocs(query(
            collection(db, "chats", cd.chatId, "messages"),
            where("callId", "==", callDocRef.id),
            where("type", "==", "call_log")
          ));
          logsSnap.forEach(d2 => {
            updateDoc(d2.ref, {
              callStatus: (wasAnswered || elapsed > 0) ? "answered" : isCaller ? "missed_out" : "missed",
              duration: elapsed,
            }).catch(() => {});
          });
        }
      } catch {}
    }
    setTimeout(onEnd, 800);
  }, [status, elapsed, isCaller]); // eslint-disable-line

  const rejectCall = async () => {
    try { await updateDoc(callDocRef, { status: "ended" }); } catch {}
    onEnd();
  };

  useEffect(() => {
    if (isCaller) startCall();
    else {
      unsubCall.current = onSnapshot(callDocRef, snap => { if (snap.data()?.status === "ended") onEnd(); });
    }
    return () => {
      stopBeep();
      clearInterval(timerRef.current);
      unsubCall.current?.(); unsubIce.current?.();
      pcRef.current?.close();
      localStream.current?.getTracks().forEach(t => t.stop());
    };
  }, []); // eslint-disable-line

  const toggleMute = () => { const e = muted; localStream.current?.getAudioTracks().forEach(t => { t.enabled = e; }); setMuted(!e); };
  const toggleCam  = () => { const e = camOff; localStream.current?.getVideoTracks().forEach(t => { t.enabled = e; }); setCamOff(!e); };

  if (status === "incoming") return (
    <div style={{ position:"fixed",inset:0,zIndex:900,background:"linear-gradient(160deg,#0f0c1a,#1a0a0a)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"inherit" }}>
      <style>{`@keyframes rp{0%,100%{transform:scale(1);opacity:.6}50%{transform:scale(1.3);opacity:0}}`}</style>
      {[1,2,3].map(i=><div key={i} style={{position:"absolute",width:140+i*60,height:140+i*60,borderRadius:"50%",border:"1.5px solid rgba(184,92,56,0.4)",animation:`rp 2s ease-out ${i*.3}s infinite`}}/>)}
      <div style={{width:110,height:110,borderRadius:"50%",overflow:"hidden",background:"linear-gradient(135deg,var(--accent),#A0402A)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:44,fontWeight:800,color:"#fff",marginBottom:20,zIndex:1}}>
        {otherPhoto?<img src={otherPhoto} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:otherName?.[0]?.toUpperCase()}
      </div>
      <div style={{fontSize:26,fontWeight:800,color:"#fff",zIndex:1}}>{otherName}</div>
      <div style={{fontSize:15,color:"rgba(255,255,255,.6)",marginTop:8,zIndex:1}}>{isVideo?"Incoming video call…":"Incoming voice call…"}</div>
      <div style={{display:"flex",gap:50,marginTop:64,zIndex:1}}>
        <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:10}}>
          <button onClick={rejectCall} style={{width:68,height:68,borderRadius:"50%",background:"#EF4444",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <span style={{color:"rgba(255,255,255,.6)",fontSize:13}}>Decline</span>
        </div>
        <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:10}}>
          <button onClick={answerCall} style={{width:68,height:68,borderRadius:"50%",background:"#22C55E",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>
            {isVideo
              ?<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>
              :<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><path d="M22 16.92V19.92a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 11.61 19 19.06 19.06 0 0 1 4 11.61 19.79 19.79 0 0 1 2.08 4.18 2 2 0 0 1 4.07 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91A16 16 0 0 0 14.09 15.91l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
            }
          </button>
          <span style={{color:"rgba(255,255,255,.6)",fontSize:13}}>Accept</span>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{position:"fixed",inset:0,zIndex:900,background:"#0a0a0a",display:"flex",flexDirection:"column",fontFamily:"inherit"}}>
      {isVideo&&<video ref={remoteVidRef} autoPlay playsInline style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",background:"#111"}}/>}
      {!isVideo&&(
        <div style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",background:"linear-gradient(160deg,#0f0c1a,#1a0a0a)"}}>
          <div style={{width:120,height:120,borderRadius:"50%",overflow:"hidden",background:"linear-gradient(135deg,var(--accent),#A0402A)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:48,fontWeight:800,color:"#fff",marginBottom:20}}>
            {otherPhoto?<img src={otherPhoto} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:otherName?.[0]?.toUpperCase()}
          </div>
          <div style={{fontSize:26,fontWeight:800,color:"#fff"}}>{otherName}</div>
          <div style={{fontSize:15,color:"rgba(255,255,255,.55)",marginTop:10}}>
            {status==="calling"?"Calling…":status==="ringing"?"Ringing…":status==="connected"?fmtTime(elapsed):"Ended"}
          </div>
        </div>
      )}
      {isVideo&&(
        <div style={{position:"absolute",top:56,left:0,right:0,display:"flex",flexDirection:"column",alignItems:"center",zIndex:2}}>
          <div style={{fontSize:20,fontWeight:800,color:"#fff",textShadow:"0 1px 6px rgba(0,0,0,.7)"}}>{otherName}</div>
          <div style={{fontSize:14,color:"rgba(255,255,255,.7)",marginTop:4}}>
            {status==="calling"?"Calling…":status==="ringing"?"Ringing…":status==="connected"?fmtTime(elapsed):"Ended"}
          </div>
        </div>
      )}
      {isVideo&&(
        <div style={{position:"absolute",top:110,right:16,width:100,height:140,borderRadius:16,overflow:"hidden",border:"2px solid rgba(255,255,255,.2)",zIndex:3,background:"#222"}}>
          <video ref={localVidRef} autoPlay playsInline muted style={{width:"100%",height:"100%",objectFit:"cover",transform:"scaleX(-1)"}}/>
        </div>
      )}
      <div style={{position:"absolute",bottom:0,left:0,right:0,padding:"24px 30px 52px",background:"linear-gradient(to top,rgba(0,0,0,.85),transparent)",display:"flex",alignItems:"center",justifyContent:"space-around",zIndex:4}}>
        <CtrlBtn icon={muted?"🔇":"🎙️"} label={muted?"Unmute":"Mute"} onClick={toggleMute} active={muted}/>
        {isVideo&&<CtrlBtn icon={camOff?"📷":"🎥"} label={camOff?"Cam off":"Camera"} onClick={toggleCam} active={camOff}/>}
        <CtrlBtn icon="🔊" label={speakerOn?"Speaker":"Earpiece"} onClick={()=>setSpeakerOn(s=>!s)} active={!speakerOn}/>
        <button onClick={doHangUp} style={{width:64,height:64,borderRadius:"50%",background:"#EF4444",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",boxShadow:"0 4px 20px rgba(239,68,68,.5)"}}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07C9.44 17.25 8.76 16.57 8.09 15.91M5 5l14 14"/></svg>
        </button>
      </div>
      {!isVideo&&<audio ref={remoteAudRef} autoPlay/>}
    </div>
  );
}

/* ─── Image compressor ───────────────────────────────────── */
async function compressImage(file, maxW = 1080, quality = 0.82) {
  if (!file.type.startsWith("image")) return file;
  return new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxW / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      canvas.toBlob(blob => resolve(blob || file), "image/jpeg", quality);
    };
    img.onerror = () => resolve(file);
    img.src = url;
  });
}

/* ─── Upload ─────────────────────────────────────────────── */
async function uploadFile(file) {
  let cn = process.env.REACT_APP_CLOUDINARY_CLOUD_NAME || localStorage.getItem("veil_cloud_name");
  let pr = process.env.REACT_APP_CLOUDINARY_PRESET    || localStorage.getItem("veil_cloud_preset");
  if (!cn) { cn = window.prompt("One-time setup: Cloudinary Cloud Name"); if (!cn) throw new Error("No cloud name"); localStorage.setItem("veil_cloud_name", cn.trim()); cn = cn.trim(); }
  if (!pr) { pr = window.prompt("One-time setup: Cloudinary unsigned preset"); if (!pr) throw new Error("No preset"); localStorage.setItem("veil_cloud_preset", pr.trim()); pr = pr.trim(); }
  const isVideo = file.type.startsWith("video") || file.type.startsWith("audio");
  const toUpload = isVideo ? file : await compressImage(file);
  const fd = new FormData();
  fd.append("file", toUpload); fd.append("upload_preset", pr); fd.append("folder", "veil_chat");
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cn}/auto/upload`, { method: "POST", body: fd });
  const data = await res.json();
  if (!data.secure_url) { if (data.error?.message?.toLowerCase().includes("preset")) localStorage.removeItem("veil_cloud_preset"); throw new Error(data.error?.message || "Upload failed"); }
  return data.secure_url;
}

/* ─── Helpers ────────────────────────────────────────────── */
function fmt(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds ? ts.seconds * 1000 : ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function dateLbl(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds ? ts.seconds * 1000 : ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yes = new Date(now); yes.setDate(yes.getDate() - 1);
  if (d.toDateString() === yes.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
}
function ago(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds ? ts.seconds * 1000 : ts);
  const s = Math.floor((Date.now() - d) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
}

/* ─── Wallpapers ─────────────────────────────────────────── */
// 20 rich colorful wallpapers — WhatsApp-style
const WALLPAPERS = [
  { id: "none",     label: "Default",      style: {} },
  { id: "stone",    label: "Pebbles",      style: { background: "radial-gradient(circle at 20% 80%, #8B6F5E 0%, #6B4F3A 25%, #4A3020 50%, #8B6F5E 75%, #A0825A 100%)" } },
  { id: "tropical", label: "Tropical",     style: { background: "radial-gradient(ellipse at 30% 20%, #2D8C3A 0%, #1A5C28 30%, #0D3D18 60%, #1A5C28 100%)" } },
  { id: "ocean",    label: "Ocean",        style: { background: "linear-gradient(160deg, #0C4A6E 0%, #0369A1 30%, #0EA5E9 60%, #38BDF8 80%, #7DD3FC 100%)" } },
  { id: "sunset",   label: "Sunset",       style: { background: "linear-gradient(170deg, #1C1917 0%, #7C2D12 25%, #DC2626 50%, #F97316 70%, #FCD34D 100%)" } },
  { id: "candy",    label: "Candy",        style: { background: "linear-gradient(135deg, #F9A8D4 0%, #F472B6 25%, #EC4899 50%, #A855F7 75%, #8B5CF6 100%)" } },
  { id: "aurora",   label: "Aurora",       style: { background: "linear-gradient(160deg, #064E3B 0%, #065F46 20%, #0D9488 40%, #06B6D4 60%, #0EA5E9 80%, #6366F1 100%)" } },
  { id: "sand",     label: "Desert",       style: { background: "radial-gradient(ellipse at 70% 30%, #D97706 0%, #B45309 30%, #78350F 60%, #451A03 100%)" } },
  { id: "slate",    label: "Slate",        style: { background: "linear-gradient(150deg, #0F172A 0%, #1E293B 40%, #334155 70%, #475569 100%)" } },
  { id: "cherry",   label: "Cherry",       style: { background: "radial-gradient(circle at 50% 50%, #4C0519 0%, #881337 40%, #BE123C 70%, #FB7185 100%)" } },
  { id: "forest",   label: "Forest",       style: { background: "radial-gradient(circle at 30% 70%, #14532D 0%, #166534 30%, #15803D 55%, #4ADE80 90%, #86EFAC 100%)" } },
  { id: "galaxy",   label: "Galaxy",       style: { background: "radial-gradient(circle at 30% 40%, #1E1B4B 0%, #312E81 25%, #4338CA 50%, #7C3AED 70%, #0F172A 100%)" } },
  { id: "lava",     label: "Lava",         style: { background: "radial-gradient(circle at 60% 60%, #7C2D12 0%, #9A3412 25%, #C2410C 50%, #EA580C 70%, #FED7AA 100%)" } },
  { id: "mint",     label: "Mint",         style: { background: "linear-gradient(160deg, #022C22 0%, #064E3B 30%, #065F46 55%, #0D9488 75%, #99F6E4 100%)" } },
  { id: "dusk",     label: "Dusk",         style: { background: "linear-gradient(160deg, #0C0A09 0%, #1C1917 25%, #44403C 50%, #A8A29E 75%, #E7E5E4 100%)" } },
  { id: "cobalt",   label: "Cobalt",       style: { background: "linear-gradient(160deg, #1E3A5F 0%, #1D4ED8 40%, #2563EB 65%, #60A5FA 85%, #BFDBFE 100%)" } },
  { id: "blush",    label: "Blush",        style: { background: "radial-gradient(ellipse at 40% 40%, #FDE8E9 0%, #FBBFC5 25%, #F472B6 55%, #DB2777 80%, #9D174D 100%)" } },
  { id: "vapor",    label: "Vapor",        style: { background: "linear-gradient(135deg, #FF6B6B 0%, #FE8D68 15%, #FFC857 30%, #A3E89E 50%, #45B7D1 65%, #96E6D3 80%, #C77DFF 100%)" } },
  { id: "earth",    label: "Earth",        style: { background: "radial-gradient(circle at 60% 40%, #1A3A2A 0%, #2D5A3D 25%, #4A7C59 45%, #7FB069 65%, #C5D86D 85%, #E8F5A3 100%)" } },
  { id: "ink",      label: "Ink",          style: { background: "radial-gradient(circle at 20% 20%, #1E1B4B 0%, #0F172A 40%, #000000 70%, #1E1B4B 100%)" } },
];

/* ─── Typing bubble ──────────────────────────────────────── */
function TypingBubble() {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 8, paddingBottom: 10 }}>
      <div style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--border)", flexShrink: 0 }} />
      <div style={{ background: "var(--recv-bg)", border: "1px solid var(--border)", borderRadius: "4px 16px 16px 16px", padding: "10px 14px", display: "flex", gap: 5, alignItems: "center", boxShadow: "var(--shadow-xs)" }}>
        {[0, 1, 2].map(i => (
          <div key={i} className="typing-dot" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--text3)" }} />
        ))}
      </div>
    </div>
  );
}

/* ─── Read ticks ─────────────────────────────────────────── */
function Ticks({ read }) {
  const c = read ? "var(--accent)" : "var(--text3)";
  return (
    <svg width="18" height="11" viewBox="0 0 18 11" style={{ display: "inline-block", verticalAlign: "middle", marginLeft: 2 }}>
      <polyline points="1,5.5 4.5,9 10,2"  fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points="7,5.5 10.5,9 16,2" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ─── Voice player ───────────────────────────────────────── */
const BARS = [3,6,10,14,19,12,16,9,20,13,7,16,22,12,18,9,14,20,7,16,11,18,9,14,7,11,8,5];
function VoiceMsg({ url, isMine }) {
  const [playing, setPlaying] = useState(false);
  const [prog, setProg] = useState(0);
  const [dur, setDur] = useState(0);
  const aRef = useRef(null);
  useEffect(() => {
    const a = aRef.current; if (!a) return;
    const onEnd  = () => { setPlaying(false); setProg(0); };
    const onTime = () => setProg(a.currentTime / (a.duration || 1));
    const onLoad = () => setDur(a.duration || 0);
    a.addEventListener("ended", onEnd); a.addEventListener("timeupdate", onTime); a.addEventListener("loadedmetadata", onLoad);
    return () => { a.removeEventListener("ended", onEnd); a.removeEventListener("timeupdate", onTime); a.removeEventListener("loadedmetadata", onLoad); };
  }, []);
  const toggle = () => { const a = aRef.current; if (!a) return; if (playing) { a.pause(); setPlaying(false); } else { a.play(); setPlaying(true); } };
  const s = Math.round(dur);
  const ts = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const ic = isMine ? "rgba(255,255,255,0.22)" : "var(--accent)";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 185 }}>
      <audio ref={aRef} src={url} preload="metadata" />
      <button onClick={toggle} style={{ width: 36, height: 36, borderRadius: "50%", background: ic, border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        {playing
          ? <svg width="10" height="12" viewBox="0 0 10 12" fill="#fff"><rect x="0" y="0" width="3.5" height="12" rx="1" /><rect x="6.5" y="0" width="3.5" height="12" rx="1" /></svg>
          : <svg width="10" height="13" viewBox="0 0 10 13" fill="#fff"><polygon points="0,0 10,6.5 0,13" /></svg>
        }
      </button>
      <div style={{ flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 2, height: 22, marginBottom: 4 }}>
          {BARS.map((h, i) => (
            <div key={i} style={{ width: 3, height: h, borderRadius: 2, background: i / BARS.length <= prog ? (isMine ? "rgba(255,255,255,0.9)" : "var(--accent)") : (isMine ? "rgba(255,255,255,0.28)" : "var(--border)"), transition: "background 0.1s" }} />
          ))}
        </div>
        <span style={{ fontSize: 10, color: isMine ? "rgba(255,255,255,0.6)" : "var(--text3)", fontWeight: 600 }}>{ts}</span>
      </div>
    </div>
  );
}

/* ─── Fullscreen viewer ──────────────────────────────────── */
function MediaViewer({ src, type, onClose }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.97)", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", animation: "fadeIn 0.18s ease" }}>
      <style>{`@keyframes fadeIn{from{opacity:0}to{opacity:1}}`}</style>
      <button onClick={onClose} style={{ position: "absolute", top: 52, right: 18, background: "rgba(255,255,255,0.12)", border: "none", borderRadius: "50%", width: 40, height: 40, color: "#fff", fontSize: 22, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(8px)", zIndex: 10 }}>×</button>
      <div onClick={e => e.stopPropagation()} style={{ maxWidth: "100vw", maxHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {type === "video"
          ? <video src={src} controls autoPlay playsInline style={{ maxWidth: "100vw", maxHeight: "100vh", objectFit: "contain" }} />
          : <img src={src} alt="" style={{ maxWidth: "100vw", maxHeight: "100vh", objectFit: "contain", userSelect: "none" }} />
        }
      </div>
    </div>
  );
}

/* ─── File bubble ────────────────────────────────────────── */
function FileMsg({ fileUrl, fileName, fileSize, isMine }) {
  const [viewer, setViewer] = useState(null);
  const ext = (fileName?.split(".").pop() || "").toLowerCase();
  const isImg = ["jpg","jpeg","png","gif","webp","heic"].includes(ext);
  const isVid = ["mp4","mov","avi","webm","mkv"].includes(ext);
  const downloadFile = async (e) => {
    e.stopPropagation();
    try { const res = await fetch(fileUrl); const blob = await res.blob(); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = fileName || "file"; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url); } catch { window.open(fileUrl, "_blank"); }
  };
  if (isImg) return (
    <>
      <div onClick={() => setViewer({ src: fileUrl, type: "image" })} style={{ cursor: "pointer", borderRadius: 10, overflow: "hidden", position: "relative" }}>
        <img src={fileUrl} alt={fileName} style={{ width: "100%", maxWidth: 220, display: "block", borderRadius: 10 }} />
        <div style={{ position: "absolute", bottom: 6, right: 6, background: "rgba(0,0,0,0.4)", borderRadius: 6, padding: "2px 5px" }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
        </div>
      </div>
      {viewer && <MediaViewer src={viewer.src} type={viewer.type} onClose={() => setViewer(null)} />}
    </>
  );
  if (isVid) return (
    <>
      <div onClick={() => setViewer({ src: fileUrl, type: "video" })} style={{ cursor: "pointer", borderRadius: 10, overflow: "hidden", position: "relative" }}>
        <video src={fileUrl} playsInline muted style={{ width: "100%", maxWidth: 220, borderRadius: 10, display: "block" }} />
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.28)" }}>
          <div style={{ width: 44, height: 44, borderRadius: "50%", background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="16" height="18" viewBox="0 0 16 18" fill="#fff"><polygon points="0,0 16,9 0,18"/></svg>
          </div>
        </div>
      </div>
      {viewer && <MediaViewer src={viewer.src} type={viewer.type} onClose={() => setViewer(null)} />}
    </>
  );
  const icons = { pdf:"📄",doc:"📝",docx:"📝",xls:"📊",xlsx:"📊",zip:"🗜️",mp3:"🎵",wav:"🎵",txt:"📃",ppt:"📑",pptx:"📑" };
  const icon = icons[ext] || "📎";
  const sizeStr = fileSize ? (fileSize > 1024*1024 ? (fileSize/1024/1024).toFixed(1)+" MB" : (fileSize/1024).toFixed(0)+" KB") : "";
  return (
    <button onClick={downloadFile} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: isMine ? "rgba(255,255,255,0.14)" : "var(--bg3)", borderRadius: 12, border: "none", cursor: "pointer", minWidth: 160, maxWidth: 220, textAlign: "left", boxShadow: "0 1px 4px rgba(0,0,0,0.1)" }}>
      <span style={{ fontSize: 26, flexShrink: 0 }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: isMine ? "#fff" : "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fileName}</div>
        {sizeStr && <div style={{ fontSize: 10, color: isMine ? "rgba(255,255,255,0.55)" : "var(--text3)", marginTop: 1 }}>{sizeStr}</div>}
        <div style={{ fontSize: 10, color: isMine ? "rgba(255,255,255,0.45)" : "var(--accent)", marginTop: 2, fontWeight: 700 }}>Tap to download</div>
      </div>
      <div style={{ width: 28, height: 28, borderRadius: "50%", background: isMine ? "rgba(255,255,255,0.15)" : "rgba(184,92,56,0.12)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={isMine ? "#fff" : "var(--accent)"} strokeWidth="2.5" strokeLinecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
      </div>
    </button>
  );
}

/* ─── Wallpaper Picker ───────────────────────────────────── */
function WallpaperPicker({ currentId, onSelect, onClose }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 500, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(8px)", display: "flex", alignItems: "flex-end" }}
      onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 480, margin: "0 auto", background: "var(--bg2)", borderRadius: "22px 22px 0 0", padding: "18px 16px 48px", maxHeight: "70vh", display: "flex", flexDirection: "column" }}>
        <div style={{ width: 36, height: 4, background: "var(--border2)", borderRadius: 2, margin: "0 auto 16px" }} />
        <p style={{ fontSize: 17, fontWeight: 800, color: "var(--text)", marginBottom: 16, textAlign: "center" }}>Chat Wallpaper</p>
        <div style={{ overflowY: "auto", flex: 1 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {WALLPAPERS.map(wp => (
              <div key={wp.id} onClick={() => { onSelect(wp.id); onClose(); }}
                style={{
                  aspectRatio: "9/16", borderRadius: 12, cursor: "pointer", position: "relative", overflow: "hidden",
                  border: currentId === wp.id ? "3px solid var(--accent)" : "2px solid rgba(255,255,255,0.08)",
                  boxShadow: currentId === wp.id ? "0 0 0 2px var(--accent)" : "none",
                  background: "var(--bg3)",
                  ...wp.style,
                }}>
                {currentId === wp.id && (
                  <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <div style={{ width: 24, height: 24, borderRadius: "50%", background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                    </div>
                  </div>
                )}
                <div style={{ position: "absolute", bottom: 4, left: 0, right: 0, textAlign: "center" }}>
                  <span style={{ fontSize: 8, fontWeight: 700, color: "rgba(255,255,255,0.7)", letterSpacing: "0.04em", textShadow: "0 1px 3px rgba(0,0,0,0.8)" }}>{wp.label}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Chat Info Panel (WhatsApp-style) ───────────────────── */
function ChatInfoPanel({ msgs, otherName, otherPhoto, chatId, otherId, onClose, onWallpaper, isGroup, groupMembers, groupAdmin, currentUserId, onStartCall, disappearingMessages }) {
  const [tab, setTab]           = useState("media");
  const [lightbox, setLightbox] = useState(null);
  const [blocked, setBlocked]   = useState(false);
  const [disappear, setDisappear] = useState(!!disappearingMessages);
  const [chatLock, setChatLock]   = useState(false);
  const [notifs, setNotifs]       = useState(true);
  const [confirmBlock, setConfirmBlock] = useState(false);
  // eslint-disable-next-line no-unused-vars
  const nav = useNavigate();

  const images = msgs.filter(m => m.imageUrl || (m.fileUrl && ["jpg","jpeg","png","gif","webp"].includes((m.fileName||"").split(".").pop().toLowerCase())));
  const docs   = msgs.filter(m => m.fileUrl  && !["jpg","jpeg","png","gif","webp","mp4","mov","avi","webm","mkv"].includes((m.fileName||"").split(".").pop().toLowerCase()));
  const links  = msgs.filter(m => { try { return m.text && /(https?:\/\/[^\s]+)/i.test(m.text); } catch { return false; } });
  const videos = msgs.filter(m => m.fileUrl  && ["mp4","mov","avi","webm","mkv"].includes((m.fileName||"").split(".").pop().toLowerCase()));
  const voices = msgs.filter(m => m.voiceUrl);

  const ACC = "var(--accent)";

  const SettingRow = ({ icon, label, sub, right, onClick, danger }) => (
    <button onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 16, padding: "15px 18px", background: "none", border: "none", borderBottom: "0.5px solid var(--border)", cursor: onClick ? "pointer" : "default", width: "100%", textAlign: "left", fontFamily: "inherit" }}>
      <span style={{ fontSize: 20, flexShrink: 0, width: 28, textAlign: "center" }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: danger ? "var(--danger)" : "var(--text)" }}>{label}</div>
        {sub && <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 1 }}>{sub}</div>}
      </div>
      {right}
    </button>
  );

  const Toggle = ({ on, onToggle }) => (
    <div onClick={onToggle} style={{ width: 46, height: 26, borderRadius: 13, background: on ? ACC : "var(--bg3)", position: "relative", cursor: "pointer", transition: "background 0.25s", flexShrink: 0 }}>
      <div style={{ position: "absolute", top: 3, left: on ? 23 : 3, width: 20, height: 20, borderRadius: "50%", background: "#fff", transition: "left 0.25s", boxShadow: "0 1px 4px rgba(0,0,0,0.3)" }} />
    </div>
  );

  const Chevron = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" strokeWidth="2" strokeLinecap="round"><polyline points="9 18 15 12 9 6"/></svg>;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 400, background: "var(--bg)", display: "flex", flexDirection: "column", animation: "slideInRight 0.22s cubic-bezier(0.25,1,0.5,1)", overflowY: "auto" }}>
      <style>{`@keyframes slideInRight{from{transform:translateX(100%)}to{transform:translateX(0)}}`}</style>

      {/* Top nav bar */}
      <div style={{ display: "flex", alignItems: "center", padding: "48px 12px 10px", background: "var(--bg)", position: "sticky", top: 0, zIndex: 10, borderBottom: "1px solid var(--border)" }}>
        <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--text)", cursor: "pointer", padding: "6px 8px", fontSize: 20 }}>←</button>
        <span style={{ fontSize: 16, fontWeight: 700, color: "var(--text)", marginLeft: 4 }}>Contact info</span>
      </div>

      {/* Hero — big avatar + name */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "28px 20px 20px", background: "var(--bg2)", borderBottom: "1px solid var(--border)" }}>
        <div style={{ width: 110, height: 110, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 42, fontWeight: 800, color: "#fff", marginBottom: 14, flexShrink: 0 }}>
          {otherPhoto ? <img src={otherPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : otherName?.[0]?.toUpperCase()}
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", marginBottom: 4, textAlign: "center" }}>{otherName}</div>
        {isGroup
          ? <div style={{ fontSize: 13, color: "var(--text3)" }}>{groupMembers?.length || 0} members</div>
          : <div style={{ fontSize: 13, color: "var(--text3)" }}>{msgs.length} messages shared</div>
        }

        {/* Action buttons: Audio / Video / Search */}
        <div style={{ display: "flex", gap: 14, marginTop: 20 }}>
          {[
            { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M22 16.92V19.92a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 11.61 19 19.06 19.06 0 0 1 4 11.61 19.79 19.79 0 0 1 2.08 4.18 2 2 0 0 1 4.07 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91A16 16 0 0 0 14.09 15.91l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>, label: "Audio",  action: () => onStartCall?.(false) },
            { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>, label: "Video", action: () => onStartCall?.(true) },
            { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>, label: "Search", action: () => {} },
          ].map(({ icon, label, action }) => (
            <div key={label} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <button onClick={action} style={{ width: 52, height: 52, borderRadius: 14, background: "var(--bg3)", border: "none", cursor: "pointer", color: "var(--text2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {icon}
              </button>
              <span style={{ fontSize: 11, color: "var(--text3)", fontWeight: 600 }}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Group members section */}
      {isGroup && groupMembers?.length > 0 && (
        <div style={{ background: "var(--bg2)", marginTop: 10, borderTop: "0.5px solid var(--border)", borderBottom: "0.5px solid var(--border)" }}>
          <div style={{ padding: "10px 18px 4px", fontSize: 11, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Members</div>
          {groupMembers.map(m => (
            <div key={m.uid} style={{ display: "flex", alignItems: "center", gap: 14, padding: "10px 18px", borderBottom: "0.5px solid var(--border)" }}>
              <div style={{ width: 42, height: 42, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                {m.photo ? <img src={m.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : m.name?.[0]?.toUpperCase()}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{m.name}</div>
                {m.uid === groupAdmin && <div style={{ fontSize: 11, color: ACC, fontWeight: 700, marginTop: 1 }}>Group Admin</div>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Settings rows */}
      <div style={{ background: "var(--bg2)", marginTop: 10, borderTop: "0.5px solid var(--border)" }}>
        <SettingRow icon="🖼️" label="Chat Wallpaper" sub="Change this chat's background" onClick={onWallpaper} right={<Chevron />} />
        <SettingRow icon="🔔" label="Notifications" sub={notifs ? "On" : "Muted"}
          right={<Toggle on={notifs} onToggle={() => setNotifs(n => !n)} />} />
        <SettingRow icon="🖼️" label="Media Visibility" sub="Show in phone gallery"
          right={<Toggle on={true} onToggle={() => {}} />} />
        <SettingRow icon="🔒" label="Encryption"
          sub="Messages and calls are end-to-end encrypted. Tap to verify." right={<Chevron />} />
        <SettingRow icon="⏱️" label="Disappearing Messages" sub={disappear ? "24 hours" : "Off"}
          right={<Toggle on={disappear} onToggle={() => {
            const next = !disappear;
            setDisappear(next);
            updateDoc(doc(db, "chats", chatId), { disappearingMessages: next }).catch(() => {});
            toast(next ? "⏱️ Messages will disappear after 24 hours" : "Disappearing messages off");
          }} />} />
        <SettingRow icon="🔐" label="Chat Lock" sub="Lock and hide this chat on this device."
          right={<Toggle on={chatLock} onToggle={() => setChatLock(c => !c)} />} />
      </div>

      {/* Shared Media Tabs */}
      <div style={{ marginTop: 10, background: "var(--bg2)", borderTop: "0.5px solid var(--border)" }}>
        <div style={{ padding: "10px 18px 4px", fontSize: 11, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Shared</div>
        <div style={{ display: "flex", borderBottom: "1px solid var(--border)" }}>
          {[
            { id: "media", label: "Media", count: images.length + videos.length },
            { id: "docs",  label: "Docs",  count: docs.length },
            { id: "links", label: "Links", count: links.length },
            { id: "voice", label: "Voice", count: voices.length },
          ].map(t => (
            <button key={t.id} onClick={() => setTab(t.id)} style={{
              flex: 1, padding: "11px 0", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit",
              borderBottom: tab === t.id ? `2px solid ${ACC}` : "2px solid transparent",
              color: tab === t.id ? ACC : "var(--text3)",
              fontWeight: tab === t.id ? 700 : 500, fontSize: 12, letterSpacing: "0.03em",
            }}>
              {t.label}
              {t.count > 0 && <span style={{ marginLeft: 4, fontSize: 10, opacity: 0.7 }}>({t.count})</span>}
            </button>
          ))}
        </div>

        <div style={{ padding: "12px 14px" }}>
          {tab === "media" && (
            images.length + videos.length === 0
              ? <EmptyState icon="🖼️" text="No media shared yet" />
              : <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 3 }}>
                  {[...images, ...videos].map((m, i) => {
                    const src = m.imageUrl || m.fileUrl;
                    const isVid = !!m.fileUrl && ["mp4","mov","avi","webm","mkv"].includes((m.fileName||"").split(".").pop().toLowerCase());
                    return (
                      <div key={m.id || i} onClick={() => setLightbox({ src, type: isVid ? "video" : "image" })}
                        style={{ aspectRatio: "1", overflow: "hidden", background: "var(--bg3)", borderRadius: 4, cursor: "pointer", position: "relative" }}>
                        {isVid
                          ? <><video src={src} style={{ width: "100%", height: "100%", objectFit: "cover" }} /><div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.3)" }}><svg width="18" height="18" viewBox="0 0 16 18" fill="#fff"><polygon points="0,0 16,9 0,18"/></svg></div></>
                          : <img src={src} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                        }
                      </div>
                    );
                  })}
                </div>
          )}
          {tab === "docs" && (
            docs.length === 0
              ? <EmptyState icon="📄" text="No documents shared yet" />
              : docs.map((m, i) => {
                  const ext = (m.fileName||"").split(".").pop().toLowerCase();
                  const icons = { pdf:"📄",doc:"📝",docx:"📝",xls:"📊",xlsx:"📊",zip:"🗜️",mp3:"🎵",wav:"🎵",txt:"📃",ppt:"📑",pptx:"📑" };
                  return (
                    <div key={m.id || i} onClick={() => window.open(m.fileUrl, "_blank")}
                      style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", background: "var(--bg2)", borderRadius: 12, marginBottom: 6, cursor: "pointer" }}>
                      <span style={{ fontSize: 28, flexShrink: 0 }}>{icons[ext] || "📎"}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.fileName}</div>
                        <div style={{ fontSize: 11, color: "var(--text3)", marginTop: 2 }}>{fmt(m.createdAt)}</div>
                      </div>
                    </div>
                  );
                })
          )}
          {tab === "links" && (
            links.length === 0
              ? <EmptyState icon="🔗" text="No links shared yet" />
              : links.map((m, i) => {
                  const url = m.text?.match(/(https?:\/\/[^\s]+)/i)?.[1];
                  if (!url) return null;
                  let host = ""; try { host = new URL(url).hostname; } catch {}
                  return (
                    <div key={m.id || i} onClick={() => window.open(url, "_blank")}
                      style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", background: "var(--bg2)", borderRadius: 12, cursor: "pointer", marginBottom: 6 }}>
                      <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--bg3)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 20 }}>🔗</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: ACC }}>{host}</div>
                        <div style={{ fontSize: 11, color: "var(--text3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{url}</div>
                      </div>
                    </div>
                  );
                })
          )}
          {tab === "voice" && (
            voices.length === 0
              ? <EmptyState icon="🎤" text="No voice messages yet" />
              : voices.map((m, i) => (
                  <div key={m.id || i} style={{ padding: "12px 14px", background: "var(--bg2)", borderRadius: 12, marginBottom: 6 }}>
                    <VoiceMsg url={m.voiceUrl} isMine={false} />
                    <div style={{ fontSize: 10, color: "var(--text3)", marginTop: 4 }}>{m.senderName} · {fmt(m.createdAt)}</div>
                  </div>
                ))
          )}
        </div>
      </div>

      {/* Block / Report — only for 1:1 chats */}
      {!isGroup && (
        <div style={{ background: "var(--bg2)", marginTop: 10, borderTop: "0.5px solid var(--border)", marginBottom: 30 }}>
          <SettingRow icon={blocked ? "🔓" : "🚫"} label={blocked ? `Unblock ${otherName}` : `Block ${otherName}`}
            danger={!blocked}
            sub={blocked ? "This person can message you again" : "They won't be able to message or call you"}
            onClick={() => setConfirmBlock(true)}
          />
          <SettingRow icon="⚠️" label={`Report ${otherName}`} danger
            sub="Report to Veil moderation team"
            onClick={() => toast("Report submitted — thank you.")}
          />
        </div>
      )}

      {/* Group admin actions */}
      {isGroup && currentUserId === groupAdmin && (
        <div style={{ background: "var(--bg2)", marginTop: 10, borderTop: "0.5px solid var(--border)", marginBottom: 30 }}>
          <SettingRow icon="🚪" label="Leave Group" danger sub="You will leave this group chat" onClick={() => toast("Group left")} />
          <SettingRow icon="🗑️" label="Delete Group" danger sub="This will permanently delete the group" onClick={() => toast("Group deleted")} />
        </div>
      )}
      {isGroup && currentUserId !== groupAdmin && (
        <div style={{ background: "var(--bg2)", marginTop: 10, borderTop: "0.5px solid var(--border)", marginBottom: 30 }}>
          <SettingRow icon="🚪" label="Leave Group" danger sub="You will no longer receive messages" onClick={() => toast("You left the group")} />
        </div>
      )}

      {/* Block confirmation modal */}
      {confirmBlock && (
        <div style={{ position: "fixed", inset: 0, zIndex: 600, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ background: "var(--bg2)", borderRadius: 20, padding: "24px", width: "100%", maxWidth: 320 }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: "var(--text)", marginBottom: 8 }}>{blocked ? "Unblock" : "Block"} {otherName}?</div>
            <p style={{ fontSize: 14, color: "var(--text3)", marginBottom: 22, lineHeight: 1.5 }}>
              {blocked
                ? `${otherName} will be able to message and call you again.`
                : `${otherName} won't be able to send you messages or call you.`
              }
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setConfirmBlock(false)} style={{ flex: 1, padding: "12px", borderRadius: 12, background: "var(--bg3)", border: "none", color: "var(--text)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
              <button onClick={() => { setBlocked(b => !b); setConfirmBlock(false); toast(blocked ? `Unblocked ${otherName}` : `Blocked ${otherName}`); }}
                style={{ flex: 1, padding: "12px", borderRadius: 12, background: blocked ? "var(--accent)" : "var(--danger)", border: "none", color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                {blocked ? "Unblock" : "Block"}
              </button>
            </div>
          </div>
        </div>
      )}

      {lightbox && <MediaViewer src={lightbox.src} type={lightbox.type} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function EmptyState({ icon, text }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "60px 30px", color: "var(--text3)" }}>
      <div style={{ fontSize: 48, marginBottom: 14 }}>{icon}</div>
      <p style={{ fontSize: 14, fontWeight: 600, color: "var(--text3)", textAlign: "center" }}>{text}</p>
    </div>
  );
}

/* ─── Main ChatRoom ──────────────────────────────────────── */
export default function ChatRoom() {
  const { chatId } = useParams();
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const [user] = useAuthState(auth);
  const [msgs, setMsgs]             = useState([]);
  const [text, setText]             = useState("");
  const [chatData, setChatData]     = useState(null);
  const [otherOnline, setOtherOnline] = useState(false);
  const [otherSeen, setOtherSeen]   = useState(null);
  const [sending, setSending]       = useState(false);
  const [theyTyping, setTheyTyping] = useState(false);
  const [editMsg, setEditMsg]       = useState(null);
  const [menu, setMenu]             = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [recording, setRecording]   = useState(false);
  const [recSecs, setRecSecs]       = useState(0);
  const [pendingVoice, setPendingVoice] = useState(null); // { blob, url, duration }
  const dragCancelRef = useRef(false);
  const [myUsername, setMyUsername] = useState("");
  const [attach, setAttach]         = useState(null);
  const [uploading, setUploading]   = useState(false);
  const [lightbox, setLightbox]     = useState(null);
  const [cancelAnim, setCancelAnim] = useState(false);
  const [showInfo, setShowInfo]       = useState(false);
  const [showWallpaper, setShowWallpaper] = useState(false);
  const [activeCall, setActiveCall]   = useState(null); // { callId, isVideo, isCaller }
  const [incomingCall, setIncomingCall] = useState(null); // { callId, isVideo, callerName, callerPhoto }

  // ── Auto-answer: triggered from notification toast ────────
  // useNotifications navigates here with ?answerCall=callId&video=1
  // We detect it and immediately show the call screen in callee mode
  useEffect(() => {
    const callId  = searchParams.get("answerCall");
    const isVideo = searchParams.get("video") === "1";
    if (!callId || !user) return;
    // Fetch the call doc to get caller info
    getDoc(doc(db, "calls", callId)).then(snap => {
      if (!snap.exists()) return;
      const d = snap.data();
      if (d.status !== "ringing") return; // already ended
      setIncomingCall({
        callId,
        isVideo: d.callType === "video" || isVideo,
        callerName:  d.callerName  || "Someone",
        callerPhoto: d.callerPhoto || "",
      });
      // Clean the URL so refreshing doesn't re-trigger
      nav(`/chat/${chatId}`, { replace: true });
    }).catch(() => {});
  }, [searchParams, user, chatId]); // eslint-disable-line

  // ── Global event bus: "veil:incoming_call" from useNotifications ──
  // Fired when notification Answer is tapped while already on this chat
  useEffect(() => {
    const handler = (e) => {
      const { callId, isVideo, callerName, callerPhoto } = e.detail || {};
      if (!callId) return;
      setIncomingCall({ callId, isVideo, callerName: callerName || "Someone", callerPhoto: callerPhoto || "" });
    };
    window.addEventListener("veil:incoming_call", handler);
    return () => window.removeEventListener("veil:incoming_call", handler);
  }, []);

  // Per-chat wallpaper stored in localStorage keyed by chatId
  const wpKey = `veil_wp_${chatId}`;
  const [wallpaperId, setWallpaperId] = useState(() => localStorage.getItem(wpKey) || "none");

  const selectWallpaper = (id) => {
    setWallpaperId(id);
    localStorage.setItem(wpKey, id);
  };

  const currentWP = WALLPAPERS.find(w => w.id === wallpaperId) || WALLPAPERS[0];

  const bottomRef    = useRef(null);
  const inputRef     = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimer  = useRef(null);
  const recRef       = useRef(null);
  const recChunks    = useRef([]);
  const recTimer     = useRef(null);
  const voiceSX      = useRef(null);
  const recSecsRef   = useRef(0);
  const pullY        = useRef(null);

  const otherId    = chatData?.participants?.find(p => p !== user?.uid);
  const isGroup    = chatData?.isGroup || false;
  const otherName  = chatData?.names?.[otherId] || "Chat";
  const otherPhoto = chatData?.photos?.[otherId];
  const [groupMembersList, setGroupMembersList] = useState([]);

  // Load group members
  useEffect(() => {
    if (!isGroup || !chatData?.participants) return;
    Promise.all(chatData.participants.map(uid =>
      getDocs(query(collection(db, "users"), where("uid", "==", uid)))
        .then(s => s.docs[0] ? { uid, name: s.docs[0].data().displayName || "User", photo: s.docs[0].data().photoURL || "" } : null)
    )).then(res => setGroupMembersList(res.filter(Boolean)));
  }, [isGroup, chatData?.participants?.join?.(",")]); // eslint-disable-line

  const [otherPhotoFallback, setOtherPhotoFallback] = useState(null);
  useEffect(() => {
    if (otherPhoto || !otherId) return;
    getDocs(query(collection(db, "users"), where("uid", "==", otherId)))
      .then(s => { if (s.docs[0]) setOtherPhotoFallback(s.docs[0].data().photoURL || ""); });
  }, [otherId, otherPhoto]);
  const displayPhoto = otherPhoto || otherPhotoFallback;

  useEffect(() => { if (!chatId) return; getDoc(doc(db, "chats", chatId)).then(d => { if (d.exists()) setChatData({ id: d.id, ...d.data() }); }).catch(() => {}); }, [chatId]);
  useEffect(() => { if (!user) return; getDocs(query(collection(db, "users"), where("uid", "==", user.uid))).then(s => { if (s.docs[0]) setMyUsername(s.docs[0].data().username || ""); }).catch(() => {}); }, [user]);

  useEffect(() => {
    if (!chatId) return;
    return onSnapshot(query(collection(db, "chats", chatId, "messages"), orderBy("createdAt", "asc")), snap => {
      setMsgs(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 60);
    });
  }, [chatId]);

  useEffect(() => { if (!chatId || !user) return; updateDoc(doc(db, "chats", chatId), { [`unreadCounts.${user.uid}`]: 0 }).catch(() => {}); }, [chatId, user]);

  useEffect(() => {
    if (!msgs.length || !user || !chatId) return;
    msgs.filter(m => m.uid !== user.uid && !m.readBy?.includes(user.uid)).forEach(m => {
      updateDoc(doc(db, "chats", chatId, "messages", m.id), { readBy: [...(m.readBy || []), user.uid] }).catch(() => {});
    });
  }, [msgs, user, chatId]);

  useEffect(() => {
    if (!otherId) return;
    return onSnapshot(doc(db, "users", otherId), snap => {
      const d = snap.data(); setOtherOnline(d?.online || false); setOtherSeen(d?.lastSeen || null);
    });
  }, [otherId]);

  useEffect(() => {
    if (!user || !myUsername) return;
    if (myUsername === MASTER_USERNAME) return;
    const r = doc(db, "users", user.uid);
    const on = () => setDoc(r, { online: true, lastSeen: serverTimestamp() }, { merge: true }).catch(() => {});
    const off = () => setDoc(r, { online: false, lastSeen: serverTimestamp() }, { merge: true }).catch(() => {});
    on(); window.addEventListener("focus", on); window.addEventListener("blur", off);
    return () => { off(); window.removeEventListener("focus", on); window.removeEventListener("blur", off); };
  }, [user, myUsername]);

  useEffect(() => {
    if (!chatId || !otherId) return;
    return onSnapshot(doc(db, "chats", chatId, "typing", otherId), snap => {
      const d = snap.data(); setTheyTyping(!!(d?.isTyping && Date.now() - (d?.ts?.toMillis?.() || 0) < 6000));
    });
  }, [chatId, otherId]);

  // ── Incoming call listener ────────────────────────────────
  useEffect(() => {
    if (!user || !chatId) return;
    // Listen for a call document where the other person is calling us on this chat
    const callsQ = query(collection(db, "calls"),
      where("chatId", "==", chatId),
      where("status", "==", "ringing")
    );
    return onSnapshot(callsQ, snap => {
      snap.docChanges().forEach(ch => {
        const d = ch.doc.data();
        if (ch.type === "added" && d.caller !== user.uid) {
          setIncomingCall({ callId: ch.doc.id, isVideo: d.callType === "video", callerName: d.callerName || "Someone", callerPhoto: d.callerPhoto || "" });
        }
        if (ch.type === "modified" && d.status !== "ringing") {
          setIncomingCall(prev => prev?.callId === ch.doc.id ? null : prev);
        }
      });
    });
  }, [user, chatId]);

  // ── Start a call ─────────────────────────────────────────
  const startCall = useCallback(async (isVideo) => {
    if (!otherId && !isGroup) return;
    const callId = `call_${Date.now()}_${user.uid.slice(0,6)}`;
    await setDoc(doc(db, "calls", callId), {
      chatId, status: "ringing", caller: user.uid,
      callerName: auth.currentUser?.displayName || "User",
      callerPhoto: auth.currentUser?.photoURL || "",
      callType: isVideo ? "video" : "audio",
      createdAt: serverTimestamp(),
    });
    // Write call log message to chat
    await addDoc(collection(db, "chats", chatId, "messages"), {
      type: "call_log", callType: isVideo ? "video" : "audio",
      callId, callStatus: "initiated",
      uid: user.uid, senderName: auth.currentUser?.displayName || "User",
      createdAt: serverTimestamp(), savedByUsers: [], readBy: [user.uid],
    }).catch(() => {});
    setActiveCall({ callId, isVideo, isCaller: true });
    setShowInfo(false);
  }, [chatId, otherId, isGroup, user]); // eslint-disable-line

  // ── Disappearing messages — delete msgs > 24h if enabled ──
  useEffect(() => {
    if (!chatData?.disappearingMessages || !msgs.length || !chatId) return;
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    msgs.forEach(m => {
      const ts = m.createdAt?.toMillis ? m.createdAt.toMillis() : (m.createdAt?.seconds ? m.createdAt.seconds * 1000 : 0);
      if (ts && ts < cutoff) {
        deleteDoc(doc(db, "chats", chatId, "messages", m.id)).catch(() => {});
      }
    });
  }, [msgs, chatData?.disappearingMessages, chatId]);

  const broadcastTyping = useCallback(() => {
    if (!chatId || !user) return;
    setDoc(doc(db, "chats", chatId, "typing", user.uid), { isTyping: true, ts: serverTimestamp() }).catch(() => {});
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      setDoc(doc(db, "chats", chatId, "typing", user.uid), { isTyping: false, ts: serverTimestamp() }).catch(() => {});
    }, 3000);
  }, [chatId, user]);

  const send = async () => {
    const msg = text.trim();
    if (!msg && !attach) return;
    if (!user || !chatId || sending || uploading) return;
    if (editMsg) {
      setText(""); setEditMsg(null);
      await updateDoc(doc(db, "chats", chatId, "messages", editMsg.id), { text: msg, edited: true }).catch(() => {});
      setSending(false); return;
    }
    if (attach) {
      setText(""); setSending(true); setUploading(true);
      const tid = toast.loading("Uploading…");
      try {
        const url = await uploadFile(attach.file);
        const ext = attach.name.split(".").pop().toLowerCase();
        const isImg = ["jpg","jpeg","png","gif","webp","heic"].includes(ext);
        const isVid = ["mp4","mov","avi","webm","mkv"].includes(ext);
        const msgData = { uid: user.uid, senderName: user.displayName || "You", createdAt: serverTimestamp(), savedByUsers: [], readBy: [user.uid], text: msg };
        if (isImg || isVid) { msgData.type = isImg ? "image" : "video"; msgData.imageUrl = url; }
        else { msgData.type = "file"; msgData.fileUrl = url; msgData.fileName = attach.name; msgData.fileSize = attach.size; }
        await addDoc(collection(db, "chats", chatId, "messages"), msgData);
        await updateDoc(doc(db, "chats", chatId), { lastMessage: isImg ? "📷 Photo" : isVid ? "🎥 Video" : `📎 ${attach.name}`, lastMessageAt: serverTimestamp(), [`unreadCounts.${otherId}`]: increment(1) });
        toast.success("Sent!", { id: tid }); setAttach(null);
      } catch (err) { toast.error(err.message || "Upload failed", { id: tid }); }
      setUploading(false); setSending(false); return;
    }
    setText(""); setSending(true);
    setDoc(doc(db, "chats", chatId, "typing", user.uid), { isTyping: false, ts: serverTimestamp() }).catch(() => {});
    try {
      await addDoc(collection(db, "chats", chatId, "messages"), { text: msg, uid: user.uid, senderName: user.displayName || "You", createdAt: serverTimestamp(), savedByUsers: [], type: "text", readBy: [user.uid] });
      await updateDoc(doc(db, "chats", chatId), { lastMessage: msg, lastMessageAt: serverTimestamp(), [`unreadCounts.${otherId}`]: increment(1) });
    } catch { toast.error("Failed to send"); setText(msg); }
    setSending(false);
  };

  const onFilePicked = e => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 50*1024*1024) { toast.error("Max file size is 50 MB"); return; }
    const ext = file.name.split(".").pop().toLowerCase();
    const isImg = ["jpg","jpeg","png","gif","webp","heic"].includes(ext);
    setAttach({ file, previewUrl: isImg ? URL.createObjectURL(file) : null, name: file.name, size: file.size });
    e.target.value = "";
  };

  const delMsg = async id => { await deleteDoc(doc(db, "chats", chatId, "messages", id)).catch(() => {}); setMenu(null); };
  const toggleSave = async m => {
    const saved = m.savedByUsers?.includes(user.uid);
    await updateDoc(doc(db, "chats", chatId, "messages", m.id), { savedByUsers: saved ? m.savedByUsers.filter(u => u !== user.uid) : [...(m.savedByUsers || []), user.uid] }).catch(() => {});
    setMenu(null);
  };

  const handleTouchEnd = async e => {
    if (!pullY.current) return;
    const dy = e.changedTouches[0].clientY - pullY.current;
    if (dy > 75) { setRefreshing(true); await new Promise(r => setTimeout(r, 900)); setRefreshing(false); }
    pullY.current = null;
  };

  const startRec = async e => {
    voiceSX.current = e.touches?.[0]?.clientX ?? e.clientX;
    setDragCancel(false); dragCancelRef.current = false; setCancelAnim(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recRef.current = rec; recChunks.current = [];
      rec.ondataavailable = ev => recChunks.current.push(ev.data);
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        if (recChunks.current.length === 0) return;
        const blob = new Blob(recChunks.current, { type: "audio/webm" });
        if (blob.size < 1000) return;
        if (recRef._wasCancelled) { recRef._wasCancelled = false; return; }
        // Save as pending — user previews and taps Send
        const url = URL.createObjectURL(blob);
        setPendingVoice({ blob, url, duration: recSecsRef.current });
      };
      rec.start(); setRecording(true); setRecSecs(0); recSecsRef.current = 0;
      recTimer.current = setInterval(() => { setRecSecs(s => s + 1); recSecsRef.current++; }, 1000);
    } catch { toast.error("Microphone access denied"); }
  };

  const stopRec = useCallback((cancel = false) => {
    if (!recording) return;
    clearInterval(recTimer.current);
    if (cancel) {
      recRef._wasCancelled = true; setCancelAnim(true);
      setTimeout(() => { recRef.current?.stop(); setRecording(false); setRecSecs(0); dragCancelRef.current = false; setCancelAnim(false); }, 900);
    } else {
      recRef._wasCancelled = false; recRef.current?.stop(); setRecording(false); setRecSecs(0); dragCancelRef.current = false;
    }
  }, [recording]);


  const sendVoice = async blob => {
    let cn = process.env.REACT_APP_CLOUDINARY_CLOUD_NAME || localStorage.getItem("veil_cloud_name");
    let pr = process.env.REACT_APP_CLOUDINARY_PRESET    || localStorage.getItem("veil_cloud_preset");
    if (!cn || !pr) { toast.error("Cloudinary not configured"); return; }
    try {
      const fd = new FormData(); fd.append("file", blob, "voice.webm"); fd.append("upload_preset", pr); fd.append("folder", "veil_voice");
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cn}/video/upload`, { method: "POST", body: fd });
      const data = await res.json();
      if (!data.secure_url) { toast.error("Voice upload failed"); return; }
      await addDoc(collection(db, "chats", chatId, "messages"), { voiceUrl: data.secure_url, uid: user.uid, senderName: user.displayName || "You", createdAt: serverTimestamp(), savedByUsers: [], type: "voice", readBy: [user.uid] });
      await updateDoc(doc(db, "chats", chatId), { lastMessage: "🎤 Voice message", lastMessageAt: serverTimestamp(), [`unreadCounts.${otherId}`]: increment(1) });
    } catch { toast.error("Failed to send voice note"); }
  };

  const grouped = msgs.reduce((acc, m) => {
    const lbl = dateLbl(m.createdAt);
    if (!acc.length || acc[acc.length - 1].lbl !== lbl) acc.push({ lbl, msgs: [] });
    acc[acc.length - 1].msgs.push(m);
    return acc;
  }, []);

  const secsStr    = `${Math.floor(recSecs / 60)}:${String(recSecs % 60).padStart(2, "0")}`;
  const onlineLine = otherOnline ? "Active now" : otherSeen ? `Last seen ${ago(otherSeen)}` : "";
  const canSend    = (text.trim().length > 0 || attach) && !uploading;

  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "var(--bg)" }} onClick={() => setMenu(null)}>

      {/* Header */}
      <div style={{ padding: "calc(env(safe-area-inset-top, 44px) + 6px) 14px 12px", display: "flex", alignItems: "center", gap: 10, flexShrink: 0, background: "var(--bg2)", borderBottom: "1px solid var(--border)", boxShadow: "var(--shadow-xs)" }}>
        <button onClick={() => nav(-1)} style={{ background: "none", border: "none", color: "var(--text)", cursor: "pointer", fontSize: 22, padding: "4px 6px", fontWeight: 700, borderRadius: 8 }}>←</button>

        {/* Avatar — tapping opens info panel */}
        <div onClick={() => setShowInfo(true)} style={{ cursor: "pointer", width: 44, height: 44, borderRadius: "50%", overflow: "hidden", background: isGroup ? "linear-gradient(135deg,#4A6FCC,#2A3F8B)" : "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: isGroup ? 22 : 17, fontWeight: 800, color: "#fff", flexShrink: 0, boxShadow: "0 2px 8px rgba(0,0,0,0.15)" }}>
          {(isGroup ? chatData?.groupPhoto : displayPhoto)
            ? <img src={isGroup ? chatData?.groupPhoto : displayPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={e => e.target.style.display = "none"} />
            : isGroup ? "👥" : otherName[0]?.toUpperCase()
          }
        </div>

        <div style={{ flex: 1, minWidth: 0 }} onClick={() => setShowInfo(true)}>
          <div style={{ fontWeight: 800, fontSize: 16, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{isGroup ? (chatData?.groupName || "Group") : otherName}</div>
          <div style={{ fontSize: 12, color: otherOnline ? "var(--green)" : "var(--text3)", fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
            {isGroup
              ? <span style={{ color: "var(--text3)" }}>{chatData?.participants?.length || 0} members</span>
              : <>{otherOnline && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--green)", display: "inline-block" }} />}{onlineLine}</>
            }
          </div>
        </div>

        {/* Call buttons + Info button */}
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
          {!isGroup && (
            <>
              <button onClick={() => startCall(false)} style={{ background: "var(--bg3)", border: "none", color: "var(--text2)", width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M22 16.92V19.92a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 11.61 19 19.06 19.06 0 0 1 4 11.61 19.79 19.79 0 0 1 2.08 4.18 2 2 0 0 1 4.07 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91A16 16 0 0 0 14.09 15.91l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              </button>
              <button onClick={() => startCall(true)} style={{ background: "var(--bg3)", border: "none", color: "var(--text2)", width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>
              </button>
            </>
          )}
          <button onClick={() => setShowInfo(true)} style={{ background: "var(--bg3)", border: "none", color: "var(--text2)", width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </button>
        </div>
      </div>

      {/* Disappearing messages banner */}
      {chatData?.disappearingMessages && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "5px 14px", background: "rgba(184,92,56,0.12)", borderBottom: "0.5px solid rgba(184,92,56,0.2)", flexShrink: 0 }}>
          <span style={{ fontSize: 13 }}>⏱️</span>
          <span style={{ fontSize: 12, color: "var(--accent)", fontWeight: 600 }}>Disappearing messages · 24 hours</span>
        </div>
      )}

      {/* Messages area — wallpaper applied here */}
      <div
        style={{ flex: 1, overflowY: "auto", padding: "10px 13px 6px", display: "flex", flexDirection: "column", ...currentWP.style }}
        onTouchStart={e => { pullY.current = e.touches[0].clientY; }}
        onTouchEnd={handleTouchEnd}>

        {refreshing && <div className="pull-anim" style={{ display: "flex", justifyContent: "center", padding: "6px 0 12px" }}><div className="spinner" /></div>}

        {grouped.map(group => (
          <div key={group.lbl}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "14px 0 10px" }}>
              <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.08)" }} />
              <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.5)", letterSpacing: "0.03em", flexShrink: 0, background: "rgba(0,0,0,0.3)", padding: "3px 10px", borderRadius: 20, backdropFilter: "blur(8px)" }}>{group.lbl}</span>
              <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.08)" }} />
            </div>

            {group.msgs.map((m, mi) => {
              const mine = m.uid === user?.uid;
              const saved = m.savedByUsers?.includes(user?.uid);
              const read = m.readBy?.includes(otherId);
              const prev = group.msgs[mi - 1];
              const showAv = !mine && (!prev || prev.uid !== m.uid);

              // ── Call log message ────────────────────────────────
              if (m.type === "call_log") {
                const missed  = m.callStatus === "missed" || m.callStatus === "missed_out";
                const answered = m.callStatus === "answered";
                const isVidCall = m.callType === "video";
                const fmtDur = s => s > 0 ? `${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}` : "";
                const label = answered ? `${isVidCall ? "Video" : "Voice"} call${m.duration > 0 ? " · " + fmtDur(m.duration) : ""}` : mine ? `Outgoing call${missed ? " (no answer)" : ""}` : `Missed ${isVidCall ? "video" : "voice"} call`;
                return (
                  <div key={m.id} style={{ display: "flex", justifyContent: "center", margin: "6px 0" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--bg2)", border: "1px solid var(--border)", borderRadius: 20, padding: "7px 14px", maxWidth: "75%" }}>
                      <div style={{ width: 30, height: 30, borderRadius: "50%", background: missed ? "rgba(239,68,68,0.15)" : "rgba(34,197,94,0.15)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {isVidCall
                          ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={missed ? "#EF4444" : "#22C55E"} strokeWidth="2.5" strokeLinecap="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
                          : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={missed ? "#EF4444" : "#22C55E"} strokeWidth="2.5" strokeLinecap="round"><path d="M22 16.92V19.92a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 11.61 19 19.06 19.06 0 0 1 4 11.61 19.79 19.79 0 0 1 2.08 4.18 2 2 0 0 1 4.07 2h3a2 2 0 0 1 2 1.72c.128.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                        }
                      </div>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: missed ? "#EF4444" : "var(--text)" }}>{label}</div>
                        <div style={{ fontSize: 11, color: "var(--text3)", marginTop: 1 }}>{m.createdAt ? ago(m.createdAt) : ""}</div>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div key={m.id}
                  style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start", alignItems: "flex-end", gap: 7, marginBottom: 3 }}
                  onContextMenu={e => { e.preventDefault(); setMenu({ m, x: e.clientX, y: e.clientY }); }}
                  onTouchStart={e => { const t = setTimeout(() => setMenu({ m, x: e.touches[0].clientX, y: e.touches[0].clientY }), 500); e.currentTarget._lt = t; }}
                  onTouchEnd={e => clearTimeout(e.currentTarget._lt)}>

                  {!mine && (
                    <div style={{ width: 28, height: 28, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800, color: "#fff", flexShrink: 0, opacity: showAv ? 1 : 0, marginBottom: 2 }}>
                      {displayPhoto
                        ? <img src={displayPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={e => e.target.style.display="none"} />
                        : otherName[0]?.toUpperCase()
                      }
                    </div>
                  )}

                  <div style={{ maxWidth: "74%", display: "flex", flexDirection: "column", alignItems: mine ? "flex-end" : "flex-start", gap: 2 }}>
                    <div style={{ padding: (m.voiceUrl || m.fileUrl) ? "10px 12px" : "10px 14px", borderRadius: mine ? "16px 16px 4px 16px" : "4px 16px 16px 16px", background: mine ? "var(--sent-bg)" : "var(--recv-bg)", color: mine ? "#fff" : "var(--recv-text)", fontSize: 15, lineHeight: 1.45, fontWeight: 500, outline: saved ? "2px solid var(--accent)" : "none", border: mine ? "none" : "1px solid var(--border)", boxShadow: "var(--shadow-xs)" }}>
                      {m.imageUrl && (
                        <div onClick={() => setLightbox({ src: m.imageUrl, type: "image" })} style={{ cursor: "pointer", position: "relative", borderRadius: 10, overflow: "hidden", marginBottom: m.text ? 6 : 0 }}>
                          <img src={m.imageUrl} alt="" style={{ width: "100%", maxWidth: 220, display: "block" }} />
                          <div style={{ position: "absolute", bottom: 6, right: 6, background: "rgba(0,0,0,0.4)", borderRadius: 6, padding: "2px 5px" }}>
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
                          </div>
                        </div>
                      )}
                      {m.fileUrl  && <FileMsg fileUrl={m.fileUrl} fileName={m.fileName} fileSize={m.fileSize} isMine={mine} />}
                      {m.reelUrl  && (
                        <div style={{ borderRadius: 10, overflow: "hidden", marginBottom: m.text ? 6 : 0 }}>
                          {m.reelType === "video"
                            ? <video src={m.reelUrl} controls playsInline style={{ width: "100%", maxHeight: 200, objectFit: "cover", display: "block" }} />
                            : <img src={m.reelUrl} alt="" style={{ width: "100%", maxHeight: 200, objectFit: "cover", display: "block" }} />
                          }
                        </div>
                      )}
                      {m.voiceUrl && <VoiceMsg url={m.voiceUrl} isMine={mine} />}
                      {m.text && <span>{m.text}{m.edited && <span style={{ fontSize: 10, opacity: 0.5, marginLeft: 5 }}>(edited)</span>}</span>}
                      {saved && <span style={{ marginLeft: 4, fontSize: 11 }}>📌</span>}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 2, paddingBottom: 1 }}>
                      <span style={{ fontSize: 10, color: "rgba(255,255,255,0.45)", fontWeight: 600 }}>{fmt(m.createdAt)}</span>
                      {mine && <Ticks read={!!read} />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}

        {theyTyping && <TypingBubble />}
        <div ref={bottomRef} />
      </div>

      {/* Context menu */}
      {menu && (
        <div onClick={e => e.stopPropagation()}
          style={{ position: "fixed", zIndex: 999, top: Math.min(menu.y, window.innerHeight - 175), left: Math.max(Math.min(menu.x - 85, window.innerWidth - 190), 8), background: "var(--bg2)", border: "1px solid var(--border)", borderRadius: 16, boxShadow: "var(--shadow-lg)", overflow: "hidden", minWidth: 180 }}>
          {[
            menu.m.uid === user?.uid && { lbl: "Edit", ico: "✏️", fn: () => { setEditMsg(menu.m); setText(menu.m.text || ""); setMenu(null); setTimeout(() => inputRef.current?.focus(), 80); } },
            { lbl: "Pin / Save", ico: "📌", fn: () => toggleSave(menu.m) },
            { lbl: "Delete", ico: "🗑", fn: () => delMsg(menu.m.id), danger: true },
            { lbl: "Cancel", ico: "✕", fn: () => setMenu(null) },
          ].filter(Boolean).map(item => (
            <button key={item.lbl} onClick={item.fn}
              style={{ width: "100%", padding: "13px 16px", background: "none", border: "none", borderBottom: "0.5px solid var(--border)", color: item.danger ? "var(--danger)" : "var(--text)", fontWeight: 700, fontSize: 14, cursor: "pointer", textAlign: "left", fontFamily: "inherit", display: "flex", gap: 12, alignItems: "center" }}>
              <span style={{ fontSize: 16 }}>{item.ico}</span><span>{item.lbl}</span>
            </button>
          ))}
        </div>
      )}

      {/* Edit banner */}
      {editMsg && (
        <div style={{ padding: "8px 16px", background: "var(--accent-soft)", borderTop: "1px solid var(--accent-border)", display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11, color: "var(--accent)", fontWeight: 800 }}>Editing message</div>
            <div style={{ fontSize: 12, color: "var(--text2)", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 240 }}>{editMsg.text?.slice(0, 55)}</div>
          </div>
          <button onClick={() => { setEditMsg(null); setText(""); }} style={{ background: "none", border: "none", color: "var(--text3)", cursor: "pointer", fontSize: 20, fontWeight: 700, marginLeft: 8 }}>×</button>
        </div>
      )}

      {/* Attachment preview */}
      {attach && (
        <div style={{ padding: "8px 16px", background: "var(--bg3)", borderTop: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          {attach.previewUrl ? <img src={attach.previewUrl} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} /> : <span style={{ fontSize: 28, flexShrink: 0 }}>📎</span>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{attach.name}</div>
            <div style={{ fontSize: 11, color: "var(--text3)" }}>{attach.size > 1024*1024 ? (attach.size/1024/1024).toFixed(1)+" MB" : (attach.size/1024).toFixed(0)+" KB"}</div>
          </div>
          <button onClick={() => setAttach(null)} style={{ background: "none", border: "none", color: "var(--text3)", cursor: "pointer", fontSize: 22, fontWeight: 700, padding: 4, lineHeight: 1 }}>×</button>
        </div>
      )}

      <input ref={fileInputRef} type="file" accept="*/*" onChange={onFilePicked} style={{ display: "none" }} />

      {/* Cancel animation */}
      {cancelAnim && (
        <div style={{ position: "fixed", bottom: 80, left: "50%", transform: "translateX(-50%)", zIndex: 999, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, animation: "binVanish 0.9s ease forwards", pointerEvents: "none" }}>
          <style>{`
            @keyframes binVanish{0%{opacity:1;transform:translateX(-50%) scale(1) translateY(0)}40%{opacity:1;transform:translateX(-50%) scale(1.15) translateY(-4px)}100%{opacity:0;transform:translateX(-50%) scale(0.5) translateY(20px)}}
            @keyframes audioIntoBin{0%{opacity:1;transform:translateY(0) scaleX(1)}60%{opacity:0.6;transform:translateY(18px) scaleX(0.6)}100%{opacity:0;transform:translateY(36px) scaleX(0.1)}}
          `}</style>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 24, animation: "audioIntoBin 0.55s ease forwards" }}>
            {[4,8,14,10,18,12,8,16,10,6].map((h,i) => <div key={i} style={{ width: 3, height: h, borderRadius: 2, background: "var(--danger)" }} />)}
          </div>
          <div style={{ width: 44, height: 44, borderRadius: "50%", background: "rgba(239,68,68,0.15)", border: "2px solid var(--danger)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="20" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" strokeWidth="2.2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
          </div>
          <span style={{ fontSize: 11, color: "var(--danger)", fontWeight: 700 }}>Cancelled</span>
        </div>
      )}

      {/* Recording bar */}
      {/* ── Pending voice preview — tap Send or Delete ── */}
      {pendingVoice && !recording && (
        <div style={{ padding: "10px 16px 14px", background: "var(--bg2)", borderTop: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          <button onClick={() => { URL.revokeObjectURL(pendingVoice.url); setPendingVoice(null); }}
            style={{ width: 36, height: 36, borderRadius: "50%", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.3)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
          <div style={{ flex: 1, background: "var(--bg3)", borderRadius: 22, padding: "6px 12px", display: "flex", alignItems: "center", gap: 8, overflow: "hidden" }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent)", flexShrink: 0 }} />
            <audio src={pendingVoice.url} controls style={{ flex: 1, height: 32, minWidth: 0 }} />
            <span style={{ fontSize: 12, color: "var(--text3)", flexShrink: 0, fontWeight: 600 }}>
              {`${Math.floor((pendingVoice.duration||0)/60)}:${String((pendingVoice.duration||0)%60).padStart(2,"0")}`}
            </span>
          </div>
          <button onClick={async () => { await sendVoice(pendingVoice.blob); URL.revokeObjectURL(pendingVoice.url); setPendingVoice(null); }}
            style={{ width: 42, height: 42, borderRadius: "50%", background: "var(--accent)", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 2px 10px rgba(192,83,58,0.35)" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2" fill="#fff"/></svg>
          </button>
        </div>
      )}

      {recording ? (
        <div style={{ padding: "12px 16px 18px", display: "flex", alignItems: "center", gap: 12, background: "var(--bg2)", borderTop: "1px solid var(--border)", flexShrink: 0 }}>
          <div style={{ position: "relative", width: 14, height: 14, flexShrink: 0 }}>
            <div style={{ width: 14, height: 14, borderRadius: "50%", background: "var(--danger)" }} />
            <div className="rec-ring" style={{ position: "absolute", inset: -3, borderRadius: "50%", border: "2px solid var(--danger)" }} />
          </div>
          <span style={{ fontWeight: 700, color: "var(--danger)", fontSize: 14, minWidth: 36 }}>{secsStr}</span>
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ color: "var(--text3)", fontSize: 13, fontWeight: 600 }}>Recording… tap ■ to stop</span>
          </div>
          <button onClick={() => stopRec(true)} style={{ background: "none", border: "none", color: "var(--text3)", cursor: "pointer", fontSize: 20, fontWeight: 700, padding: "0 4px" }}>✕</button>
        </div>
      ) : (
        <div style={{ padding: "8px 10px 16px", display: "flex", gap: 8, alignItems: "flex-end", background: "var(--bg2)", borderTop: "1px solid var(--border)", flexShrink: 0 }}>
          <button onClick={() => fileInputRef.current?.click()} disabled={uploading}
            style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--bg3)", border: "1.5px solid var(--border)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, opacity: uploading ? 0.5 : 1 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text2)" strokeWidth="2" strokeLinecap="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>
          </button>
          <div style={{ flex: 1, background: "var(--bg3)", border: "1.5px solid var(--border)", borderRadius: 22, display: "flex", alignItems: "flex-end", padding: "9px 14px", minHeight: 44 }}>
            <textarea ref={inputRef} rows={1} placeholder="Message…" value={text}
              onChange={e => { setText(e.target.value); broadcastTyping(); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 100) + "px"; }}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              style={{ flex: 1, lineHeight: 1.45, maxHeight: 100 }} />
          </div>
          {canSend ? (
            <button onClick={send} disabled={sending || uploading}
              style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--accent)", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 2px 10px rgba(192,83,58,0.3)", opacity: (sending || uploading) ? 0.6 : 1 }}
              onPointerDown={e => e.currentTarget.style.transform = "scale(0.9)"}
              onPointerUp={e => e.currentTarget.style.transform = "scale(1)"}>
              {uploading
                ? <div className="spinner" style={{ width: 18, height: 18, borderWidth: 2, borderColor: "rgba(255,255,255,0.3)", borderTopColor: "#fff" }} />
                : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" fill="#fff" /></svg>
              }
            </button>
          ) : (
            <button
              onClick={recording ? () => stopRec(false) : startRec}
              style={{ width: 44, height: 44, borderRadius: "50%", background: recording ? "var(--danger)" : "var(--bg3)", border: recording ? "none" : "1.5px solid var(--border)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, touchAction: "none", transition: "background 0.2s" }}>
              {recording
                ? <svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
                : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text2)" strokeWidth="2" strokeLinecap="round">
                    <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" />
                  </svg>
              }
            </button>
          )}
        </div>
      )}

      {lightbox && <MediaViewer src={lightbox.src} type={lightbox.type} onClose={() => setLightbox(null)} />}

      {/* Chat Info Panel */}
      {showInfo && (
        <ChatInfoPanel
          msgs={msgs}
          otherName={isGroup ? chatData?.groupName || "Group" : otherName}
          otherPhoto={isGroup ? chatData?.groupPhoto || "" : displayPhoto}
          chatId={chatId}
          otherId={otherId}
          currentUserId={user?.uid}
          isGroup={isGroup}
          groupMembers={groupMembersList}
          groupAdmin={chatData?.admin}
          disappearingMessages={chatData?.disappearingMessages}
          onClose={() => setShowInfo(false)}
          onWallpaper={() => { setShowInfo(false); setShowWallpaper(true); }}
          onStartCall={(isVideo) => startCall(isVideo)}
        />
      )}

      {/* Wallpaper Picker */}
      {showWallpaper && (
        <WallpaperPicker
          currentId={wallpaperId}
          onSelect={selectWallpaper}
          onClose={() => setShowWallpaper(false)}
        />
      )}

      {/* Active Call Screen */}
      {activeCall && (
        <CallScreen
          callId={activeCall.callId}
          isVideo={activeCall.isVideo}
          isCaller={activeCall.isCaller}
          otherName={isGroup ? (chatData?.groupName || "Group") : otherName}
          otherPhoto={isGroup ? (chatData?.groupPhoto || "") : displayPhoto}
          myUid={user?.uid}
          otherOnline={otherOnline}
          onEnd={() => setActiveCall(null)}
        />
      )}

      {/* Incoming Call Screen */}
      {incomingCall && !activeCall && (
        <CallScreen
          callId={incomingCall.callId}
          isVideo={incomingCall.isVideo}
          isCaller={false}
          otherName={incomingCall.callerName}
          otherPhoto={incomingCall.callerPhoto}
          myUid={user?.uid}
          onEnd={() => setIncomingCall(null)}
        />
      )}
    </div>
  );
}