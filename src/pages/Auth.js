import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile
} from "firebase/auth";
import { doc, setDoc, serverTimestamp, getDocs, collection, query, where } from "firebase/firestore";
import { auth, db } from "../firebase";
import toast from "react-hot-toast";

/* ── Decorative background ─────────────────────────────── */
function AuthBG() {
  const words = [
    { t:"moments",  x:14,  y:68,  s:32, r:-13, o:0.055 },
    { t:"connect",  x:205, y:124, s:24, r:8,   o:0.04  },
    { t:"share",    x:48,  y:198, s:38, r:-7,  o:0.05  },
    { t:"veil",     x:258, y:256, s:48, r:12,  o:0.065 },
    { t:"stories",  x:6,   y:316, s:28, r:-11, o:0.045 },
    { t:"real",     x:190, y:374, s:44, r:7,   o:0.055 },
    { t:"together", x:16,  y:440, s:26, r:-9,  o:0.042 },
    { t:"moments",  x:180, y:498, s:32, r:10,  o:0.04  },
    { t:"friends",  x:22,  y:565, s:34, r:-11, o:0.05  },
    { t:"share",    x:225, y:624, s:38, r:8,   o:0.055 },
    { t:"veil",     x:55,  y:694, s:52, r:-6,  o:0.06  },
    { t:"live",     x:210, y:758, s:36, r:9,   o:0.048 },
    { t:"connect",  x:22,  y:828, s:26, r:-8,  o:0.04  },
  ];
  return (
    <svg aria-hidden style={{ position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none" }}
      viewBox="0 0 390 896" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="rg1" cx="22%" cy="10%" r="52%">
          <stop offset="0%" stopColor="#B85C38" stopOpacity="0.10"/>
          <stop offset="100%" stopColor="#B85C38" stopOpacity="0"/>
        </radialGradient>
        <radialGradient id="rg2" cx="80%" cy="85%" r="46%">
          <stop offset="0%" stopColor="#8B3A1C" stopOpacity="0.07"/>
          <stop offset="100%" stopColor="#8B3A1C" stopOpacity="0"/>
        </radialGradient>
      </defs>
      <rect width="390" height="896" fill="var(--bg,#FAFAF8)"/>
      <rect width="390" height="896" fill="url(#rg1)"/>
      <rect width="390" height="896" fill="url(#rg2)"/>
      {words.map((w,i)=>(
        <text key={i} x={w.x} y={w.y} fontSize={w.s}
          fontFamily="Georgia,'Times New Roman',serif"
          fontStyle="italic" fontWeight="600"
          fill="#B85C38" fillOpacity={w.o}
          transform={`rotate(${w.r} ${w.x+w.s*0.28} ${w.y})`}>
          {w.t}
        </text>
      ))}
      <circle cx="358" cy="52"  r="72" fill="none" stroke="#B85C38" strokeOpacity="0.055" strokeWidth="1.5"/>
      <circle cx="36"  cy="848" r="94" fill="none" stroke="#8B3A1C" strokeOpacity="0.045" strokeWidth="1.5"/>
    </svg>
  );
}

/* ── Password input — defined OUTSIDE to prevent focus loss ─ */
function PasswordInput({ value, onChange, onKeyDown, placeholder, autoComplete }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position:"relative" }}>
      <input type={show?"text":"password"} placeholder={placeholder} value={value}
        onChange={onChange} onKeyDown={onKeyDown} autoComplete={autoComplete}
        style={{ paddingRight:48 }}/>
      <button type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>setShow(s=>!s)}
        style={{ position:"absolute",right:12,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",color:"var(--text3)",cursor:"pointer",padding:4,lineHeight:1,display:"flex" }}>
        {show
          ?<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
          :<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        }
      </button>
    </div>
  );
}

