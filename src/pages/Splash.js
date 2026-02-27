import React, { useEffect, useState } from "react";

/* ─────────────────────────────────────────────────────────
   Veil Splash Screen
   Design: Premium, still, elegant — like a luxury magazine
   No bouncing particles. No game orbs. Just presence.
   ───────────────────────────────────────────────────────── */
export default function Splash({ onDone }) {
  const [phase, setPhase] = useState(0);
  // phase 0 = blank → 1 = logo fades in → 2 = name fades in → 3 = fades out

  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), 120);
    const t2 = setTimeout(() => setPhase(2), 700);
    const t3 = setTimeout(() => setPhase(3), 1900);
    const t4 = setTimeout(onDone, 2400);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); };
  }, [onDone]);

  return (
    <div style={{
      position:"fixed", inset:0, zIndex:9999,
      background:"#FAFAF8",
      display:"flex", flexDirection:"column",
      alignItems:"center", justifyContent:"center",
      gap:0,
      opacity: phase === 3 ? 0 : 1,
      transition: phase === 3 ? "opacity 0.5s ease" : "none",
    }}>

      {/* Subtle warm radial behind logo */}
      <div style={{
        position:"absolute", top:"35%", left:"50%",
        transform:"translate(-50%,-50%)",
        width:280, height:280, borderRadius:"50%",
        background:"radial-gradient(circle, rgba(184,92,56,0.08) 0%, transparent 70%)",
        pointerEvents:"none",
      }}/>

      {/* Logo mark */}
      <div style={{
        opacity: phase >= 1 ? 1 : 0,
        transform: phase >= 1 ? "scale(1) translateY(0)" : "scale(0.88) translateY(8px)",
        transition: "opacity 0.55s ease, transform 0.55s cubic-bezier(0.34,1.2,0.64,1)",
        marginBottom: 22,
      }}>
        {/* The eye — clean, geometric */}
        <svg width="72" height="72" viewBox="0 0 100 100" fill="none">
          <rect width="100" height="100" rx="24" fill="#B85C38"/>
          <ellipse cx="50" cy="50" rx="30" ry="16.5" stroke="white" strokeWidth="4.5"/>
          <circle cx="50" cy="50" r="9.5" fill="white"/>
          <circle cx="50" cy="50" r="4.2" fill="#B85C38"/>
          <circle cx="46" cy="46.5" r="2.2" fill="rgba(255,255,255,0.55)"/>
        </svg>
      </div>

      {/* Wordmark */}
      <div style={{
        opacity: phase >= 2 ? 1 : 0,
        transform: phase >= 2 ? "translateY(0)" : "translateY(6px)",
        transition: "opacity 0.45s ease, transform 0.45s ease",
        textAlign:"center",
      }}>
        <div style={{
          fontSize:38, fontWeight:900, letterSpacing:"-2px", color:"#1C1917",
          fontFamily:"'Inter',-apple-system,BlinkMacSystemFont,sans-serif",
          lineHeight:1,
        }}>
          veil
        </div>
        <div style={{
          fontSize:11, fontWeight:600, letterSpacing:"0.2em",
          color:"#A8A29E", textTransform:"uppercase",
          marginTop:8, fontFamily:"'Inter',-apple-system,sans-serif",
        }}>
          share the moment
        </div>
      </div>

      {/* Thin accent line */}
      <div style={{
        position:"absolute", bottom: "12%", left:"50%", transform:"translateX(-50%)",
        opacity: phase >= 2 ? 0.35 : 0,
        transition:"opacity 0.6s ease 0.2s",
      }}>
        <div style={{ width:32, height:2, background:"#B85C38", borderRadius:1 }}/>
      </div>

    </div>
  );
}