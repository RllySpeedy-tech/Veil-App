import React, { useEffect, useState } from "react";

export default function SplashScreen() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setTimeout(() => setVisible(true), 100);
  }, []);

  return (
    <div style={{
      height: "100vh",
      width: "100%",
      background: "#070a0f",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "column",
      position: "relative",
      overflow: "hidden"
    }}>

      {/* Animated background blobs */}
      <div style={{
        position: "absolute",
        width: 300,
        height: 300,
        borderRadius: "50%",
        background: "radial-gradient(circle, rgba(0,180,150,0.25), transparent 70%)",
        top: "10%",
        left: "10%",
        animation: "blob1 4s ease-in-out infinite alternate"
      }} />
      <div style={{
        position: "absolute",
        width: 250,
        height: 250,
        borderRadius: "50%",
        background: "radial-gradient(circle, rgba(0,100,255,0.2), transparent 70%)",
        bottom: "15%",
        right: "10%",
        animation: "blob2 5s ease-in-out infinite alternate"
      }} />
      <div style={{
        position: "absolute",
        width: 200,
        height: 200,
        borderRadius: "50%",
        background: "radial-gradient(circle, rgba(120,0,255,0.15), transparent 70%)",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        animation: "blob1 6s ease-in-out infinite alternate"
      }} />

      {/* Shimmer grid lines */}
      <div style={{
        position: "absolute",
        inset: 0,
        backgroundImage: `
          linear-gradient(rgba(0,212,170,0.03) 1px, transparent 1px),
          linear-gradient(90deg, rgba(0,212,170,0.03) 1px, transparent 1px)
        `,
        backgroundSize: "40px 40px"
      }} />

      {/* Logo */}
      <div style={{
        position: "relative",
        zIndex: 1,
        textAlign: "center",
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(20px)",
        transition: "all 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)"
      }}>

        {/* Eye icon with glow */}
        <div style={{
          fontSize: 72,
          marginBottom: 8,
          filter: "drop-shadow(0 0 30px rgba(0,212,170,0.6))",
          animation: "pulse 2.5s ease-in-out infinite"
        }}>
          👁
        </div>

        {/* App name */}
        <div style={{
          fontSize: 56,
          fontWeight: 800,
          letterSpacing: "-3px",
          background: "linear-gradient(135deg, #00d4aa 0%, #0099ff 50%, #a855f7 100%)",
          WebkitBackgroundClip: "text",
          WebkitTextFillColor: "transparent",
          backgroundSize: "200%",
          animation: "shimmer 3s linear infinite",
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        }}>
          Veil
        </div>

        {/* Tagline */}
        <p style={{
          color: "rgba(255,255,255,0.45)",
          fontSize: 12,
          letterSpacing: "0.25em",
          textTransform: "uppercase",
          marginTop: 14,
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        }}>
          Share the Moment
        </p>

        {/* Loading dots */}
        <div style={{
          display: "flex",
          gap: 6,
          justifyContent: "center",
          marginTop: 40
        }}>
          {[0, 1, 2].map(i => (
            <div key={i} style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: "#00d4aa",
              animation: `dot 1.2s ease-in-out ${i * 0.2}s infinite`
            }} />
          ))}
        </div>
      </div>

      {/* CSS Animations */}
      <style>{`
        @keyframes blob1 {
          from { transform: scale(1) translate(0, 0); }
          to   { transform: scale(1.3) translate(30px, -20px); }
        }
        @keyframes blob2 {
          from { transform: scale(1) translate(0, 0); }
          to   { transform: scale(1.2) translate(-20px, 30px); }
        }
        @keyframes pulse {
          0%, 100% { transform: scale(1); filter: drop-shadow(0 0 30px rgba(0,212,170,0.6)); }
          50%       { transform: scale(1.08); filter: drop-shadow(0 0 50px rgba(0,212,170,0.9)); }
        }
        @keyframes shimmer {
          0%   { background-position: 0% 50%; }
          50%  { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
        @keyframes dot {
          0%, 80%, 100% { transform: scale(0.6); opacity: 0.3; }
          40%            { transform: scale(1.2); opacity: 1; }
        }
      `}</style>
    </div>
  );
}