import React, { useEffect, useState, useRef } from "react";
import { collection, query, orderBy, onSnapshot, addDoc, serverTimestamp, deleteDoc, doc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

// ── Shared Cloudinary upload — uses saved cloud name & preset ──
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

async function uploadFile(file, onProgress = () => {}) {
  let cloudName = process.env.REACT_APP_CLOUDINARY_CLOUD_NAME
    || localStorage.getItem("veil_cloud_name");
  if (!cloudName || cloudName === "YOUR_CLOUD_NAME") {
    cloudName = window.prompt("One-time setup: Enter your Cloudinary Cloud Name\n(Find it at cloudinary.com → Dashboard, top-left)");
    if (!cloudName) throw new Error("No cloud name provided");
    localStorage.setItem("veil_cloud_name", cloudName.trim());
    cloudName = cloudName.trim();
  }
  let preset = process.env.REACT_APP_CLOUDINARY_PRESET
    || localStorage.getItem("veil_cloud_preset");
  if (!preset) {
    preset = window.prompt("One-time setup: Enter your Cloudinary Upload Preset\n(Must be UNSIGNED in Cloudinary Settings → Upload → Upload Presets)");
    if (!preset) throw new Error("No preset provided");
    localStorage.setItem("veil_cloud_preset", preset.trim());
    preset = preset.trim();
  }
  const isVideo = file.type?.startsWith("video");
  // Compress images before upload to prevent timeout
  const toUpload = isVideo ? file : await compressImage(file);
  const formData = new FormData();
  formData.append("file", toUpload);
  formData.append("upload_preset", preset);
  formData.append("folder", "veil_stories");
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.timeout = 60000;
    xhr.ontimeout = () => reject(new Error("Upload timed out — check your internet"));
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100)); };
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText);
        if (r.secure_url) resolve(r.secure_url);
        else {
          if (r.error?.message?.toLowerCase().includes("preset")) localStorage.removeItem("veil_cloud_preset");
          reject(new Error(r.error?.message || "Upload failed"));
        }
      } catch { reject(new Error("Bad server response")); }
    };
    xhr.onerror = () => reject(new Error("Network error — check your connection"));
    const endpoint = isVideo ? "video" : "image";
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${cloudName}/${endpoint}/upload`);
    xhr.send(formData);
  });
}

export default function Stories() {
  const [user] = useAuthState(auth);
  const [stories, setStories] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [viewProgress, setViewProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [upProgress, setUpProgress] = useState(0);
  const [viewedStories, setViewedStories] = useState(() => {
    try { return JSON.parse(localStorage.getItem("viewed_stories") || "{}"); } catch { return {}; }
  });
  const fileRef = useRef(null);
  const timerRef = useRef(null);
  const viewedStoriesRef = useRef(viewedStories);
  const viewingRef = useRef(viewing);
  useEffect(() => { viewedStoriesRef.current = viewedStories; }, [viewedStories]);
  useEffect(() => { viewingRef.current = viewing; }, [viewing]);

  useEffect(() => {
    const cutoff = Date.now() - 24 * 3600 * 1000;
    const q = query(collection(db, "stories"), orderBy("createdAt", "desc"));
    return onSnapshot(q, snap => {
      const all = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        .filter(s => {
          // Hide master account stories from regular users
          if (s.username === "veil_app") return false;
          const ms = s.createdAt?.toMillis ? s.createdAt.toMillis() : (s.createdAt?.seconds || 0) * 1000;
          return ms > cutoff;
        });
      setStories(all);
    });
  }, []);

  const grouped = {};
  stories.forEach(s => {
    if (!grouped[s.uid]) grouped[s.uid] = { uid: s.uid, username: s.username, userPhoto: s.userPhoto, items: [] };
    grouped[s.uid].items.push(s);
  });
  const groupedList = Object.values(grouped);
  const groupedListRef = useRef(groupedList);
  useEffect(() => { groupedListRef.current = groupedList; }); // always current
  const myGroup = groupedList.find(g => g.uid === user?.uid);
  const othersGroups = groupedList.filter(g => g.uid !== user?.uid);
  const isGroupViewed = (group) => group.items.every(item => viewedStories[item.id]);

  const uploadStory = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (file.size > 50 * 1024 * 1024) { toast.error("File too large (max 50MB)"); return; }
    setUploading(true); setUpProgress(0);
    const tid = toast.loading("Uploading story…");
    try {
      const url = await uploadFile(file, p => setUpProgress(p));
      const isVideo = file.type.startsWith("video");
      await addDoc(collection(db, "stories"), {
        uid: user.uid,
        username: user.displayName || "Unknown",
        userPhoto: user.photoURL || "",
        mediaUrl: url,
        mediaType: isVideo ? "video" : "image",
        createdAt: serverTimestamp(),
        views: [],
      });
      toast.success("Story posted!", { id: tid });
      // Auto-open viewer — wait for Firestore snapshot to update stories state,
      // then open using the ref which always has the freshest groupedList
      setTimeout(() => {
        const fresh = groupedListRef.current.find(g => g.uid === user.uid);
        if (fresh) openGroup(fresh);
      }, 800);
    } catch (err) {
      toast.error(err.message || "Upload failed", { id: tid });
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  const openGroup = (group) => {
    clearInterval(timerRef.current);
    setViewing({ group, idx: 0 });
    setViewProgress(0);
  };

  useEffect(() => {
    if (!viewing) { clearInterval(timerRef.current); return; }
    const item = viewing.group.items[viewing.idx];
    if (item) {
      const newViewed = { ...viewedStoriesRef.current, [item.id]: true };
      setViewedStories(newViewed);
      localStorage.setItem("viewed_stories", JSON.stringify(newViewed));
    }
    clearInterval(timerRef.current);
    const duration = item?.mediaType === "video" ? 15000 : 5000;
    const step = 100 / (duration / 100);
    setViewProgress(0);
    timerRef.current = setInterval(() => {
      setViewProgress(p => {
        if (p >= 100) {
          clearInterval(timerRef.current);
          const nextIdx = viewingRef.current.idx + 1;
          if (nextIdx < viewingRef.current.group.items.length) setViewing(v => ({ ...v, idx: nextIdx }));
          else setViewing(null);
          return 0;
        }
        return p + step;
      });
    }, 100);
    return () => clearInterval(timerRef.current);
  }, [viewing?.group.uid, viewing?.idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const deleteStory = async (storyId) => {
    await deleteDoc(doc(db, "stories", storyId)).catch(() => {});
    toast.success("Story deleted");
    setViewing(null);
  };

  const Dot = ({ active, viewed }) => (
    <div style={{ flex: 1, height: 2.5, borderRadius: 2, background: active ? "#fff" : viewed ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.28)", overflow: "hidden" }}>
      {active && <div style={{ height: "100%", width: `${viewProgress}%`, background: "#fff", transition: "none" }} />}
    </div>
  );

  const StoryBubble = ({ group, onOpen }) => {
    const viewed = isGroupViewed(group);
    const isMe = group.uid === user?.uid;
    return (
      <div onClick={onOpen} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, flexShrink: 0, width: 70, cursor: "pointer" }}>
        <div style={{ width: 58, height: 58, borderRadius: "50%", padding: 2.5, background: viewed ? "var(--border)" : "linear-gradient(135deg,#B85C38,#E8925A)", flexShrink: 0 }}>
          <div style={{ width: "100%", height: "100%", borderRadius: "50%", overflow: "hidden", background: "var(--bg3)", border: "2px solid var(--bg2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "var(--text3)" }}>
            {group.userPhoto
              ? <img src={group.userPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : group.username?.[0]?.toUpperCase()
            }
          </div>
        </div>
        <span style={{ fontSize: 10.5, color: "var(--text2)", fontWeight: isMe ? 700 : 500, textAlign: "center", maxWidth: 64, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {isMe ? "My Story" : group.username?.split(" ")[0]}
        </span>
      </div>
    );
  };

  return (
    <div style={{ height: "100%", background: "var(--bg)", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ padding: "calc(env(safe-area-inset-top, 44px) + 6px) 20px 14px", flexShrink: 0, background: "var(--bg2)", borderBottom: "0.5px solid var(--border)" }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: "-0.8px", color: "var(--text)", marginBottom: 14 }}>Stories</h1>
        <div style={{ display: "flex", gap: 4, overflowX: "auto", paddingBottom: 2 }}>
          {/* Add story bubble */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, flexShrink: 0, width: 70 }}>
            <label style={{ cursor: uploading ? "not-allowed" : "pointer", width: 58, height: 58, borderRadius: "50%", background: "var(--bg3)", border: "2px dashed var(--border2)", display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
              {uploading
                ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>
                : <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              }
              <input ref={fileRef} type="file" accept="image/*,video/*" onChange={uploadStory} disabled={uploading} style={{ display: "none" }} />
            </label>
            <span style={{ fontSize: 10.5, color: "var(--text3)", fontWeight: 500 }}>{uploading ? `${upProgress}%` : "Add"}</span>
          </div>

          {myGroup && <StoryBubble group={myGroup} onOpen={() => openGroup(myGroup)} />}
          {othersGroups.map(g => <StoryBubble key={g.uid} group={g} onOpen={() => openGroup(g)} />)}
        </div>
      </div>

      {/* Body */}
      <div style={{ flex: 1, overflowY: "auto", padding: "20px 20px" }}>
        {stories.length === 0 && !uploading && (
          <div style={{ textAlign: "center", padding: "50px 0", color: "var(--text3)" }}>
            <div style={{ fontSize: 44, marginBottom: 14 }}>⭕</div>
            <p style={{ fontSize: 15, fontWeight: 600, color: "var(--text2)", marginBottom: 5 }}>No stories yet</p>
            <p style={{ fontSize: 13 }}>Be the first — tap Add above</p>
          </div>
        )}
        {groupedList.map(group => (
          <div key={group.uid} onClick={() => openGroup(group)} style={{ display: "flex", alignItems: "center", gap: 13, padding: "10px 0", borderBottom: "0.5px solid var(--border)", cursor: "pointer" }}>
            <div style={{ width: 50, height: 50, borderRadius: "50%", padding: 2, background: isGroupViewed(group) ? "var(--border)" : "linear-gradient(135deg,#B85C38,#E8925A)", flexShrink: 0 }}>
              <div style={{ width: "100%", height: "100%", borderRadius: "50%", overflow: "hidden", background: "var(--bg3)", border: "2px solid var(--bg2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 700, color: "var(--text3)" }}>
                {group.userPhoto ? <img src={group.userPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : group.username?.[0]?.toUpperCase()}
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: "var(--text)" }}>{group.uid === user?.uid ? "My Story" : group.username}</div>
              <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>{group.items.length} item{group.items.length !== 1 ? "s" : ""}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Viewer */}
      {viewing && (() => {
        const { group, idx } = viewing;
        const item = group.items[idx];
        const isOwner = item?.uid === user?.uid;
        return (
          <div style={{ position: "fixed", inset: 0, zIndex: 999, background: "#000", display: "flex", flexDirection: "column" }}
            onClick={() => { clearInterval(timerRef.current); setViewing(null); }}>
            {/* Progress bars */}
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 10, padding: "calc(env(safe-area-inset-top, 44px) + 6px) 10px 8px", display: "flex", gap: 4 }}>
              {group.items.map((_, i) => <Dot key={i} active={i === idx} viewed={i < idx} />)}
            </div>
            {/* User info */}
            <div style={{ position: "absolute", top: "calc(env(safe-area-inset-top, 44px) + 34px)", left: 0, right: 0, zIndex: 10, padding: "0 14px", display: "flex", alignItems: "center", gap: 10 }}
              onClick={e => e.stopPropagation()}>
              <div style={{ width: 36, height: 36, borderRadius: "50%", overflow: "hidden", background: "rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#fff" }}>
                {group.userPhoto ? <img src={group.userPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : group.username?.[0]?.toUpperCase()}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, color: "#fff" }}>{group.username}</div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>
                  {item?.createdAt?.toDate ? item.createdAt.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
                </div>
              </div>
              {isOwner && (
                <button onClick={e => { e.stopPropagation(); deleteStory(item.id); }}
                  style={{ background: "rgba(220,38,38,0.8)", border: "none", borderRadius: 8, color: "#fff", padding: "6px 12px", cursor: "pointer", fontWeight: 700, fontSize: 12, fontFamily: "inherit" }}>
                  Delete
                </button>
              )}
              <button onClick={e => { e.stopPropagation(); clearInterval(timerRef.current); setViewing(null); }}
                style={{ background: "rgba(255,255,255,0.15)", border: "none", borderRadius: "50%", width: 32, height: 32, color: "#fff", cursor: "pointer", fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center" }}>
                ×
              </button>
            </div>

            {/* Media */}
            {item?.mediaType === "video"
              ? <video src={item.mediaUrl} autoPlay loop playsInline style={{ width: "100%", height: "100%", objectFit: "contain" }} onClick={e => e.stopPropagation()} />
              : <img src={item?.mediaUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            }

            {/* Tap prev/next areas */}
            <div style={{ position: "absolute", inset: 0, display: "flex", zIndex: 5 }}>
              <div style={{ flex: 1 }} onClick={e => { e.stopPropagation(); if (idx > 0) setViewing(v => ({ ...v, idx: idx - 1 })); else setViewing(null); }} />
              <div style={{ flex: 1 }} onClick={e => { e.stopPropagation(); if (idx < group.items.length - 1) setViewing(v => ({ ...v, idx: idx + 1 })); else setViewing(null); }} />
            </div>
          </div>
        );
      })()}
    </div>
  );
}