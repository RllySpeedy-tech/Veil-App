import React, { useState } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useNavigate, useLocation } from "react-router-dom";
import toast from "react-hot-toast";

export default function Login() {
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState(loc.state?.email || "");
  const [pass, setPass] = useState("");
  const [loading, setLoading] = useState(false);

  const login = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, pass);
      
      // Get user role from Firestore
      const userDoc = await getDoc(doc(db, "users", cred.user.uid));
      const userData = userDoc.data();
      
      const saved = JSON.parse(localStorage.getItem("veil_accounts") || "[]");
      if (!saved.find(a => a.email === email)) {
        saved.push({ 
          email, 
          displayName: cred.user.displayName || email.split("@")[0],
          role: userData?.role || 'user' // Store role in saved accounts
        });
        localStorage.setItem("veil_accounts", JSON.stringify(saved));
      }
      nav("/home");
    } catch {
      toast.error("Incorrect email or password.");
      setLoading(false);
    }
  };

  return (
    <div style={{ height:"100vh", background:"#070a0f", display:"flex",
      flexDirection:"column", alignItems:"center", justifyContent:"center", padding:24 }}>
      <div style={{ width:"100%", maxWidth:360 }}>
        <button className="back-btn" onClick={() => nav("/")}>←</button>
        <h2 style={{ fontSize:28, fontWeight:800, margin:"24px 0 6px" }}>Welcome back 👋</h2>
        <p style={{ color:"rgba(255,255,255,0.35)", marginBottom:32, fontSize:14 }}>Sign in to Veil</p>
        <form onSubmit={login} style={{ display:"flex", flexDirection:"column", gap:14 }}>
          <input type="email" placeholder="Email address" value={email}
            onChange={e => setEmail(e.target.value)} required />
          <input type="password" placeholder="Password" value={pass}
            onChange={e => setPass(e.target.value)} required />
          <button className="primary" type="submit" disabled={loading}>
            {loading ? "Signing in…" : "Sign In"}
          </button>
        </form>
        <p style={{ textAlign:"center", marginTop:28, color:"rgba(255,255,255,0.35)", fontSize:14 }}>
          No account?{" "}
          <span onClick={() => nav("/register")}
            style={{ color:"#00d4aa", cursor:"pointer", fontWeight:700 }}>
            Sign up
          </span>
        </p>
      </div>
    </div>
  );
}