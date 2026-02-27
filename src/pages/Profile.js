import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  doc, getDoc, updateDoc, setDoc, serverTimestamp, collection, query, where,
  onSnapshot, deleteDoc, getDocs, writeBatch
} from "firebase/firestore";
import { updateProfile, deleteUser, EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

const MASTER_USERNAME = "veil_app";

// ── Shared Cloudinary upload ──────────────────────────────
// ── Compress image before uploading (fixes timeout on large photos) ──
async function compressImage(file, maxW = 1080, quality = 0.82) {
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

async function uploadFile(file, onProgress = () => {}) {
  let cloudName = process.env.REACT_APP_CLOUDINARY_CLOUD_NAME
    || localStorage.getItem("veil_cloud_name");
  if (!cloudName || cloudName === "YOUR_CLOUD_NAME") {
    cloudName = window.prompt("One-time setup: Enter your Cloudinary Cloud Name\n(Find it at cloudinary.com → Dashboard, top-left)");
    if (!cloudName) throw new Error("No cloud name");
    localStorage.setItem("veil_cloud_name", cloudName.trim());
    cloudName = cloudName.trim();
  }
  let preset = process.env.REACT_APP_CLOUDINARY_PRESET
    || localStorage.getItem("veil_cloud_preset");
  if (!preset) {
    preset = window.prompt("One-time setup: Enter your Cloudinary unsigned upload preset name");
    if (!preset) throw new Error("No preset");
    localStorage.setItem("veil_cloud_preset", preset.trim());
    preset = preset.trim();
  }

  // Compress before upload — prevents timeout on large phone photos
  const compressed = file.type.startsWith("image") ? await compressImage(file) : file;

  const formData = new FormData();
  formData.append("file", compressed);
  formData.append("upload_preset", preset);
  formData.append("folder", "veil_profiles");

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    // 60 second timeout
    xhr.timeout = 60000;
    xhr.ontimeout = () => reject(new Error("Upload timed out — check your internet and try again"));
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100)); };
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText);
        if (r.secure_url) resolve(r.secure_url);
        else {
          if (r.error?.message?.toLowerCase().includes("preset")) localStorage.removeItem("veil_cloud_preset");
          reject(new Error(r.error?.message || "Upload failed"));
        }
      } catch { reject(new Error("Bad response from server")); }
    };
    xhr.onerror = () => reject(new Error("Network error — check your connection"));
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`);
    xhr.send(formData);
  });
}

// ── Master Welcome Flash Screen ───────────────────────────
function MasterFlash({ onDone }) {
  const [phase, setPhase]   = useState(0);
  const [lines, setLines]   = useState([]);
  const [progress, setProgress] = useState(0);
  const linesRef  = useRef([]);
  const sessionId = useRef(Math.random().toString(36).slice(2,10).toUpperCase());

  // Boot sequence lines with timestamps
  const BOOT_LINES = [
    { t: 100,  txt: "VEIL_OS v5.0 — Initialising secure environment",  ok: true  },
    { t: 320,  txt: "Verifying kernel signature ...................... OK",  ok: true  },
    { t: 520,  txt: "Mounting encrypted filesystem ................... OK",  ok: true  },
    { t: 700,  txt: "Establishing TLS 1.3 tunnel ..................... OK",  ok: true  },
    { t: 880,  txt: "Loading admin privilege modules ................. OK",  ok: true  },
    { t: 1060, txt: "Authenticating master credentials ............... OK",  ok: true  },
    { t: 1240, txt: "Scanning for intrusion attempts ................. NONE", ok: true  },
    { t: 1420, txt: "Decrypting admin keychain ....................... OK",  ok: true  },
    { t: 1600, txt: "Activating system control surfaces .............. OK",  ok: true  },
    { t: 1800, txt: "",                                                       ok: false },
    { t: 1900, txt: "ACCESS GRANTED",                                         ok: false },
  ];

  useEffect(() => {
    // ── Cinematic sound: three-layer orchestral boot ──
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const t   = ctx.currentTime;

      // Layer 1: Deep sub-bass power-on rumble
      const sub  = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(25, t);
      sub.frequency.linearRampToValueAtTime(52, t + 0.8);
      subG.gain.setValueAtTime(0, t);
      subG.gain.linearRampToValueAtTime(0.5, t + 0.4);
      subG.gain.setValueAtTime(0.5, t + 2.2);
      subG.gain.exponentialRampToValueAtTime(0.001, t + 4.0);
      sub.connect(subG); subG.connect(ctx.destination);
      sub.start(t); sub.stop(t + 4.2);

      // Layer 2: Encrypted data sweep — fast ascending whir
      const sweep  = ctx.createOscillator();
      const sweepG = ctx.createGain();
      const sweepF = ctx.createBiquadFilter();
      sweepF.type = "bandpass"; sweepF.frequency.value = 1200; sweepF.Q.value = 1.2;
      sweep.type = "sawtooth";
      sweep.frequency.setValueAtTime(80, t + 0.05);
      sweep.frequency.exponentialRampToValueAtTime(3600, t + 0.55);
      sweepG.gain.setValueAtTime(0, t + 0.05);
      sweepG.gain.linearRampToValueAtTime(0.055, t + 0.15);
      sweepG.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      sweep.connect(sweepF); sweepF.connect(sweepG); sweepG.connect(ctx.destination);
      sweep.start(t + 0.05); sweep.stop(t + 0.65);

      // Layer 3: Cinematic minor-to-major chord resolution
      // Am → F → C (dark, tense, then resolved)
      [
        [110.0, t + 0.5,  0.30, 3.0],   // A2 — bass note
        [220.0, t + 0.55, 0.22, 2.8],   // A3
        [261.6, t + 0.6,  0.18, 2.6],   // C4
        [329.6, t + 1.3,  0.20, 2.2],   // E4 — tension chord
        [349.2, t + 1.35, 0.16, 2.0],   // F4
        [523.3, t + 2.05, 0.18, 1.8],   // C5 — resolution
        [659.3, t + 2.10, 0.12, 1.6],   // E5
        [783.9, t + 2.15, 0.08, 1.4],   // G5 — major sparkle
      ].forEach(([freq, start, gain, dur]) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "triangle";
        o.frequency.value = freq;
        o.detune.value = (Math.random() - 0.5) * 3;
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(gain, start + 0.07);
        g.gain.exponentialRampToValueAtTime(0.001, start + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(start); o.stop(start + dur + 0.1);
      });

      // Layer 4: Sharp confirmation double-click at ACCESS GRANTED
      [[0, 1800], [1, 60]].forEach(([i, fq]) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = "square"; o.frequency.value = 1800 - i * fq;
        g.gain.setValueAtTime(0.14, t + 1.92 + i * 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.96 + i * 0.08);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + 1.92 + i * 0.08); o.stop(t + 2.0 + i * 0.08);
      });
    } catch { /* silent fallback */ }

    // Boot lines
    const timers = BOOT_LINES.map(({ t, txt }) =>
      setTimeout(() => {
        linesRef.current = [...linesRef.current, txt];
        setLines([...linesRef.current]);
      }, t)
    );

    // Progress bar animation
    const progSteps = [
      [0,   5],  [200, 18], [400, 32], [600, 47],
      [800, 62], [1000,74], [1200,85], [1600,95], [1900,100],
    ];
    const progTimers = progSteps.map(([t, v]) => setTimeout(() => setProgress(v), t));

    // Phases: 0=dark 1=terminal 2=identity block 3=status 4=fade
    const p1 = setTimeout(() => setPhase(1), 60);
    const p2 = setTimeout(() => setPhase(2), 1900);
    const p3 = setTimeout(() => setPhase(3), 2400);
    const p4 = setTimeout(() => setPhase(4), 4400);
    const p5 = setTimeout(onDone, 5200);

    return () => {
      [...timers, ...progTimers, p1, p2, p3, p4, p5].forEach(clearTimeout);
    };
  }, [onDone]); // eslint-disable-line

  const G     = "#00FF41";   // terminal green
  const DG    = "#003B0F";   // dark green border
  const GOLD  = "#FFB700";   // amber gold for ACCESS GRANTED
  const BG    = "#050D06";   // near-black green tint

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9999,
      background: BG,
      fontFamily: "'Courier New', Courier, monospace",
      overflow: "hidden",
      opacity: phase >= 4 ? 0 : 1,
      transition: phase >= 4 ? "opacity 0.9s cubic-bezier(0.4,0,1,1)" : "none",
    }}>
      <style>{`
        @keyframes mf-blink  { 0%,100%{opacity:1} 50%{opacity:0} }
        @keyframes mf-scan   { 0%{top:-4px} 100%{top:100%} }
        @keyframes mf-slidein{ from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
        @keyframes mf-glow   { 0%,100%{text-shadow:0 0 8px ${G},0 0 20px ${G}40} 50%{text-shadow:0 0 16px ${G},0 0 40px ${G}60} }
        @keyframes mf-pulse  { 0%,100%{opacity:0.5} 50%{opacity:1} }
        @keyframes mf-spin   { to{transform:rotate(360deg)} }
      `}</style>

      {/* Static horizontal scanlines */}
      <div style={{
        position: "absolute", inset: 0, pointerEvents: "none", zIndex: 5,
        backgroundImage: "repeating-linear-gradient(0deg,transparent,transparent 3px,rgba(0,0,0,0.13) 3px,rgba(0,0,0,0.13) 4px)",
      }}/>

      {/* Moving scan beam */}
      <div style={{
        position: "absolute", left: 0, right: 0, height: 3, zIndex: 6, pointerEvents: "none",
        background: `linear-gradient(90deg,transparent,${G}60,transparent)`,
        animation: "mf-scan 3.2s linear infinite",
      }}/>

      {/* Vignette */}
      <div style={{
        position: "absolute", inset: 0, pointerEvents: "none", zIndex: 4,
        background: "radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,0.72) 100%)",
      }}/>

      {/* Main terminal panel */}
      <div style={{
        position: "absolute", inset: 0,
        display: "flex", flexDirection: "column",
        padding: "48px 22px 28px",
        zIndex: 7,
        opacity: phase >= 1 ? 1 : 0,
        transition: "opacity 0.4s",
      }}>

        {/* ── Top chrome bar ── */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 24 }}>
          {["#FF5F57","#FFBD2E","#28C840"].map((c, i) => (
            <div key={i} style={{ width: 10, height: 10, borderRadius: "50%", background: c, boxShadow: `0 0 6px ${c}80` }}/>
          ))}
          <div style={{ flex: 1, marginLeft: 8 }}>
            <span style={{ fontSize: 10, color: `${G}80`, letterSpacing: "0.18em" }}>
              VEIL_SECURE_TERMINAL — ROOT@MASTER — TLS 1.3
            </span>
          </div>
          {/* Live blinking cursor dot */}
          <div style={{ width: 7, height: 7, borderRadius: "50%", background: G, animation: "mf-pulse 1.1s ease-in-out infinite", boxShadow: `0 0 8px ${G}` }}/>
        </div>

        {/* ── Boot log ── */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-start", gap: 0 }}>
          {lines.map((line, i) => {
            const isGrant = line === "ACCESS GRANTED";
            const isEmpty = line === "";
            const isLast  = i === lines.length - 1;
            return (
              <div key={i} style={{
                display: "flex", alignItems: "baseline", gap: 8,
                minHeight: isEmpty ? 12 : undefined,
                animation: "mf-slidein 0.18s ease forwards",
              }}>
                {!isEmpty && !isGrant && (
                  <span style={{ fontSize: 10, color: `${G}40`, flexShrink: 0 }}>$</span>
                )}
                <span style={{
                  fontSize: isGrant ? 15 : 11,
                  fontWeight: isGrant ? 800 : 400,
                  letterSpacing: isGrant ? "0.12em" : "0.02em",
                  color: isGrant ? GOLD : G,
                  lineHeight: isEmpty ? 1 : 1.8,
                  textShadow: isGrant
                    ? `0 0 14px ${GOLD}, 0 0 28px ${GOLD}60`
                    : `0 0 5px ${G}60`,
                  animation: isGrant ? "mf-glow 1.6s ease-in-out infinite" : "none",
                }}>
                  {line}
                  {isLast && phase < 2 && (
                    <span style={{
                      display: "inline-block", width: 7, height: "0.85em",
                      background: G, marginLeft: 4, verticalAlign: "text-bottom",
                      animation: "mf-blink 0.7s step-end infinite",
                    }}/>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {/* ── Progress bar ── */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
            <span style={{ fontSize: 9, color: `${G}50`, letterSpacing: "0.14em" }}>LOADING SYSTEM</span>
            <span style={{ fontSize: 9, color: `${G}70`, letterSpacing: "0.1em" }}>{progress}%</span>
          </div>
          <div style={{ height: 2, background: DG, borderRadius: 1, overflow: "hidden" }}>
            <div style={{
              height: "100%", background: G, borderRadius: 1,
              width: `${progress}%`,
              transition: "width 0.22s cubic-bezier(0.4,0,0.2,1)",
              boxShadow: `0 0 8px ${G}`,
            }}/>
          </div>
        </div>

        {/* ── Identity card — slides in at phase 2 ── */}
        <div style={{
          border: `1px solid ${DG}`,
          borderLeft: `3px solid ${G}`,
          background: `rgba(0,255,65,0.025)`,
          borderRadius: 4,
          padding: "18px 18px 16px",
          marginBottom: 14,
          opacity: phase >= 2 ? 1 : 0,
          transform: phase >= 2 ? "translateY(0)" : "translateY(12px)",
          transition: "opacity 0.55s ease, transform 0.55s cubic-bezier(0.34,1.2,0.64,1)",
        }}>
          <div style={{ fontSize: 9, color: `${G}45`, letterSpacing: "0.2em", marginBottom: 10, textTransform: "uppercase" }}>
            Authenticated Session
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
            {/* Avatar hex */}
            <div style={{
              width: 40, height: 40, flexShrink: 0,
              border: `1.5px solid ${G}50`,
              borderRadius: 8,
              display: "flex", alignItems: "center", justifyContent: "center",
              background: `rgba(0,255,65,0.06)`,
            }}>
              <svg width="22" height="22" viewBox="0 0 100 100" fill="none">
                <ellipse cx="50" cy="50" rx="30" ry="17" stroke={G} strokeWidth="6"/>
                <circle  cx="50" cy="50" r="11"  fill={G} opacity="0.9"/>
                <circle  cx="50" cy="50" r="5"   fill={BG}/>
              </svg>
            </div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 700, color: "#fff", letterSpacing: "-0.3px", lineHeight: 1 }}>
                Master Speed
              </div>
              <div style={{ fontSize: 10, color: G, opacity: 0.65, letterSpacing: "0.1em", marginTop: 4 }}>
                @veil_app · ROOT · FULL SYSTEM CONTROL
              </div>
            </div>
          </div>
          {/* Privilege pills */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
            {["ROOT", "ADMIN", "READ_ALL", "WRITE_ALL", "BAN_USERS"].map(p => (
              <span key={p} style={{
                fontSize: 8, fontWeight: 700, letterSpacing: "0.1em",
                padding: "3px 7px", borderRadius: 3,
                border: `1px solid ${G}35`,
                color: `${G}80`,
                background: `rgba(0,255,65,0.05)`,
              }}>{p}</span>
            ))}
          </div>
        </div>

        {/* ── Status footer ── */}
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          opacity: phase >= 3 ? 1 : 0,
          transition: "opacity 0.5s ease 0.15s",
        }}>
          <span style={{ fontSize: 8, color: `${G}30`, letterSpacing: "0.14em" }}>
            SID:{sessionId.current}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 5, height: 5, borderRadius: "50%", background: G, boxShadow: `0 0 6px ${G}` }}/>
            <span style={{ fontSize: 8, color: `${G}70`, letterSpacing: "0.14em" }}>HTTPS · SECURE</span>
          </div>
        </div>

      </div>
    </div>
  );
}

// ── Welcome Speed Screen ─────────────────────────────────
function WelcomeSpeedScreen({ onDone }) {
  const [phase, setPhase] = useState(0); // 0=dark 1=particles 2=text 3=glow 4=fade
  const canvasRef = useRef(null);
  const rafRef    = useRef(null);

  // WebAudio "Welcome Speed" speech-like synthesis
  useEffect(() => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const t   = ctx.currentTime;

      // Deep cinematic impact boom
      const boom = ctx.createOscillator();
      const boomG = ctx.createGain();
      boom.type = "sine";
      boom.frequency.setValueAtTime(55, t);
      boom.frequency.linearRampToValueAtTime(28, t + 1.2);
      boomG.gain.setValueAtTime(0, t);
      boomG.gain.linearRampToValueAtTime(0.8, t + 0.05);
      boomG.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
      boom.connect(boomG); boomG.connect(ctx.destination);
      boom.start(t); boom.stop(t + 2.0);

      // Sparkle shimmer rising
      for (let i = 0; i < 6; i++) {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = "triangle";
        o.frequency.value = 440 * Math.pow(2, i / 6);
        const st = t + 0.3 + i * 0.09;
        g.gain.setValueAtTime(0, st);
        g.gain.linearRampToValueAtTime(0.07, st + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.9);
        o.connect(g); g.connect(ctx.destination);
        o.start(st); o.stop(st + 1.0);
      }

      // "WELCOME" chord — majestic major
      [[196.0, 0.7, 0.22],[261.6, 0.72, 0.18],[329.6, 0.74, 0.20],[392.0, 0.76, 0.15],[523.3, 0.78, 0.12]].forEach(([f, st, gn]) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = "triangle"; o.frequency.value = f;
        g.gain.setValueAtTime(0, t + st);
        g.gain.linearRampToValueAtTime(gn, t + st + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, t + st + 2.8);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + st); o.stop(t + st + 3.0);
      });

      // "SPEED" — higher, brighter resolution chord
      [[392.0, 1.6, 0.18],[493.9, 1.62, 0.16],[587.3, 1.64, 0.20],[783.9, 1.66, 0.14],[1046.5, 1.7, 0.08]].forEach(([f, st, gn]) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = "triangle"; o.frequency.value = f;
        g.gain.setValueAtTime(0, t + st);
        g.gain.linearRampToValueAtTime(gn, t + st + 0.06);
        g.gain.exponentialRampToValueAtTime(0.001, t + st + 2.5);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + st); o.stop(t + st + 2.8);
      });

      // Final triumphant single high ping
      const ping = ctx.createOscillator(); const pingG = ctx.createGain();
      ping.type = "sine"; ping.frequency.value = 1760;
      pingG.gain.setValueAtTime(0, t + 2.5);
      pingG.gain.linearRampToValueAtTime(0.18, t + 2.52);
      pingG.gain.exponentialRampToValueAtTime(0.001, t + 3.4);
      ping.connect(pingG); pingG.connect(ctx.destination);
      ping.start(t + 2.5); ping.stop(t + 3.5);

    } catch {}

    // Phase timeline
    const t0 = setTimeout(() => setPhase(1), 50);
    const t1 = setTimeout(() => setPhase(2), 500);
    const t2 = setTimeout(() => setPhase(3), 1200);
    const t3 = setTimeout(() => setPhase(4), 3800);
    const t4 = setTimeout(onDone, 4800);
    return () => [t0,t1,t2,t3,t4].forEach(clearTimeout);
  }, [onDone]);

  // WebGL particle burst canvas
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width  = canvas.offsetWidth  * dpr;
    canvas.height = canvas.offsetHeight * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    const W = canvas.offsetWidth, H = canvas.offsetHeight;
    const cx = W / 2, cy = H / 2;

    // Particle system
    const particles = Array.from({ length: 180 }, (_, i) => {
      const angle  = (i / 180) * Math.PI * 2;
      const speed  = 1.5 + Math.random() * 4.5;
      const size   = 1.5 + Math.random() * 3.5;
      const hue    = 20 + Math.random() * 40; // orange-gold range
      return { x: cx, y: cy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size, hue, life: 1, decay: 0.008 + Math.random() * 0.012 };
    });

    // Stardust ring particles
    const ring = Array.from({ length: 60 }, (_, i) => {
      const angle = (i / 60) * Math.PI * 2;
      const r = 80 + Math.random() * 40;
      const hue = 20 + Math.random() * 40;
      return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8, size: 1 + Math.random() * 2, hue, life: 1, decay: 0.004 + Math.random() * 0.008 };
    });

    let frame = 0;
    const animate = () => {
      rafRef.current = requestAnimationFrame(animate);
      ctx.fillStyle = "rgba(5,2,10,0.18)";
      ctx.fillRect(0, 0, W, H);

      frame++;
      [...particles, ...ring].forEach(p => {
        if (p.life <= 0) return;
        p.x += p.vx; p.y += p.vy;
        p.vx *= 0.985; p.vy *= 0.985;
        p.life -= p.decay;

        const alpha = Math.max(0, p.life);
        ctx.beginPath();
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2);
        grad.addColorStop(0, `hsla(${p.hue}, 100%, 80%, ${alpha})`);
        grad.addColorStop(1, `hsla(${p.hue}, 100%, 60%, 0)`);
        ctx.fillStyle = grad;
        ctx.arc(p.x, p.y, p.size * 2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Pulsing central orb
      const orbR = 60 + Math.sin(frame * 0.04) * 12;
      const orbGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, orbR);
      orbGrad.addColorStop(0, "rgba(255,180,50,0.55)");
      orbGrad.addColorStop(0.5, "rgba(220,100,20,0.2)");
      orbGrad.addColorStop(1, "rgba(180,60,0,0)");
      ctx.fillStyle = orbGrad;
      ctx.beginPath(); ctx.arc(cx, cy, orbR, 0, Math.PI * 2); ctx.fill();

      // Light rays
      for (let r = 0; r < 8; r++) {
        const a = (r / 8) * Math.PI * 2 + frame * 0.006;
        const len = 120 + Math.sin(frame * 0.03 + r) * 40;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.strokeStyle = `rgba(255,180,50,${0.04 + Math.sin(frame * 0.02 + r) * 0.02})`;
        ctx.lineWidth = 6;
        ctx.stroke();
      }
    };
    animate();
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const GOLD = "#FFB700";
  const textVisible = phase >= 2;
  const glowing = phase >= 3;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "#05020A", overflow: "hidden", opacity: phase >= 4 ? 0 : 1, transition: phase >= 4 ? "opacity 1s ease" : "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <style>{`
        @keyframes ws-float { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-8px)} }
        @keyframes ws-glow  { 0%,100%{text-shadow:0 0 30px #FFB70088,0 0 80px #FF8C0055} 50%{text-shadow:0 0 60px #FFB700CC,0 0 120px #FF8C0099,0 0 200px #FF6B0044} }
        @keyframes ws-pulse { 0%,100%{opacity:0.7} 50%{opacity:1} }
        @keyframes ws-in    { from{opacity:0;transform:translateY(30px) scale(0.9)} to{opacity:1;transform:translateY(0) scale(1)} }
        @keyframes ws-sub   { from{opacity:0;transform:translateY(16px)} to{opacity:0.7;transform:translateY(0)} }
        @keyframes ws-line  { from{width:0} to{width:120px} }
      `}</style>

      {/* Particle canvas */}
      <canvas ref={canvasRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: phase >= 1 ? 1 : 0, transition: "opacity 0.5s" }} />

      {/* Radial vignette */}
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at center, transparent 20%, rgba(5,2,10,0.7) 100%)", pointerEvents: "none" }} />

      {/* Central text block */}
      <div style={{ position: "relative", zIndex: 10, textAlign: "center", opacity: textVisible ? 1 : 0, transition: "opacity 0.6s ease", fontFamily: "'Georgia', serif" }}>

        {/* Crown / badge */}
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 18, animation: textVisible ? "ws-float 3s ease-in-out infinite" : "none" }}>
          <div style={{ width: 72, height: 72, borderRadius: "50%", background: "radial-gradient(circle, #FFB700 0%, #FF6B00 60%, #3A1500 100%)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: glowing ? "0 0 40px #FFB70099, 0 0 80px #FF8C0055" : "0 0 20px #FFB70055", transition: "box-shadow 1s" }}>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
              <path d="M3 17L6 8L12 14L18 8L21 17H3Z" fill="#FFD700" opacity="0.9" />
              <path d="M3 17H21V19H3V17Z" fill="#FFB700" />
              <circle cx="12" cy="6" r="2" fill="#FFD700" />
              <circle cx="3" cy="8" r="1.5" fill="#FFD700" />
              <circle cx="21" cy="8" r="1.5" fill="#FFD700" />
            </svg>
          </div>
        </div>

        {/* WELCOME */}
        <div style={{ fontSize: 15, fontWeight: 400, letterSpacing: "0.45em", color: "rgba(255,183,0,0.6)", textTransform: "uppercase", marginBottom: 6, animation: textVisible ? "ws-sub 0.8s 0.1s both" : "none" }}>
          WELCOME
        </div>

        {/* SPEED */}
        <div style={{ fontSize: 68, fontWeight: 900, letterSpacing: "-2px", color: GOLD, lineHeight: 1, fontFamily: "'Georgia', serif", animation: textVisible ? (glowing ? "ws-in 0.6s both, ws-glow 2.5s 1s ease-in-out infinite" : "ws-in 0.6s both") : "none" }}>
          SPEED
        </div>

        {/* Decorative line */}
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 12, margin: "18px auto" }}>
          <div style={{ height: 1, background: `linear-gradient(90deg, transparent, ${GOLD})`, animation: textVisible ? "ws-line 0.8s 0.4s both" : "none", width: textVisible ? 120 : 0 }} />
          <div style={{ width: 6, height: 6, borderRadius: "50%", background: GOLD, boxShadow: `0 0 8px ${GOLD}` }} />
          <div style={{ height: 1, background: `linear-gradient(90deg, ${GOLD}, transparent)`, animation: textVisible ? "ws-line 0.8s 0.4s both" : "none", width: textVisible ? 120 : 0 }} />
        </div>

        {/* Subtitle */}
        <div style={{ fontSize: 12, letterSpacing: "0.3em", color: "rgba(255,183,0,0.45)", textTransform: "uppercase", animation: textVisible ? "ws-sub 0.8s 0.6s both" : "none" }}>
          Master Control · Full Access
        </div>

        {/* Animated dots */}
        <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 28 }}>
          {[0,1,2].map(i => (
            <div key={i} style={{ width: 6, height: 6, borderRadius: "50%", background: GOLD, opacity: 0.4, animation: textVisible ? `ws-pulse 1.4s ${i * 0.2}s ease-in-out infinite` : "none" }} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Master Password Gate ──────────────────────────────────
function MasterGate() {
  const [unlocked, setUnlocked] = useState(() => sessionStorage.getItem("master_unlocked") === "1");
  const [welcomed, setWelcomed] = useState(() => sessionStorage.getItem("master_welcomed") === "1");
  const [pins, setPins]   = useState(["", "", "", ""]);
  const [error, setError] = useState(false);
  const [shaking, setShaking] = useState(false);
  const inputRefs = [useRef(), useRef(), useRef(), useRef()];

  const handlePin = (i, val) => {
    if (!/^[0-9]?$/.test(val)) return;
    const next = [...pins]; next[i] = val;
    setPins(next);
    setError(false);
    if (val && i < 3) inputRefs[i + 1].current?.focus();
    if (next.every(p => p !== "") && next.join("") !== "") {
      const code = next.join("");
      setTimeout(() => {
        if (code === "0000") {
          sessionStorage.setItem("master_unlocked", "1");
          setUnlocked(true);
        } else {
          setError(true); setShaking(true);
          setTimeout(() => { setPins(["","","",""]); setShaking(false); inputRefs[0].current?.focus(); }, 650);
        }
      }, 180);
    }
  };

  const handleKeyDown = (i, e) => {
    if (e.key === "Backspace" && !pins[i] && i > 0) {
      inputRefs[i - 1].current?.focus();
    }
  };

  // Already unlocked + welcomed → show admin
  if (unlocked && welcomed) return <AdminPanel />;

  // Unlocked but welcome not yet shown
  if (unlocked && !welcomed) {
    const handleWelcomeDone = () => {
      sessionStorage.setItem("master_welcomed", "1");
      setWelcomed(true);
    };
    return <WelcomeSpeedScreen onDone={handleWelcomeDone} />;
  }

  // PIN gate
  // eslint-disable-next-line no-unused-vars
  const GOLD = "#FFB700";
  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "radial-gradient(ellipse at 50% 30%, #1A0800 0%, #0A0400 60%, #000 100%)", fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", overflow: "hidden", position: "relative" }}>
      <style>{`
        @keyframes mg-float { 0%,100%{transform:translateY(0) rotate(-2deg)} 50%{transform:translateY(-10px) rotate(2deg)} }
        @keyframes mg-shake { 0%,100%{transform:translateX(0)} 20%{transform:translateX(-10px)} 40%{transform:translateX(10px)} 60%{transform:translateX(-8px)} 80%{transform:translateX(8px)} }
        @keyframes mg-orb   { 0%,100%{opacity:0.5;transform:scale(1)} 50%{opacity:0.8;transform:scale(1.08)} }
        @keyframes mg-scan  { 0%{transform:translateY(-100%)} 100%{transform:translateY(100vh)} }
        @keyframes mg-dot   { 0%,100%{opacity:0.3} 50%{opacity:1} }
        @keyframes mg-ring  { 0%{transform:scale(0.92);opacity:0.4} 100%{transform:scale(1.35);opacity:0} }
      `}</style>

      {/* Ambient orb */}
      <div style={{ position: "absolute", width: 400, height: 400, borderRadius: "50%", background: "radial-gradient(circle, rgba(184,92,56,0.25) 0%, transparent 70%)", top: "50%", left: "50%", transform: "translate(-50%,-60%)", animation: "mg-orb 4s ease-in-out infinite", pointerEvents: "none" }} />

      {/* Scan line */}
      <div style={{ position: "absolute", left: 0, right: 0, height: 2, background: "linear-gradient(90deg, transparent, rgba(184,92,56,0.3), transparent)", animation: "mg-scan 4s linear infinite", pointerEvents: "none" }} />

      {/* Expanding rings */}
      {[0,1,2].map(i => (
        <div key={i} style={{ position: "absolute", width: 160, height: 160, borderRadius: "50%", border: "1px solid rgba(184,92,56,0.3)", top: "50%", left: "50%", marginTop: -80, marginLeft: -80, animation: `mg-ring 3s ${i * 1}s ease-out infinite`, pointerEvents: "none" }} />
      ))}

      {/* Crown icon floating */}
      <div style={{ marginBottom: 32, animation: "mg-float 3.5s ease-in-out infinite" }}>
        <div style={{ width: 80, height: 80, borderRadius: "50%", background: "radial-gradient(circle, #3A1800 0%, #1A0800 100%)", border: "2px solid rgba(184,92,56,0.4)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 30px rgba(184,92,56,0.3)" }}>
          <svg width="38" height="38" viewBox="0 0 24 24" fill="none">
            <path d="M3 17L6 8L12 14L18 8L21 17H3Z" fill="#B85C38" opacity="0.9" />
            <path d="M3 17H21V19H3V17Z" fill="#8B3A1C" />
            <circle cx="12" cy="6" r="2" fill="#C4714A" />
            <circle cx="3" cy="8" r="1.5" fill="#C4714A" />
            <circle cx="21" cy="8" r="1.5" fill="#C4714A" />
          </svg>
        </div>
      </div>

      {/* Title */}
      <div style={{ textAlign: "center", marginBottom: 8 }}>
        <div style={{ fontSize: 11, letterSpacing: "0.35em", color: "rgba(184,92,56,0.5)", textTransform: "uppercase", marginBottom: 8 }}>Restricted Access</div>
        <div style={{ fontSize: 26, fontWeight: 900, color: "#fff", letterSpacing: "-0.5px" }}>Master Control</div>
        <div style={{ fontSize: 13, color: "rgba(255,255,255,0.3)", marginTop: 6 }}>Enter your 4-digit PIN to continue</div>
      </div>

      {/* PIN dots display */}
      <div style={{ display: "flex", gap: 16, marginTop: 32, marginBottom: 8 }}>
        {pins.map((p, i) => (
          <div key={i} style={{
            width: 18, height: 18, borderRadius: "50%",
            background: p ? "var(--accent)" : "transparent",
            border: `2px solid ${error ? "var(--danger)" : p ? "var(--accent)" : "rgba(255,255,255,0.2)"}`,
            boxShadow: p ? "0 0 10px rgba(184,92,56,0.6)" : "none",
            transition: "all 0.18s",
          }} />
        ))}
      </div>

      {/* Error text */}
      <div style={{ height: 18, marginBottom: 16 }}>
        {error && <div style={{ fontSize: 12, color: "var(--danger)", fontWeight: 700, textAlign: "center", animation: "mg-float 0.3s ease" }}>Incorrect PIN — try again</div>}
      </div>

      {/* PIN input boxes */}
      <div style={{ display: "flex", gap: 14, animation: shaking ? "mg-shake 0.6s ease" : "none" }}>
        {[0,1,2,3].map(i => (
          <input
            key={i}
            ref={inputRefs[i]}
            type="password"
            inputMode="numeric"
            maxLength={1}
            value={pins[i]}
            onChange={e => handlePin(i, e.target.value)}
            onKeyDown={e => handleKeyDown(i, e)}
            autoFocus={i === 0}
            style={{
              width: 56, height: 64, textAlign: "center", fontSize: 28, fontWeight: 800,
              background: "rgba(255,255,255,0.04)", border: `1.5px solid ${error ? "rgba(239,68,68,0.5)" : pins[i] ? "rgba(184,92,56,0.7)" : "rgba(255,255,255,0.12)"}`,
              borderRadius: 14, color: "#fff", outline: "none", fontFamily: "inherit",
              boxShadow: pins[i] ? "0 0 16px rgba(184,92,56,0.3)" : "none",
              transition: "border-color 0.18s, box-shadow 0.18s",
              caretColor: "transparent",
            }}
          />
        ))}
      </div>

      {/* Decorative dots row */}
      <div style={{ display: "flex", gap: 6, marginTop: 40 }}>
        {[0,1,2].map(i => <div key={i} style={{ width: 4, height: 4, borderRadius: "50%", background: "rgba(184,92,56,0.4)", animation: `mg-dot 1.6s ${i * 0.25}s ease-in-out infinite` }} />)}
      </div>
    </div>
  );
}


function AdminPanel() {
  const [allUsers,   setAllUsers]   = useState([]);
  const [allReels,   setAllReels]   = useState([]);
  const [allStories, setAllStories] = useState([]);
  const [tab,        setTab]        = useState("users");
  const [loading,    setLoading]    = useState(true);
  const [search,     setSearch]     = useState("");
  const [showFlash,  setShowFlash]  = useState(false);

  useEffect(() => {
    const unsubs = [
      onSnapshot(collection(db, "users"),
        s => setAllUsers(s.docs.map(d => ({ id: d.id, ...d.data() })))),
      onSnapshot(collection(db, "reels"),
        s => setAllReels(s.docs.map(d => ({ id: d.id, ...d.data() })))),
      onSnapshot(query(collection(db, "stories"), where("createdAt", "!=", null)),
        s => setAllStories(s.docs.map(d => ({ id: d.id, ...d.data() })))),
    ];
    setLoading(false);
    return () => unsubs.forEach(u => u());
  }, []);

  const deleteReel = async id => {
    if (!window.confirm("Permanently delete this reel?")) return;
    try {
      const cs = await getDocs(collection(db, "reels", id, "comments"));
      const b  = writeBatch(db);
      cs.docs.forEach(d => b.delete(d.ref));
      b.delete(doc(db, "reels", id));
      await b.commit();
      toast.success("Reel deleted");
    } catch { toast.error("Failed"); }
  };

  const deleteStory = async id => {
    if (!window.confirm("Delete this story?")) return;
    await deleteDoc(doc(db, "stories", id)).catch(() => {});
    toast.success("Story deleted");
  };

  const banUser = async (uid, username) => {
    if (!window.confirm(`Ban & wipe all data for @${username}?`)) return;
    const tid = toast.loading(`Banning @${username}…`);
    try {
      await updateDoc(doc(db, "users", uid), {
        banned: true, bannedAt: new Date().toISOString(),
        displayName: "[Deleted]", photoURL: "", bio: "",
      });
      const reelSnap = await getDocs(query(collection(db, "reels"), where("uid", "==", uid)));
      for (const rd of reelSnap.docs) {
        const cs = await getDocs(collection(db, "reels", rd.id, "comments"));
        const b  = writeBatch(db);
        cs.docs.forEach(c => b.delete(c.ref));
        b.delete(rd.ref);
        await b.commit();
      }
      const [storySnap, friendSnap] = await Promise.all([
        getDocs(query(collection(db, "stories"),        where("uid",  "==", uid))),
        getDocs(query(collection(db, "friendRequests"), where("from", "==", uid))),
      ]);
      const b2 = writeBatch(db);
      storySnap.docs.forEach(d => b2.delete(d.ref));
      friendSnap.docs.forEach(d => b2.delete(d.ref));
      b2.delete(doc(db, "users", uid));
      await b2.commit();
      toast.success(`@${username} banned`, { id: tid });
    } catch (err) {
      toast.error(err.message || "Error", { id: tid });
    }
  };

  if (showFlash) return <MasterFlash onDone={() => setShowFlash(false)} />;

  const activeUsers   = allUsers.filter(u => !u.banned && u.username !== MASTER_USERNAME);
  const bannedUsers   = allUsers.filter(u => u.banned);
  const sl            = search.toLowerCase();

  const filteredUsers = activeUsers.filter(u =>
    !sl || u.displayName?.toLowerCase().includes(sl) || u.username?.toLowerCase().includes(sl)
  );
  const filteredReels = allReels.filter(r =>
    !sl || r.username?.toLowerCase().includes(sl) || r.caption?.toLowerCase().includes(sl)
  );
  const filteredStories = allStories.filter(s =>
    !sl || s.username?.toLowerCase().includes(sl)
  );

  const TABS = [
    { key: "users",   label: "Users",   count: activeUsers.length   },
    { key: "reels",   label: "Reels",   count: allReels.length      },
    { key: "stories", label: "Stories", count: allStories.length    },
    { key: "banned",  label: "Banned",  count: bannedUsers.length, danger: true },
  ];

  // Design tokens — dark commander aesthetic
  const BG   = "#0D0D0F";
  const BG2  = "#141418";
  const BG3  = "#1C1C22";
  const GOLD = "#F5A623";
  const ACC  = "#B85C38";
  const RED  = "#EF4444";
  const GRN  = "#22C55E";
  const BDR  = "rgba(255,255,255,0.07)";

  return (
    <div style={{ height: "100%", background: BG, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <style>{`
        @keyframes ap-pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
        @keyframes ap-in    { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
      `}</style>

      {/* ── Command Header ── */}
      <div style={{
        padding: "52px 20px 0",
        background: `linear-gradient(180deg, ${BG2} 0%, ${BG} 100%)`,
        borderBottom: `1px solid ${BDR}`,
        flexShrink: 0,
      }}>
        {/* Top row */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16 }}>
          <div>
            {/* Badge */}
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: `${ACC}18`, border: `1px solid ${ACC}40`, borderRadius: 6, padding: "3px 10px", marginBottom: 8 }}>
              <div style={{ width: 5, height: 5, borderRadius: "50%", background: GRN, boxShadow: `0 0 6px ${GRN}`, animation: "ap-pulse 2s ease-in-out infinite" }}/>
              <span style={{ fontSize: 9, fontWeight: 800, color: ACC, letterSpacing: "0.16em", textTransform: "uppercase" }}>Master Control</span>
            </div>
            <h1 style={{ fontSize: 26, fontWeight: 900, color: "#fff", letterSpacing: "-0.6px", lineHeight: 1 }}>
              System Panel
            </h1>
            <p style={{ fontSize: 11, color: "rgba(255,255,255,0.3)", marginTop: 5, letterSpacing: "0.02em" }}>
              @veil_app · ROOT · HTTPS SECURE
            </p>
          </div>
          {/* Eye logo */}
          <div style={{ width: 44, height: 44, borderRadius: 12, background: `${ACC}20`, border: `1px solid ${ACC}40`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="24" height="24" viewBox="0 0 100 100" fill="none">
              <ellipse cx="50" cy="50" rx="30" ry="17" stroke={ACC} strokeWidth="7"/>
              <circle  cx="50" cy="50" r="11"  fill={ACC}/>
              <circle  cx="50" cy="50" r="5"   fill={BG}/>
            </svg>
          </div>
        </div>

        {/* ── Stats grid ── */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8, marginBottom: 16 }}>
          {[
            { label: "Users",   value: activeUsers.length, color: "#60A5FA", icon: "👥" },
            { label: "Reels",   value: allReels.length,    color: "#A78BFA", icon: "🎬" },
            { label: "Stories", value: allStories.length,  color: "#34D399", icon: "⭕" },
            { label: "Banned",  value: bannedUsers.length, color: RED,       icon: "🚫" },
          ].map(s => (
            <div key={s.label} style={{
              background: BG3, border: `1px solid ${BDR}`,
              borderRadius: 12, padding: "10px 8px",
              textAlign: "center",
            }}>
              <div style={{ fontSize: 13, marginBottom: 2 }}>{s.icon}</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: s.color, lineHeight: 1 }}>{s.value}</div>
              <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginTop: 2 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* ── Search ── */}
        <div style={{ position: "relative", marginBottom: 14 }}>
          <svg style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input
            placeholder="Search users, content…"
            value={search} onChange={e => setSearch(e.target.value)}
            style={{
              width: "100%", padding: "10px 12px 10px 32px",
              background: BG3, border: `1px solid ${BDR}`,
              borderRadius: 10, color: "#fff", fontSize: 13,
              fontFamily: "inherit", outline: "none",
            }}
          />
        </div>

        {/* ── Tabs ── */}
        <div style={{ display: "flex", gap: 0, marginBottom: -1 }}>
          {TABS.map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              style={{
                flex: 1, padding: "10px 4px",
                background: "none", border: "none",
                borderBottom: tab === t.key ? `2px solid ${t.danger ? RED : GOLD}` : "2px solid transparent",
                color: tab === t.key ? (t.danger ? RED : GOLD) : "rgba(255,255,255,0.3)",
                fontWeight: tab === t.key ? 700 : 500,
                fontSize: 11, cursor: "pointer", fontFamily: "inherit",
                letterSpacing: "0.04em", textTransform: "uppercase",
                transition: "color 0.15s, border-color 0.15s",
              }}>
              {t.label}
              <span style={{ marginLeft: 4, fontSize: 10, opacity: 0.7 }}>({t.count})</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ── */}
      <div style={{ flex: 1, overflowY: "auto", paddingBottom: 40 }}>
        {loading && (
          <div style={{ display: "flex", justifyContent: "center", padding: 40 }}>
            <div style={{ width: 24, height: 24, border: `2px solid ${BDR}`, borderTopColor: GOLD, borderRadius: "50%", animation: "ap-spin 0.7s linear infinite" }}/>
          </div>
        )}

        {/* ── Users ── */}
        {tab === "users" && filteredUsers.map((u, i) => (
          <div key={u.id} style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "13px 18px",
            borderBottom: `1px solid ${BDR}`,
            background: i % 2 === 0 ? BG : `${BG2}80`,
            animation: "ap-in 0.18s ease forwards",
          }}>
            {/* Avatar */}
            <div style={{ width: 40, height: 40, borderRadius: "50%", overflow: "hidden", background: `linear-gradient(135deg,${ACC},#6B2A10)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 800, color: "#fff", flexShrink: 0, border: `1px solid ${BDR}` }}>
              {u.photoURL
                ? <img src={u.photoURL} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
                : u.displayName?.[0]?.toUpperCase()
              }
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: "#fff", display: "flex", alignItems: "center", gap: 6 }}>
                {u.displayName || "—"}
                {u.online && (
                  <div style={{ width: 6, height: 6, borderRadius: "50%", background: GRN, boxShadow: `0 0 5px ${GRN}` }}/>
                )}
              </div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)", marginTop: 1 }}>
                @{u.username}
                {u.email && <span style={{ marginLeft: 8, opacity: 0.5 }}>{u.email}</span>}
              </div>
            </div>
            <button onClick={() => banUser(u.id, u.username)}
              style={{ background: `${RED}18`, border: `1px solid ${RED}40`, color: RED, padding: "6px 13px", borderRadius: 8, fontWeight: 700, fontSize: 11, cursor: "pointer", fontFamily: "inherit", letterSpacing: "0.04em", flexShrink: 0 }}>
              BAN
            </button>
          </div>
        ))}
        {tab === "users" && !loading && filteredUsers.length === 0 && (
          <div style={{ textAlign: "center", padding: "50px 20px", color: "rgba(255,255,255,0.2)", fontSize: 13 }}>No users found</div>
        )}

        {/* ── Reels ── */}
        {tab === "reels" && filteredReels.map((r, i) => (
          <div key={r.id} style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "12px 18px",
            borderBottom: `1px solid ${BDR}`,
            background: i % 2 === 0 ? BG : `${BG2}80`,
          }}>
            <div style={{ width: 48, height: 48, borderRadius: 8, overflow: "hidden", background: BG3, flexShrink: 0, border: `1px solid ${BDR}` }}>
              {r.type === "video"
                ? <video src={r.mediaUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
                : <img  src={r.mediaUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
              }
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {r.caption || <span style={{ opacity: 0.3, fontStyle: "italic" }}>no caption</span>}
              </div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)", marginTop: 2, display: "flex", gap: 10 }}>
                <span>@{r.username || "?"}</span>
                <span>❤️ {Math.max(0, r.likes || 0)}</span>
                <span>💬 {Math.max(0, r.commentCount || 0)}</span>
              </div>
            </div>
            <button onClick={() => deleteReel(r.id)}
              style={{ background: `${RED}18`, border: `1px solid ${RED}40`, color: RED, padding: "6px 13px", borderRadius: 8, fontWeight: 700, fontSize: 11, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}>
              DEL
            </button>
          </div>
        ))}

        {/* ── Stories ── */}
        {tab === "stories" && filteredStories.map((s, i) => (
          <div key={s.id} style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "12px 18px",
            borderBottom: `1px solid ${BDR}`,
            background: i % 2 === 0 ? BG : `${BG2}80`,
          }}>
            <div style={{ width: 48, height: 48, borderRadius: 8, overflow: "hidden", background: BG3, flexShrink: 0, border: `1px solid ${BDR}` }}>
              {s.mediaType === "video"
                ? <video src={s.mediaUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
                : <img  src={s.mediaUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
              }
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13, color: "#fff" }}>@{s.username || "?"}</div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)", marginTop: 2, display: "flex", gap: 10 }}>
                <span>{s.mediaType || "image"}</span>
                <span>👁 {s.views?.length || 0}</span>
              </div>
            </div>
            <button onClick={() => deleteStory(s.id)}
              style={{ background: `${RED}18`, border: `1px solid ${RED}40`, color: RED, padding: "6px 13px", borderRadius: 8, fontWeight: 700, fontSize: 11, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}>
              DEL
            </button>
          </div>
        ))}

        {/* ── Banned users ── */}
        {tab === "banned" && bannedUsers.map((u, i) => (
          <div key={u.id} style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "13px 18px",
            borderBottom: `1px solid ${BDR}`,
            background: i % 2 === 0 ? BG : `${BG2}80`,
            opacity: 0.65,
          }}>
            <div style={{ width: 40, height: 40, borderRadius: "50%", background: `${RED}18`, border: `1px solid ${RED}30`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>🚫</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: "rgba(255,255,255,0.5)" }}>{u.displayName || "[Deleted]"}</div>
              <div style={{ fontSize: 11, color: RED, opacity: 0.6, marginTop: 1 }}>Banned · @{u.username}</div>
            </div>
          </div>
        ))}
        {tab === "banned" && bannedUsers.length === 0 && (
          <div style={{ textAlign: "center", padding: "50px 20px", color: "rgba(255,255,255,0.2)", fontSize: 13 }}>No banned users</div>
        )}
      </div>
    </div>
  );
}