/* ── Saved accounts picker — NO password prompt, one tap login ─ */
function SavedPicker({ accounts, onSelect, onRemove, onNew }) {
  const [idx, setIdx] = useState(0);
  const sx = useRef(null);
  const acc = accounts[idx];

  return (
    <div style={{ display:"flex",flexDirection:"column",gap:16 }}>
      <p style={{ textAlign:"center",color:"var(--text3)",fontSize:13,fontWeight:500 }}>
        Tap to sign in instantly
      </p>

      {/* Carousel */}
      <div style={{ position:"relative",height:172 }}
        onTouchStart={e=>{ sx.current=e.touches[0].clientX; }}
        onTouchEnd={e=>{
          if (!sx.current) return;
          const dx=e.changedTouches[0].clientX-sx.current; sx.current=null;
          if (dx<-44) setIdx(i=>Math.min(i+1,accounts.length-1));
          if (dx>44)  setIdx(i=>Math.max(i-1,0));
        }}>
        {accounts.map((a,i)=>{
          const off=i-idx;
          return (
            <div key={a.email}
              onClick={()=>off===0?onSelect(a):setIdx(i)}
              style={{
                position:"absolute",inset:0,
                display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:10,
                background:off===0?"var(--bg2)":"var(--bg3)",
                border:`2px solid ${off===0?"var(--accent)":"var(--border)"}`,
                borderRadius:18,padding:20,cursor:"pointer",
                transform:`translateX(${off*108}%) scale(${off===0?1:0.86})`,
                opacity:Math.abs(off)>1?0:off===0?1:0.38,
                zIndex:off===0?10:5,
                transition:"all 0.26s cubic-bezier(0.34,1.4,0.64,1)",
                boxShadow:off===0?"var(--shadow)":"none",
              }}>
              <div style={{ width:54,height:54,borderRadius:"50%",background:"linear-gradient(135deg,var(--accent),#8B3A1C)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:21,fontWeight:800,color:"#fff",overflow:"hidden",position:"relative" }}>
                {a.photoURL?<img src={a.photoURL} alt="" style={{ width:"100%",height:"100%",objectFit:"cover" }}/>:a.name?.[0]?.toUpperCase()}
              </div>
              <div style={{ textAlign:"center" }}>
                <div style={{ fontWeight:700,fontSize:16,color:"var(--text)" }}>{a.name}</div>
                <div style={{ color:"var(--text3)",fontSize:12,fontWeight:500 }}>@{a.username}</div>
              </div>
              {/* Remove button — only on active card */}
              {off===0&&(
                <button
                  onClick={e=>{e.stopPropagation();onRemove(a);}}
                  style={{ position:"absolute",top:8,right:10,background:"none",border:"none",color:"var(--text3)",cursor:"pointer",fontSize:16,lineHeight:1,padding:4 }}
                  title="Remove saved account">
                  ×
                </button>
              )}
            </div>
          );
        })}
        {accounts.length>1&&(
          <div style={{ position:"absolute",bottom:-14,width:"100%",display:"flex",justifyContent:"center",gap:5 }}>
            {accounts.map((_,i)=>(
              <div key={i} style={{ width:i===idx?18:6,height:5,borderRadius:3,background:i===idx?"var(--accent)":"var(--border)",transition:"all 0.2s" }}/>
            ))}
          </div>
        )}
      </div>

      {/* One-tap sign in — NO password */}
      <button className="primary" onClick={()=>onSelect(acc)} style={{ marginTop:10 }}>
        Sign in as {acc?.name}
      </button>
      <button onClick={onNew}
        style={{ width:"100%",padding:"13px 0",background:"transparent",border:"1.5px solid var(--border)",borderRadius:13,color:"var(--text2)",fontWeight:600,fontSize:14,cursor:"pointer",fontFamily:"inherit" }}>
        Use different account
      </button>
    </div>
  );
}

/* ── Main Auth ──────────────────────────────────────────── */
export default function Auth() {
  const nav = useNavigate();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ username:"", password:"", displayName:"" });
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState([]);

  useEffect(()=>{
    const s=JSON.parse(localStorage.getItem("veil_accounts")||"[]");
    setSaved(s);
    if (s.length>0) setMode("accounts");
  },[]);

  const persistSaved = useCallback(list=>{
    setSaved(list);
    localStorage.setItem("veil_accounts",JSON.stringify(list));
  },[]);

  const saveAcc = useCallback(acc=>{
    const s=JSON.parse(localStorage.getItem("veil_accounts")||"[]");
    const u=[acc,...s.filter(a=>a.email!==acc.email)].slice(0,5);
    persistSaved(u);
  },[persistSaved]);

  const removeAcc = useCallback(acc=>{
    const s=JSON.parse(localStorage.getItem("veil_accounts")||"[]");
    const u=s.filter(a=>a.email!==acc.email);
    persistSaved(u);
    // If no saved accounts left, go to normal login screen
    if (u.length===0) setMode("login");
  },[persistSaved]);

  /* ── Saved account: sign in WITHOUT password ──────────── */
  const loginSaved = async acc=>{
    setLoading(true);
    try {
      // We stored the password token in localStorage on first login
      // Try signing in silently — Firebase keeps the session alive
      // If session expired, we need the password
      const email = `${acc.username}@veil.app`;

      // Check if Firebase already has an active session for this user
      if (auth.currentUser?.email === email) {
        nav("/home");
        setLoading(false);
        return;
      }

      // Try with stored password if available
      const storedPw = localStorage.getItem(`veil_pw_${acc.username}`);
      if (storedPw) {
        await signInWithEmailAndPassword(auth, email, storedPw);
        nav("/home");
      } else {
        // No stored password — ask once, then save it
        const pw = window.prompt(`Enter password for @${acc.username} (one more time to save it):`);
        if (!pw) { setLoading(false); return; }
        await signInWithEmailAndPassword(auth, email, pw);
        localStorage.setItem(`veil_pw_${acc.username}`, pw);
        nav("/home");
      }
    } catch(err) {
      // Session/token invalid — clear stored pw and ask again
      localStorage.removeItem(`veil_pw_${acc.username}`);
      toast.error("Session expired — please use the login page");
      removeAcc(acc);
      setMode("login");
    }
    setLoading(false);
  };

  /* ── Regular login ──────────────────────────────────────── */
  const login = async ()=>{
    if (!form.username.trim()||!form.password) { toast.error("Enter username and password"); return; }
    setLoading(true);
    try {
      const uname=form.username.trim().toLowerCase();
      const snap=await getDocs(query(collection(db,"users"),where("username","==",uname)));
      if (snap.empty) { toast.error("No account with that username"); setLoading(false); return; }
      const ud=snap.docs[0].data();
      if (ud.banned) { toast.error("This account has been suspended"); setLoading(false); return; }

      const email=`${uname}@veil.app`;
      try {
        await signInWithEmailAndPassword(auth,email,form.password);
      } catch {
        if (ud.email&&ud.email!==email) {
          await signInWithEmailAndPassword(auth,ud.email,form.password);
        } else throw new Error("wrong-password");
      }

      // Save account + store password for future passwordless login
      localStorage.setItem(`veil_pw_${uname}`, form.password);
      saveAcc({ email, name:ud.displayName, username:ud.username, photoURL:ud.photoURL||"" });
      nav("/home");
    } catch(err) {
      if (err.code==="auth/wrong-password"||err.code==="auth/invalid-credential"||err.message==="wrong-password") {
        toast.error("Wrong password — try again");
      } else if (err.code==="auth/too-many-requests") {
        toast.error("Too many attempts — wait a few minutes");
      } else if (err.code==="auth/network-request-failed") {
        toast.error("No internet connection");
      } else {
        toast.error("Login failed — check username and password");
      }
    }
    setLoading(false);
  };

  /* ── Register ───────────────────────────────────────────── */
  const register = async ()=>{
    const {username,password,displayName}=form;
    if (!username.trim()||!password||!displayName.trim()) { toast.error("Please fill all fields"); return; }
    if (password.length<6) { toast.error("Password must be at least 6 characters"); return; }
    const uname=username.trim().toLowerCase().replace(/[^a-z0-9_.]/g,"");
    if (!uname) { toast.error("Invalid username — use letters, numbers, _ only"); return; }
    setLoading(true);
    let cred=null;
    try {
      const email=`${uname}@veil.app`;
      cred=await createUserWithEmailAndPassword(auth,email,password);
      const snap=await getDocs(query(collection(db,"users"),where("username","==",uname)));
      if (!snap.empty) {
        await cred.user.delete().catch(()=>{});
        toast.error("Username already taken — try another");
        setLoading(false); return;
      }
      await updateProfile(cred.user,{ displayName:displayName.trim() });
      await setDoc(doc(db,"users",cred.user.uid),{
        uid:cred.user.uid, email, username:uname,
        displayName:displayName.trim(),
        displayNameLower:displayName.trim().toLowerCase(),
        photoURL:"", bio:"", createdAt:serverTimestamp(), online:false
      });
      localStorage.setItem(`veil_pw_${uname}`, password);
      saveAcc({ email, name:displayName.trim(), username:uname, photoURL:"" });
      nav("/home");
    } catch(err) {
      if (cred?.user) { try { await cred.user.delete(); } catch {} }
      if (err.code==="auth/email-already-in-use") toast.error("Username already taken");
      else toast.error(err.message||"Registration failed");
    }
    setLoading(false);
  };

  const setField=useCallback((k,v)=>setForm(p=>({...p,[k]:v})),[]);
  const onEnterLogin=useCallback(e=>{if(e.key==="Enter")login();},[form]); // eslint-disable-line
  const onEnterReg=useCallback(e=>{if(e.key==="Enter")register();},[form]); // eslint-disable-line

  return (
    <div style={{ height:"100dvh",position:"relative",overflow:"hidden",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"0 22px" }}>
      <AuthBG/>
      <div style={{ position:"relative",zIndex:10,width:"100%",maxWidth:356 }}>

        {/* Logo */}
        <div style={{ textAlign:"center",marginBottom:28 }}>
          <div style={{ display:"inline-flex",alignItems:"center",justifyContent:"center",width:64,height:64,borderRadius:18,background:"var(--accent)",boxShadow:"0 8px 24px rgba(184,92,56,0.35)",marginBottom:13 }}>
            <svg width="32" height="32" viewBox="0 0 100 100">
              <ellipse cx="50" cy="50" rx="31" ry="17" fill="none" stroke="#fff" strokeWidth="5"/>
              <circle cx="50" cy="50" r="10" fill="#fff"/>
              <circle cx="50" cy="50" r="4.5" fill="var(--accent)"/>
            </svg>
          </div>
          <div style={{ fontSize:30,fontWeight:900,color:"var(--text)",letterSpacing:"-1.5px",lineHeight:1 }}>veil</div>
          <div style={{ color:"var(--text3)",fontSize:11,fontWeight:600,marginTop:5,letterSpacing:"0.12em",textTransform:"uppercase" }}>Share the moment</div>
        </div>

        {/* Card */}
        <div style={{ background:"var(--bg2)",borderRadius:20,padding:"22px 20px",boxShadow:"var(--shadow-lg)",border:"1px solid var(--border)" }}>

          {mode==="accounts"&&saved.length>0?(
            <SavedPicker accounts={saved} onSelect={loginSaved} onRemove={acc=>{
              if(window.confirm(`Remove @${acc.username} from saved accounts?\nYou'll need to log in manually next time.`))
                removeAcc(acc);
            }} onNew={()=>setMode("login")}/>

          ):mode==="login"?(
            <>
              <h2 style={{ fontSize:18,fontWeight:800,color:"var(--text)",marginBottom:16,letterSpacing:"-0.4px" }}>Welcome back</h2>
              <div style={{ display:"flex",flexDirection:"column",gap:10,marginBottom:14 }}>
                <input placeholder="Username" value={form.username} onChange={e=>setField("username",e.target.value)}
                  onKeyDown={onEnterLogin} autoCapitalize="none" autoCorrect="off" autoComplete="username"/>
                <PasswordInput placeholder="Password" value={form.password}
                  onChange={e=>setField("password",e.target.value)} onKeyDown={onEnterLogin} autoComplete="current-password"/>
              </div>
              <button className="primary" onClick={login} disabled={loading}>{loading?"Signing in…":"Sign In"}</button>
              <p style={{ textAlign:"center",marginTop:14,color:"var(--text2)",fontSize:14 }}>
                New here?{" "}
                <span onClick={()=>setMode("register")} style={{ color:"var(--accent)",cursor:"pointer",fontWeight:700 }}>Create account</span>
              </p>
              {saved.length>0&&(
                <p style={{ textAlign:"center",marginTop:8,color:"var(--text3)",fontSize:13,cursor:"pointer" }}
                  onClick={()=>setMode("accounts")}>← Saved accounts</p>
              )}
            </>

          ):(
            <>
              <h2 style={{ fontSize:18,fontWeight:800,color:"var(--text)",marginBottom:4,letterSpacing:"-0.4px" }}>Join Veil</h2>
              <p style={{ color:"var(--text3)",fontSize:13,marginBottom:16 }}>Create your free account</p>
              <div style={{ display:"flex",flexDirection:"column",gap:10,marginBottom:14 }}>
                <input placeholder="Display Name" value={form.displayName}
                  onChange={e=>setField("displayName",e.target.value)} onKeyDown={onEnterReg} autoComplete="name"/>
                <input placeholder="Username  (letters, numbers, _)" value={form.username}
                  onChange={e=>setField("username",e.target.value)} onKeyDown={onEnterReg}
                  autoCapitalize="none" autoCorrect="off" autoComplete="username"/>
                <PasswordInput placeholder="Password  (6+ characters)" value={form.password}
                  onChange={e=>setField("password",e.target.value)} onKeyDown={onEnterReg} autoComplete="new-password"/>
              </div>
              <button className="primary" onClick={register} disabled={loading}>{loading?"Creating…":"Create Account"}</button>
              <p style={{ textAlign:"center",marginTop:14,color:"var(--text2)",fontSize:14 }}>
                Already a member?{" "}
                <span onClick={()=>setMode("login")} style={{ color:"var(--accent)",cursor:"pointer",fontWeight:700 }}>Sign in</span>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}