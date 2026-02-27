import React, { useState, useEffect, useRef, useCallback } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { auth } from "./firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import { Toaster } from "react-hot-toast";
import "./App.css";

import Auth         from "./pages/Auth";
import Home         from "./pages/Home";
import ChatRoom     from "./pages/ChatRoom";
import Friends      from "./pages/Friends";
import Settings     from "./pages/Settings";
import Splash       from "./pages/Splash";
import CreateGroup  from "./pages/CreateGroup";
import FloatingCallRoom from "./pages/FloatingCallRoom";
import { useNotifications } from "./hooks/useNotifications";

// ── Inner component — lives inside BrowserRouter ──────────
function AppRoutes({ user }) {
  const nav = useNavigate();
  const [floatingCall, setFloatingCall] = useState(null);
  // { callId, isVideo, isCaller, callerName, callerPhoto, chatId }

  // Expose navigate globally for message toast clicks
  useEffect(() => {
    window.__veilNav = nav;
    return () => { window.__veilNav = null; };
  }, [nav]);

  // Handle incoming call — show FloatingCallRoom overlay
  const handleIncomingCall = useCallback((callInfo) => {
    setFloatingCall({ ...callInfo, isCaller: false });
  }, []);

  // Listen for global event too (fallback)
  useEffect(() => {
    const handler = e => handleIncomingCall(e.detail);
    window.addEventListener("veil:show_call", handler);
    return () => window.removeEventListener("veil:show_call", handler);
  }, [handleIncomingCall]);

  // Wire notifications — passes callback so no navigation needed for calls
  useNotifications({ onIncomingCall: handleIncomingCall });

  return (
    <>
      <Routes>
        <Route path="/"             element={user ? <Navigate to="/home" /> : <Auth />} />
        <Route path="/home"         element={user ? <Home />      : <Navigate to="/" />} />
        <Route path="/chat/:chatId" element={user ? <ChatRoom onStartFloatingCall={info => setFloatingCall({ ...info, isCaller: true })} /> : <Navigate to="/" />} />
        <Route path="/friends"      element={user ? <Friends />   : <Navigate to="/" />} />
        <Route path="/settings"     element={user ? <Settings />  : <Navigate to="/" />} />
        <Route path="/create-group" element={user ? <CreateGroup /> : <Navigate to="/" />} />
        <Route path="*"             element={<Navigate to={user ? "/home" : "/"} />} />
      </Routes>

      {/* Floating call room — renders over everything, no navigation */}
      {floatingCall && (
        <FloatingCallRoom
          callId={floatingCall.callId}
          isVideo={floatingCall.isVideo}
          isCaller={floatingCall.isCaller}
          otherName={floatingCall.callerName || floatingCall.otherName || "Someone"}
          otherPhoto={floatingCall.callerPhoto || floatingCall.otherPhoto || ""}
          chatId={floatingCall.chatId}
          onClose={() => setFloatingCall(null)}
        />
      )}
    </>
  );
}

// ── App ───────────────────────────────────────────────────
function App() {
  const [user, loading] = useAuthState(auth);
  const [splashDone, setSplashDone] = useState(false);

  // Keep splash until both animation AND auth are ready
  if (!splashDone || loading) {
    return <Splash onDone={() => setSplashDone(true)} />;
  }

  return (
    <BrowserRouter>
      <Toaster position="top-center" toastOptions={{
        style: { background:"#1a2233", color:"#fff", border:"1px solid rgba(255,255,255,0.1)", borderRadius:12, fontSize:14 },
        success: { iconTheme: { primary:"#00d4aa", secondary:"#fff" } },
        duration: 2500,
      }} />
      <AppRoutes user={user} />
    </BrowserRouter>
  );
}

export default App;