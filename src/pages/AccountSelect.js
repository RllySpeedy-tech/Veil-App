import React, { useState } from "react";
import { useNavigate } from "react-router-dom";

export default function AccountSelect() {
  const nav = useNavigate();
  const [accounts] = useState(() => {
    try { return JSON.parse(localStorage.getItem("veil_accounts") || "[]"); }
    catch { return []; }
  });

  return (
    <div style={{ height:"100vh", background:"#070a0f", display:"flex",
      flexDirection:"column", alignItems:"center", justifyContent:"center", padding:"24px" }}>

      <div style={{
        fontSize:52, fontWeight:800, letterSpacing:"-2px",
        background:"linear-gradient(135deg,#00d4aa,#0099ff)",
        WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent", marginBottom:6
      }}>👁 Veil</div>
      <p style={{ color:"rgba(255,255,255,0.4)", marginBottom:44,
        fontSize:11, letterSpacing:"0.15em", textTransform:"uppercase" }}>
        Share the Moment
      </p>

      {accounts.length > 0 && (
        <div style={{ width:"100%", maxWidth:360, marginBottom:28 }}>
          <p style={{ color:"rgba(255,255,255,0.35)", fontSize:11,
            marginBottom:12, textAlign:"center", letterSpacing:"0.12em",
            textTransform:"uppercase" }}>Saved Accounts</p>
          {accounts.map((acc, i) => (
            <button key={i}
              onClick={() => nav("/login", { state: { email: acc.email } })}
              style={{ width:"100%", display:"flex", alignItems:"center", gap:14,
                background:"rgba(255,255,255,0.05)",
                border:"1px solid rgba(255,255,255,0.09)",
                borderRadius:16, padding:"13px 16px", marginBottom:10,
                cursor:"pointer", transition:"background 0.2s" }}>
              <div style={{ width:46, height:46, borderRadius:"50%",
                background:"linear-gradient(135deg,#00b894,#0099ff)",
                display:"flex", alignItems:"center", justifyContent:"center",
                fontSize:18, fontWeight:800, color:"#fff", flexShrink:0 }}>
                {acc.displayName?.[0]?.toUpperCase() || "?"}
              </div>
              <div style={{ textAlign:"left" }}>
                <div style={{ color:"#fff", fontWeight:700, fontSize:15 }}>{acc.displayName}</div>
                <div style={{ color:"rgba(255,255,255,0.4)", fontSize:12, marginTop:2 }}>{acc.email}</div>
              </div>
              <div style={{ marginLeft:"auto", color:"rgba(255,255,255,0.25)", fontSize:20 }}>›</div>
            </button>
          ))}
        </div>
      )}

      <div style={{ width:"100%", maxWidth:360, display:"flex", flexDirection:"column", gap:12 }}>
        <button className="primary" onClick={() => nav("/login")}>Log In</button>
        <button onClick={() => nav("/register")} style={{
          width:"100%", padding:15, background:"transparent",
          border:"1px solid rgba(255,255,255,0.18)", borderRadius:12,
          color:"#fff", fontSize:16, fontWeight:700, cursor:"pointer", fontFamily:"inherit"
        }}>Create New Account</button>
      </div>
    </div>
  );
}