// ── Normal User Profile ───────────────────────────────────
export default function Profile() {
  const nav = useNavigate();
  const [user] = useAuthState(auth);
  const [profile, setProfile] = useState(null);
  const [editing, setEditing] = useState(false);
  const [myReels, setMyReels] = useState([]);
  const [saving, setSaving] = useState(false);
  const [deletingReel, setDeletingReel] = useState(null);
  const [form, setForm] = useState({ displayName: "", bio: "", birthday: "", phone: "" });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);


  const isMaster = user?.displayName === MASTER_USERNAME
    || profile?.username === MASTER_USERNAME;

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "users", user.uid)).then(async d => {
      let data = d.data() || {};
      // Create the user doc if it doesn't exist yet
      if (!d.exists()) {
        data = {
          uid: user.uid,
          displayName: user.displayName || "",
          displayNameLower: (user.displayName || "").toLowerCase(),
          email: user.email || "",
          photoURL: user.photoURL || "",
          username: user.email?.split("@")[0] || user.uid.slice(0, 8),
          createdAt: serverTimestamp(),
        };
        await setDoc(doc(db, "users", user.uid), data, { merge: true }).catch(() => {});
      }
      setProfile(data);
      setForm({
        displayName: data.displayName || user.displayName || "",
        bio: data.bio || "",
        birthday: data.birthday || "",
        phone: data.phone || ""
      });
    }).catch(() => {});
    const q = query(collection(db, "reels"), where("uid", "==", user.uid));
    return onSnapshot(q, snap =>
      setMyReels(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    );
  }, [user]);

  // Show admin panel if master — with password gate
  if (isMaster) return <MasterGate />;

  const save = async () => {
    setSaving(true);
    try {
      await setDoc(doc(db, "users", user.uid), {
        ...form,
        displayNameLower: (form.displayName || "").toLowerCase(),
      }, { merge: true });
      await updateProfile(user, { displayName: form.displayName });
      setProfile(p => ({ ...p, ...form }));
      setEditing(false);
      toast.success("Profile saved!");
    } catch { toast.error("Save failed"); }
    setSaving(false);
  };

  // Propagate a new photoURL to all chats this user participates in
  const propagatePhotoToChats = async (url) => {
    try {
      const chatsSnap = await getDocs(
        query(collection(db, "chats"), where("participants", "array-contains", user.uid))
      );
      const updates = chatsSnap.docs.map(d =>
        updateDoc(doc(db, "chats", d.id), { [`photos.${user.uid}`]: url }).catch(() => {})
      );
      await Promise.all(updates);
    } catch {}
  };

  const uploadAvatar = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const tid = toast.loading("Uploading photo…");
    try {
      const url = await uploadFile(file);
      await setDoc(doc(db, "users", user.uid), { photoURL: url }, { merge: true });
      await updateProfile(user, { photoURL: url });
      setProfile(p => ({ ...p, photoURL: url }));
      // Propagate to all chats so the photo shows up instantly everywhere
      await propagatePhotoToChats(url);
      toast.success("Photo updated!", { id: tid });
    } catch (err) {
      toast.error(err.message || "Failed", { id: tid });
    }
  };

  const removeAvatar = async () => {
    if (!profile?.photoURL) return;
    if (!window.confirm("Remove your profile photo?")) return;
    const tid = toast.loading("Removing photo…");
    try {
      await setDoc(doc(db, "users", user.uid), { photoURL: "" }, { merge: true });
      await updateProfile(user, { photoURL: "" });
      setProfile(p => ({ ...p, photoURL: "" }));
      await propagatePhotoToChats("");
      toast.success("Photo removed", { id: tid });
    } catch (err) {
      toast.error(err.message || "Failed", { id: tid });
    }
  };

  const deleteMyReel = async (reel) => {
    if (!window.confirm("Delete this post permanently?")) return;
    setDeletingReel(reel.id);
    try {
      const commentSnap = await getDocs(collection(db, "reels", reel.id, "comments"));
      const batch = writeBatch(db);
      commentSnap.docs.forEach(d => batch.delete(d.ref));
      batch.delete(doc(db, "reels", reel.id));
      await batch.commit();
      toast.success("Post deleted");
    } catch { toast.error("Delete failed"); }
    setDeletingReel(null);
  };

  const deleteAccount = async () => {
    if (!deletePassword) { toast.error("Enter your password"); return; }
    setDeleting(true);
    const tid = toast.loading("Verifying password…");
    try {
      // Step 1: Reauthenticate
      const cred = EmailAuthProvider.credential(user.email, deletePassword);
      await reauthenticateWithCredential(user, cred);

      // Step 2: Delete the Firebase Auth account IMMEDIATELY after reauth
      // (Firebase requires deletion within seconds of reauth — doing Firestore first causes the error)
      const uid = user.uid;
      toast.loading("Deleting account…", { id: tid });
      await deleteUser(user);

      // Step 3: Clean up Firestore data in background (user is already logged out)
      // We do this after deleteUser so auth/requires-recent-login never triggers
      try {
        const [reelSnap, storySnap, chatSnap, friendSnap] = await Promise.all([
          getDocs(query(collection(db, "reels"), where("uid", "==", uid))),
          getDocs(query(collection(db, "stories"), where("uid", "==", uid))),
          getDocs(query(collection(db, "chats"), where("participants", "array-contains", uid))),
          getDocs(query(collection(db, "friendRequests"), where("from", "==", uid))),
        ]);
        const batch = writeBatch(db);
        for (const rd of reelSnap.docs) {
          const cSnap = await getDocs(collection(db, "reels", rd.id, "comments"));
          cSnap.docs.forEach(c => batch.delete(c.ref));
          batch.delete(rd.ref);
        }
        storySnap.docs.forEach(d => batch.delete(d.ref));
        chatSnap.docs.forEach(d => batch.delete(d.ref));
        friendSnap.docs.forEach(d => batch.delete(d.ref));
        batch.delete(doc(db, "users", uid));
        await batch.commit();
      } catch {
        // Firestore cleanup failed silently — account is already gone from Auth
      }

      toast.success("Account deleted successfully", { id: tid });
      nav("/");
    } catch (err) {
      console.error("Delete account error:", err);
      if (err.code === "auth/wrong-password" || err.code === "auth/invalid-credential") {
        toast.error("Wrong password — try again", { id: tid });
      } else if (err.code === "auth/requires-recent-login") {
        toast.error("Please log out and log back in, then try deleting again", { id: tid });
      } else {
        toast.error(err.message || "Delete failed — try again", { id: tid });
      }
      setDeleting(false);
    }
  };

  return (
    <div style={{ height: "100%", background: "var(--bg)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      {/* Header */}
      <div style={{ padding: "calc(env(safe-area-inset-top, 44px) + 6px) 20px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, borderBottom: "0.5px solid var(--border)", background: "var(--bg2)" }}>
        <h2 style={{ fontSize: 26, fontWeight: 800, letterSpacing: "-0.8px", color: "var(--text)" }}>Profile</h2>
        <button onClick={() => nav("/settings")}
          style={{ background: "var(--bg3)", border: "none", color: "var(--text2)", width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="3"/>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
          </svg>
        </button>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "20px 20px 40px" }}>
        {/* Avatar */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 22 }}>
          <div style={{ position: "relative", display: "inline-block" }}>
            <label style={{ cursor: "pointer", position: "relative", display: "block" }}>
              <div style={{ width: 88, height: 88, borderRadius: "50%", background: "linear-gradient(135deg,#B85C38,#8B3A1C)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 800, overflow: "hidden", color: "#fff", border: "3px solid var(--bg2)", boxShadow: "0 0 0 2px var(--accent)" }}>
                {profile?.photoURL
                  ? <img src={profile.photoURL} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  : profile?.displayName?.[0]?.toUpperCase() || "?"
                }
              </div>
              <div style={{ position: "absolute", bottom: 2, right: 2, background: "var(--accent)", borderRadius: "50%", width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", border: "2px solid var(--bg2)" }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              </div>
              <input type="file" accept="image/*" onChange={uploadAvatar} style={{ display: "none" }} />
            </label>
            {profile?.photoURL && (
              <button onClick={removeAvatar}
                style={{ position: "absolute", top: -2, left: -2, background: "var(--danger)", border: "2px solid var(--bg2)", borderRadius: "50%", width: 24, height: 24, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}
                title="Remove photo">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            )}
          </div>
          <div style={{ marginTop: 11, fontWeight: 800, fontSize: 20, color: "var(--text)", letterSpacing: "-0.4px" }}>{profile?.displayName}</div>
          <div style={{ color: "var(--text3)", fontSize: 13, marginTop: 3 }}>@{profile?.username}</div>
          {profile?.bio && (
            <div style={{ color: "var(--text2)", fontSize: 13, marginTop: 8, textAlign: "center", maxWidth: 260, lineHeight: 1.6 }}>{profile.bio}</div>
          )}
        </div>

        {/* Stats */}
        <div style={{ display: "flex", marginBottom: 20, background: "var(--bg2)", borderRadius: 16, border: "0.5px solid var(--border)", overflow: "hidden" }}>
          {[["Posts", myReels.length], ["Friends", Math.max(0, profile?.friends?.length || 0)]].map(([label, val]) => (
            <div key={label} style={{ flex: 1, padding: "14px 0", textAlign: "center", borderRight: "0.5px solid var(--border)" }}>
              <div style={{ fontWeight: 800, fontSize: 22, color: "var(--text)" }}>{val}</div>
              <div style={{ fontSize: 11, color: "var(--text3)", marginTop: 2 }}>{label}</div>
            </div>
          ))}
        </div>

        {/* Edit form */}
        {editing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 20 }}>
            <input placeholder="Display Name" value={form.displayName} onChange={e => setForm(f => ({ ...f, displayName: e.target.value }))} />
            <textarea rows={3} placeholder="Bio" value={form.bio} onChange={e => setForm(f => ({ ...f, bio: e.target.value }))}
              style={{ background: "var(--bg2)", border: "1.5px solid var(--border2)", borderRadius: "var(--radius)", padding: "12px 14px", fontSize: 15, color: "var(--text)", fontFamily: "inherit", resize: "none", outline: "none" }} />
            <input type="date" value={form.birthday} onChange={e => setForm(f => ({ ...f, birthday: e.target.value }))} />
            <input placeholder="Phone (optional)" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
            <button className="primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save Changes"}</button>
            <button onClick={() => setEditing(false)} style={{ padding: 13, background: "transparent", border: "1.5px solid var(--border)", borderRadius: 13, color: "var(--text2)", cursor: "pointer", fontFamily: "inherit", fontWeight: 600 }}>Cancel</button>
          </div>
        ) : (
          <>
            <button className="primary" onClick={() => setEditing(true)} style={{ marginBottom: 12 }}>Edit Profile</button>

          </>
        )}

        {/* My posts grid */}
        {myReels.length > 0 && (
          <div style={{ marginBottom: 24 }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10 }}>My Posts</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 3 }}>
              {myReels.map(reel => (
                <div key={reel.id} style={{ aspectRatio: "1", overflow: "hidden", background: "var(--bg3)", borderRadius: 6, position: "relative" }}>
                  {reel.type === "video"
                    ? <video src={reel.mediaUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    : <img src={reel.mediaUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  }
                  <button onClick={() => deleteMyReel(reel)}
                    style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,0.65)", border: "none", borderRadius: "50%", width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", opacity: deletingReel === reel.id ? 0.4 : 1 }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}



        {/* Delete account */}
        <div style={{ padding: 16, background: "rgba(220,38,38,0.05)", border: "1.5px solid rgba(220,38,38,0.15)", borderRadius: 14 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: "var(--danger)", marginBottom: 10 }}>⚠️ Delete Account</p>
          <p style={{ fontSize: 12, color: "var(--text3)", marginBottom: 12, lineHeight: 1.6 }}>
            This permanently deletes your account, all posts, stories, and messages. There is no undo.
          </p>
          {!showDeleteConfirm ? (
            <button onClick={() => setShowDeleteConfirm(true)}
              style={{ width: "100%", padding: 12, background: "transparent", border: "1.5px solid rgba(220,38,38,0.4)", borderRadius: 10, color: "var(--danger)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
              Delete My Account
            </button>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <input
                type="password"
                placeholder="Enter your password to confirm"
                value={deletePassword}
                onChange={e => setDeletePassword(e.target.value)}
                style={{ borderColor: "rgba(220,38,38,0.4)" }}
              />
              <button onClick={deleteAccount} disabled={deleting}
                style={{ width: "100%", padding: 12, background: "var(--danger)", border: "none", borderRadius: 10, color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14, opacity: deleting ? 0.6 : 1 }}>
                {deleting ? "Deleting everything…" : "Yes, Delete Everything"}
              </button>
              <button onClick={() => { setShowDeleteConfirm(false); setDeletePassword(""); }}
                style={{ width: "100%", padding: 12, background: "transparent", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text2)", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: 13 }}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}