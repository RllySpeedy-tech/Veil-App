import React, { useRef, useState, useCallback, useEffect } from "react";
import { collection, addDoc, serverTimestamp, getDocs, where, query, doc, updateDoc, increment } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

// ── Canvas-based capture (no react-webcam dependency issues) ──────────────
// Uses getUserMedia directly for full control over constraints

async function compressDataUrl(dataUrl, maxW = 1080, quality = 0.82) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function uploadToCloudinary(dataUrlOrBlob, onProgress) {
  let cloudName = process.env.REACT_APP_CLOUDINARY_CLOUD_NAME;
  if (!cloudName || cloudName === "YOUR_CLOUD_NAME") {
    cloudName = localStorage.getItem("veil_cloud_name");
    if (!cloudName) {
      cloudName = window.prompt("Enter your Cloudinary cloud name (one-time setup):");
      if (!cloudName) throw new Error("No cloud name");
      localStorage.setItem("veil_cloud_name", cloudName.trim());
      cloudName = cloudName.trim();
    }
  }
  let uploadPreset = process.env.REACT_APP_CLOUDINARY_PRESET || localStorage.getItem("veil_cloud_preset");
  if (!uploadPreset) {
    uploadPreset = window.prompt("Enter your Cloudinary unsigned upload preset name:");
    if (!uploadPreset) throw new Error("No preset");
    localStorage.setItem("veil_cloud_preset", uploadPreset.trim());
    uploadPreset = uploadPreset.trim();
  }

  // Compress data URL before upload to prevent timeout
  const toUpload = typeof dataUrlOrBlob === "string"
    ? await compressDataUrl(dataUrlOrBlob)
    : dataUrlOrBlob;

  const formData = new FormData();
  formData.append("file", toUpload);
  formData.append("upload_preset", uploadPreset);
  formData.append("folder", "veil");

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.timeout = 60000;
    xhr.ontimeout = () => reject(new Error("Upload timed out — check your internet"));
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100));
    };
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText);
        if (r.secure_url) resolve(r.secure_url);
        else {
          if (r.error?.message?.toLowerCase().includes("preset")) localStorage.removeItem("veil_cloud_preset");
          reject(new Error(r.error?.message || "Upload failed"));
        }
      } catch { reject(new Error("Bad response")); }
    };
    xhr.onerror = () => reject(new Error("Network error — check your connection"));
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`);
    xhr.send(formData);
  });
}

export default function Camera({ onClose }) {
  const [user] = useAuthState(auth);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [photo, setPhoto] = useState(null);       // base64 data URL
  const [facing, setFacing] = useState("user");   // "user" | "environment"
  const [zoom, setZoom] = useState(1);            // 1.0 – 5.0
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [permErr, setPermErr] = useState(false);
  const [showSend, setShowSend] = useState(false);
  const [friends, setFriends] = useState([]);
  const [camReady, setCamReady] = useState(false);

  // Pinch-to-zoom state
  const lastPinchDist = useRef(null);
  const baseZoom = useRef(1);

  // ── Start camera ─────────────────────────────────────────
  const startCamera = useCallback(async () => {
    // Stop any existing stream
    streamRef.current?.getTracks().forEach(t => t.stop());
    setCamReady(false);
    try {
      // On mobile, facingMode must be an exact constraint for rear camera to work
      const facingConstraint = facing === "environment"
        ? { exact: "environment" }
        : "user";
      const constraints = {
        video: {
          facingMode: facingConstraint,
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      };
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (exactErr) {
        // If exact rear camera fails (some devices), fall back to ideal
        if (facing === "environment") {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          });
        } else {
          throw exactErr;
        }
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        // Don't call .play() manually — the autoPlay attribute handles it
        // Calling play() here races with autoPlay and causes AbortError
        setCamReady(true);
      }
    } catch (err) {
      console.error(err);
      setPermErr(true);
    }
  }, [facing]);

  useEffect(() => {
    startCamera();
    return () => streamRef.current?.getTracks().forEach(t => t.stop());
  }, [startCamera]);

  // ── Load friends ──────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    getDocs(query(collection(db, "chats"), where("participants", "array-contains", user.uid)))
      .then(snap => setFriends(snap.docs.map(d => {
        const data = d.data();
        const oid = data.participants.find(p => p !== user.uid);
        return { chatId: d.id, uid: oid, name: data.names?.[oid] || "User", photo: data.photos?.[oid] };
      })));
  }, [user]);

  // ── Capture ───────────────────────────────────────────────
  const capture = useCallback(() => {
    const vid = videoRef.current;
    if (!vid || !camReady) return;
    const canvas = document.createElement("canvas");
    canvas.width  = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext("2d");
    // Mirror front camera on canvas too (so saved photo matches preview)
    if (facing === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(vid, 0, 0);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    setPhoto(dataUrl);
  }, [camReady, facing]);

  // ── Flip camera ───────────────────────────────────────────
  const flip = () => setFacing(f => f === "user" ? "environment" : "user");

  // ── Pinch-to-zoom handlers ────────────────────────────────
  const onTouchStart = (e) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      lastPinchDist.current = Math.hypot(dx, dy);
      baseZoom.current = Math.max(1.0, zoom);
    }
  };

  const onTouchMove = (e) => {
    if (e.touches.length === 2 && lastPinchDist.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scale = dist / lastPinchDist.current;
      const newZoom = Math.min(5, Math.max(1.0, baseZoom.current * scale));
      setZoom(newZoom);
    }
  };

  const onTouchEnd = () => { lastPinchDist.current = null; };

  // ── Upload & post ─────────────────────────────────────────
  const postToReels = async () => {
    if (!photo || !user) return;
    setUploading(true);
    try {
      const url = await uploadToCloudinary(photo, setProgress);
      await addDoc(collection(db, "reels"), {
        uid: user.uid,
        username: user.displayName || "You",
        userPhoto: user.photoURL || "",
        mediaUrl: url,
        type: "photo",
        caption: "",
        likes: 0,
        likedBy: [],
        commentCount: 0,
        createdAt: serverTimestamp(),
      });
      toast.success("Posted to Reels!");
      setPhoto(null);
      onClose?.();
    } catch (err) {
      toast.error(err.message || "Upload failed");
    }
    setUploading(false);
  };

  const sendToFriend = async (friend) => {
    if (!photo || !user) return;
    setUploading(true);
    try {
      const url = await uploadToCloudinary(photo, setProgress);
      await addDoc(collection(db, "chats", friend.chatId, "messages"), {
        text: "",
        imageUrl: url,
        uid: user.uid,
        senderName: user.displayName || "You",
        createdAt: serverTimestamp(),
        savedByUsers: [],
        type: "image",
      });
      await updateDoc(doc(db, "chats", friend.chatId), {
        lastMessage: "📷 Photo",
        lastMessageAt: serverTimestamp(),
        [`unreadCounts.${friend.uid}`]: increment(1),
      });
      toast.success(`Sent to ${friend.name}!`);
      setShowSend(false);
      setPhoto(null);
      onClose?.();
    } catch (err) {
      toast.error(err.message || "Failed to send");
    }
    setUploading(false);
  };

  // ── Permission error screen ───────────────────────────────
  if (permErr) return (
    <div style={{ height: "100dvh", background: "#000", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, padding: 36, textAlign: "center" }}>
      <div style={{ fontSize: 56 }}>📷</div>
      <p style={{ color: "rgba(255,255,255,0.65)", fontSize: 15, lineHeight: 1.75 }}>
        Camera access denied.<br />
        Allow camera in your browser settings, then reload.
      </p>
      <button onClick={() => { setPermErr(false); startCamera(); }}
        style={{ padding: "13px 32px", background: "linear-gradient(135deg,#00b894,#0099ff)", border: "none", borderRadius: 24, color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 15 }}>
        Try Again
      </button>
      <button onClick={onClose}
        style={{ padding: "11px 24px", background: "transparent", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 24, color: "rgba(255,255,255,0.45)", cursor: "pointer", fontFamily: "inherit" }}>
        Go Back
      </button>
    </div>
  );

  // ── Photo preview screen ──────────────────────────────────
  if (photo) return (
    <div style={{ height: "100dvh", background: "#000", position: "relative", overflow: "hidden" }}>
      <img src={photo} alt="preview" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(transparent 55%, rgba(0,0,0,0.88))" }} />

      {/* Close */}
      <button onClick={() => setPhoto(null)}
        style={{ position: "absolute", top: 52, left: 16, zIndex: 20, background: "rgba(0,0,0,0.55)", border: "none", color: "#fff", width: 38, height: 38, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>

      {uploading && (
        <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", background: "rgba(0,0,0,0.88)", borderRadius: 18, padding: "22px 32px", textAlign: "center", minWidth: 180 }}>
          <div style={{ fontSize: 13, color: "#fff", marginBottom: 12 }}>Uploading… {progress}%</div>
          <div style={{ height: 4, background: "rgba(255,255,255,0.1)", borderRadius: 2 }}>
            <div style={{ height: "100%", width: progress + "%", background: "linear-gradient(90deg,#00b894,#0099ff)", borderRadius: 2, transition: "width 0.3s" }} />
          </div>
        </div>
      )}

      {showSend ? (
        <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.93)", display: "flex", flexDirection: "column", zIndex: 20 }}>
          <div style={{ padding: "52px 20px 16px", display: "flex", alignItems: "center", gap: 12 }}>
            <button onClick={() => setShowSend(false)} style={{ background: "none", border: "none", color: "#fff", fontSize: 24, cursor: "pointer" }}>←</button>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: "#fff" }}>Send to…</h2>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "0 20px" }}>
            {friends.length === 0 && (
              <p style={{ color: "rgba(255,255,255,0.35)", textAlign: "center", marginTop: 60, lineHeight: 1.7 }}>
                No friends yet.<br />Add some in the Find Friends section!
              </p>
            )}
            {friends.map(f => (
              <div key={f.uid} onClick={() => sendToFriend(f)}
                style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 0", borderBottom: "1px solid rgba(255,255,255,0.07)", cursor: "pointer" }}>
                <div style={{ width: 48, height: 48, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#00b894,#0099ff)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                  {f.photo ? <img src={f.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : f.name[0]?.toUpperCase()}
                </div>
                <span style={{ fontWeight: 700, fontSize: 15, color: "#fff" }}>{f.name}</span>
                <span style={{ marginLeft: "auto", color: "rgba(0,212,170,0.7)", fontSize: 13 }}>Send ↗</span>
              </div>
            ))}
          </div>
        </div>
      ) : !uploading && (
        <div style={{ position: "absolute", bottom: 44, left: 0, right: 0, padding: "0 22px", display: "flex", gap: 10 }}>
          <button onClick={() => setPhoto(null)}
            style={{ flex: 1, padding: 14, background: "rgba(255,68,68,0.15)", border: "1px solid rgba(255,68,68,0.4)", borderRadius: 14, color: "#ff4444", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
            Discard
          </button>
          <button onClick={() => setShowSend(true)}
            style={{ flex: 1, padding: 14, background: "rgba(0,212,170,0.15)", border: "1px solid rgba(0,212,170,0.35)", borderRadius: 14, color: "#00d4aa", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
            Send ↗
          </button>
          <button onClick={postToReels}
            style={{ flex: 1, padding: 14, background: "linear-gradient(135deg,#00b894,#0099ff)", border: "none", borderRadius: 14, color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
            Post
          </button>
        </div>
      )}
    </div>
  );

  // ── Live camera viewfinder ────────────────────────────────
  return (
    <div
      style={{ height: "100dvh", background: "#000", position: "relative", overflow: "hidden", touchAction: "none" }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}>

      {/* Video — mirrored for front cam, zoomed via CSS scale */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          // Mirror front camera so it feels natural
          transform: `${facing === "user" ? "scaleX(-1) " : ""}scale(${zoom})`,
          transformOrigin: "center center",
        }}
      />

      {/* Dark vignette at bottom */}
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(transparent 70%, rgba(0,0,0,0.65))", pointerEvents: "none" }} />

      {/* Close button — top left */}
      <button onClick={onClose}
        style={{ position: "absolute", top: 52, left: 16, zIndex: 20, background: "rgba(0,0,0,0.45)", border: "none", color: "#fff", width: 38, height: 38, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>

      {/* Flip button — top right */}
      <button onClick={flip}
        style={{ position: "absolute", top: 52, right: 16, zIndex: 20, background: "rgba(0,0,0,0.45)", border: "none", color: "#fff", width: 38, height: 38, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="1 4 1 10 7 10"/><polyline points="23 20 23 14 17 14"/><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10M23 14l-4.64 4.36A9 9 0 0 1 3.51 15"/></svg>
      </button>

      {/* Zoom indicator — subtle, only when zoomed in */}
      {zoom > 1.05 && (
        <div style={{ position: "absolute", top: 52, left: "50%", transform: "translateX(-50%)", background: "rgba(0,0,0,0.45)", borderRadius: 20, padding: "4px 12px", color: "#fff", fontSize: 13, fontWeight: 700, zIndex: 20 }}>
          {zoom.toFixed(1)}×
        </div>
      )}

      {/* Shutter */}
      <div style={{ position: "absolute", bottom: 52, width: "100%", display: "flex", justifyContent: "center", zIndex: 20 }}>
        <button
          onClick={capture}
          onPointerDown={e => e.currentTarget.style.transform = "scale(0.88)"}
          onPointerUp={e => e.currentTarget.style.transform = "scale(1)"}
          style={{ width: 80, height: 80, borderRadius: "50%", border: "5px solid rgba(255,255,255,0.92)", background: "rgba(255,255,255,0.18)", cursor: "pointer", transition: "transform 0.1s" }}
        />
      </div>
    </div>
  );
}