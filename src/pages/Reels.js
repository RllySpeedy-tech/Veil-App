import React, { useEffect, useState, useRef, useCallback } from "react";
import {
  collection, query, orderBy, onSnapshot, addDoc, serverTimestamp,
  updateDoc, doc, arrayUnion, arrayRemove, deleteDoc, getDocs,
  where, increment
} from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

function timeAgo(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const s = Math.floor((Date.now() - d) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return Math.floor(s / 86400) + "d";
}

async function uploadFile(file, onProgress) {
  let cloudName = process.env.REACT_APP_CLOUDINARY_CLOUD_NAME;
  if (!cloudName || cloudName === "YOUR_CLOUD_NAME") {
    cloudName = localStorage.getItem("veil_cloud_name");
    if (!cloudName) {
      cloudName = window.prompt("Enter your Cloudinary cloud name (one-time setup):");
      if (!cloudName) throw new Error("No Cloudinary cloud name provided");
      localStorage.setItem("veil_cloud_name", cloudName);
    }
  }
  let preset = process.env.REACT_APP_CLOUDINARY_PRESET || localStorage.getItem("veil_cloud_preset");
  if (!preset) {
    preset = window.prompt("Enter your Cloudinary unsigned upload preset:");
    if (!preset) throw new Error("No upload preset provided");
    localStorage.setItem("veil_cloud_preset", preset);
  }
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", preset);
  formData.append("folder", "veil");
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100)); };
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText);
        r.secure_url ? resolve(r.secure_url) : reject(new Error(r.error?.message || "Upload failed"));
      } catch { reject(new Error("Bad server response")); }
    };
    xhr.onerror = () => reject(new Error("Network error"));
    const isVideo = file.type.startsWith("video");
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${cloudName}/${isVideo ? "video" : "image"}/upload`);
    xhr.send(formData);
  });
}

// ── Comments Sheet ───────────────────────────────────────
function CommentsSheet({ reelId, onClose, onCommentDeleted }) {
  const [user] = useAuthState(auth);
  const [comments, setComments] = useState([]);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const inputRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    const q = query(collection(db, "reels", reelId, "comments"), orderBy("createdAt", "asc"));
    return onSnapshot(q, snap => {
      setComments(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    });
  }, [reelId]);

  const send = async () => {
    if (!text.trim() || !user) return;
    const msg = text.trim(); setText("");
    await addDoc(collection(db, "reels", reelId, "comments"), {
      uid: user.uid, username: user.displayName || "You",
      userPhoto: user.photoURL || "", text: msg,
      replyTo: replyTo ? { id: replyTo.id, username: replyTo.username, text: replyTo.text } : null,
      createdAt: serverTimestamp()
    });
    await updateDoc(doc(db, "reels", reelId), { commentCount: increment(1) }).catch(() => {});
    setReplyTo(null);
  };

  const deleteComment = async (cid) => {
    await deleteDoc(doc(db, "reels", reelId, "comments", cid));
    await updateDoc(doc(db, "reels", reelId), { commentCount: increment(-1) }).catch(() => {});
    onCommentDeleted?.();
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 500 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()}
        style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: "70%", background: "#111", borderRadius: "20px 20px 0 0", display: "flex", flexDirection: "column", boxShadow: "0 -4px 30px rgba(0,0,0,0.7)" }}>
        <div style={{ display: "flex", justifyContent: "center", padding: "10px 0 4px" }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: "rgba(255,255,255,0.2)" }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "0 16px 10px", alignItems: "center" }}>
          <span style={{ fontWeight: 700, fontSize: 15, color: "#fff" }}>Comments</span>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", cursor: "pointer", fontSize: 22 }}>×</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "0 16px" }}>
          {comments.length === 0 && <p style={{ color: "rgba(255,255,255,0.3)", textAlign: "center", marginTop: 40, fontSize: 14 }}>Be the first to comment</p>}
          {comments.map(c => (
            <div key={c.id} style={{ marginBottom: 16 }}>
              {c.replyTo && (
                <div style={{ marginLeft: 40, marginBottom: 4, padding: "5px 10px", background: "rgba(255,255,255,0.05)", borderRadius: 8, borderLeft: "2px solid rgba(255,255,255,0.2)" }}>
                  <span style={{ fontSize: 11, color: "rgba(255,255,255,0.4)" }}>↩ @{c.replyTo.username}: {c.replyTo.text?.slice(0, 40)}</span>
                </div>
              )}
              <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <div style={{ width: 34, height: 34, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800, color: "#fff" }}>
                  {c.userPhoto ? <img src={c.userPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : c.username?.[0]?.toUpperCase()}
                </div>
                <div style={{ flex: 1 }}>
                  <span style={{ fontWeight: 700, fontSize: 13, color: "#fff", marginRight: 8 }}>{c.username}</span>
                  <span style={{ fontSize: 10, color: "rgba(255,255,255,0.35)" }}>{timeAgo(c.createdAt)}</span>
                  <p style={{ fontSize: 14, color: "rgba(255,255,255,0.9)", lineHeight: 1.45, margin: "3px 0" }}>{c.text}</p>
                  <button onClick={() => { setReplyTo(c); inputRef.current?.focus(); }} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.4)", fontSize: 11, cursor: "pointer", padding: 0, fontFamily: "inherit" }}>Reply</button>
                </div>
                {c.uid === user?.uid && (
                  <button onClick={() => deleteComment(c.id)} style={{ background: "none", border: "none", color: "rgba(255,100,100,0.6)", cursor: "pointer" }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
                  </button>
                )}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
        {replyTo && (
          <div style={{ padding: "6px 14px", background: "rgba(255,255,255,0.06)", borderTop: "1px solid rgba(255,255,255,0.08)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>↩ Replying to @{replyTo.username}</span>
            <button onClick={() => setReplyTo(null)} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.4)", cursor: "pointer" }}>×</button>
          </div>
        )}
        <div style={{ padding: "10px 14px 28px", display: "flex", gap: 10, alignItems: "center", borderTop: "0.5px solid rgba(255,255,255,0.07)" }}>
          <div style={{ width: 32, height: 32, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800, color: "#fff" }}>
            {auth.currentUser?.photoURL ? <img src={auth.currentUser.photoURL} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : auth.currentUser?.displayName?.[0]?.toUpperCase()}
          </div>
          <input ref={inputRef} placeholder="Add a comment…" value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); send(); } }}
            style={{ flex: 1, background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 22, padding: "9px 14px", color: "#fff", fontSize: 14, outline: "none", fontFamily: "inherit" }}
          />
          <button onClick={send} disabled={!text.trim()} style={{ background: "none", border: "none", cursor: text.trim() ? "pointer" : "default", color: text.trim() ? "#0095f6" : "rgba(255,255,255,0.25)", fontWeight: 700, fontSize: 14, fontFamily: "inherit" }}>Post</button>
        </div>
      </div>
    </div>
  );
}

// ── Send Sheet ───────────────────────────────────────────
function SendSheet({ reel, onClose }) {
  const [user] = useAuthState(auth);
  const [friends, setFriends] = useState([]);
  const [sent, setSent] = useState({});

  useEffect(() => {
    if (!user) return;
    getDocs(query(collection(db, "chats"), where("participants", "array-contains", user.uid))).then(snap => {
      setFriends(snap.docs.map(d => {
        const data = d.data();
        const oid = data.participants.find(p => p !== user.uid);
        return { chatId: d.id, uid: oid, name: data.names?.[oid] || "User", photo: data.photos?.[oid] };
      }).filter(f => f.uid));
    });
  }, [user]);

  const sendReel = async (friend) => {
    if (!user) return;
    await addDoc(collection(db, "chats", friend.chatId, "messages"), {
      text: "", reelUrl: reel.mediaUrl, reelType: reel.type, reelCaption: reel.caption,
      uid: user.uid, senderName: user.displayName || "You",
      createdAt: serverTimestamp(), savedByUsers: [], type: "reel"
    });
    await updateDoc(doc(db, "chats", friend.chatId), {
      lastMessage: "📎 Reel", lastMessageAt: serverTimestamp(),
      [`unreadCounts.${friend.uid}`]: increment(1)
    });
    setSent(s => ({ ...s, [friend.uid]: true }));
    toast.success(`Sent to ${friend.name}!`);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 500 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()}
        style={{ position: "absolute", bottom: 0, left: 0, right: 0, maxHeight: "55%", background: "#111", borderRadius: "20px 20px 0 0", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", justifyContent: "center", padding: "10px 0 4px" }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: "rgba(255,255,255,0.2)" }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "0 16px 10px" }}>
          <span style={{ fontWeight: 700, fontSize: 15, color: "#fff" }}>Send to…</span>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", cursor: "pointer", fontSize: 22 }}>×</button>
        </div>
        <div style={{ overflowY: "auto", padding: "0 16px 32px" }}>
          {friends.length === 0 && <p style={{ color: "rgba(255,255,255,0.3)", textAlign: "center", marginTop: 20 }}>No friends yet</p>}
          {friends.map(f => (
            <div key={f.uid} style={{ display: "flex", alignItems: "center", gap: 14, padding: "11px 0", borderBottom: "0.5px solid rgba(255,255,255,0.06)" }}>
              <div style={{ width: 44, height: 44, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#833ab4,#fd1d1d)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 800, color: "#fff" }}>
                {f.photo ? <img src={f.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : f.name[0]?.toUpperCase()}
              </div>
              <span style={{ flex: 1, fontWeight: 600, color: "#fff", fontSize: 14 }}>{f.name}</span>
              <button onClick={() => sendReel(f)} style={{ padding: "7px 18px", borderRadius: 8, background: sent[f.uid] ? "rgba(255,255,255,0.1)" : "#0095f6", border: "none", color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: 13, fontFamily: "inherit" }}>
                {sent[f.uid] ? "Sent ✓" : "Send"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


// ── Music Picker ─────────────────────────────────────────
function MusicPicker({ onSelect, onClose }) {
  const [query, setQuery]     = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState(null); // { track, audioEl, start, end, duration }
  const [cropping, setCropping] = useState(null); // same shape as preview
  const audioRef = useRef(null);
  const cropAudio = useRef(null);

  const search = async () => {
    if (!query.trim()) return;
    setLoading(true);
    try {
      // Use iTunes search API (no key needed, CORS-friendly)
      const res = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=12&entity=song`
      );
      const data = await res.json();
      setResults(data.results || []);
    } catch {
      // Fallback: try Deezer via CORS proxy
      try {
        const res = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=12`)}`);
        const wrap = await res.json();
        const data = JSON.parse(wrap.contents);
        setResults((data.data || []).map(t => ({
          trackId:    t.id,
          trackName:  t.title,
          artistName: t.artist?.name,
          artworkUrl100: t.album?.cover_small,
          previewUrl: t.preview,
        })));
      } catch { setResults([]); }
    }
    setLoading(false);
  };

  const startPreview = (track) => {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    const audio = new Audio(track.previewUrl);
    audio.crossOrigin = "anonymous";
    audioRef.current = audio;
    audio.play().catch(() => {});
    setPreview({ track, audio, start: 0, end: 30, duration: 30 });
  };

  const openCrop = (track) => {
    if (audioRef.current) { audioRef.current.pause(); }
    if (cropAudio.current) { cropAudio.current.pause(); }
    const audio = new Audio(track.previewUrl);
    audio.crossOrigin = "anonymous";
    cropAudio.current = audio;
    setCropping({ track, audio, start: 0, end: 15, duration: 30 });
  };

  const applyCrop = () => {
    if (!cropping) return;
    onSelect({ ...cropping.track, cropStart: cropping.start, cropEnd: cropping.end });
    if (cropAudio.current) { cropAudio.current.pause(); }
    if (audioRef.current) { audioRef.current.pause(); }
    onClose();
  };

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      cropAudio.current?.pause();
    };
  }, []);

  // Waveform crop slider
  const WaveformCrop = ({ cropping, setCropping }) => {
    const barCount = 40;
    const bars = Array.from({ length: barCount }, (_, i) =>
      4 + Math.abs(Math.sin(i * 0.7 + cropping.track.trackId % 10)) * 22
    );
    const pctStart = (cropping.start / cropping.duration) * 100;
    const pctEnd   = (cropping.end   / cropping.duration) * 100;
    const [playing, setPlaying] = useState(false);

    const playSnippet = () => {
      const a = cropAudio.current;
      if (!a) return;
      a.currentTime = cropping.start;
      a.play().catch(() => {});
      setPlaying(true);
      const stopAt = cropping.end;
      const check = setInterval(() => {
        if (a.currentTime >= stopAt) { a.pause(); setPlaying(false); clearInterval(check); }
      }, 100);
      // clean up if unmounted
      a.onended = () => { setPlaying(false); clearInterval(check); };
    };

    return (
      <div style={{ marginTop: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <div style={{ width: 40, height: 40, borderRadius: 8, overflow: "hidden", flexShrink: 0 }}>
            <img src={cropping.track.artworkUrl100} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cropping.track.trackName}</div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>{cropping.track.artistName}</div>
          </div>
          <button onClick={playSnippet} style={{ background: playing ? "#22C55E" : "rgba(255,255,255,0.15)", border: "none", borderRadius: "50%", width: 34, height: 34, color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            {playing
              ? <svg width="12" height="12" viewBox="0 0 24 24" fill="#fff"><rect x="4" y="4" width="16" height="16" rx="1"/></svg>
              : <svg width="12" height="12" viewBox="0 0 24 24" fill="#fff"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            }
          </button>
        </div>

        {/* Waveform */}
        <div style={{ position: "relative", height: 50, margin: "0 0 8px" }}>
          {/* Dimmed outside selection */}
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", gap: 1.5, padding: "0 2px" }}>
            {bars.map((h, i) => {
              const pct = (i / barCount) * 100;
              const inSel = pct >= pctStart && pct <= pctEnd;
              return <div key={i} style={{ flex: 1, height: h, borderRadius: 2, background: inSel ? "#fff" : "rgba(255,255,255,0.2)", transition: "background 0.1s" }} />;
            })}
          </div>
          {/* Selection bracket */}
          <div style={{ position: "absolute", top: 0, bottom: 0, left: pctStart + "%", right: (100 - pctEnd) + "%", border: "2px solid #fcb045", borderRadius: 4, pointerEvents: "none" }} />
        </div>

        {/* Dual range sliders */}
        <div style={{ position: "relative", height: 18, marginBottom: 6 }}>
          <input type="range" min={0} max={cropping.duration} step={0.5} value={cropping.start}
            onChange={e => { const v = Math.min(+e.target.value, cropping.end - 2); setCropping(c => ({ ...c, start: v })); }}
            style={{ position: "absolute", width: "100%", height: 4, appearance: "none", background: "transparent", outline: "none", zIndex: 2 }}
          />
          <input type="range" min={0} max={cropping.duration} step={0.5} value={cropping.end}
            onChange={e => { const v = Math.max(+e.target.value, cropping.start + 2); setCropping(c => ({ ...c, end: v })); }}
            style={{ position: "absolute", width: "100%", height: 4, appearance: "none", background: "transparent", outline: "none", zIndex: 2 }}
          />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "rgba(255,255,255,0.5)" }}>
          <span>{cropping.start.toFixed(1)}s</span>
          <span>{(cropping.end - cropping.start).toFixed(1)}s selected</span>
          <span>{cropping.end.toFixed(1)}s</span>
        </div>

        <button onClick={applyCrop} style={{ width: "100%", marginTop: 14, padding: "12px 0", background: "linear-gradient(90deg,#833ab4,#fd1d1d,#fcb045)", border: "none", borderRadius: 12, color: "#fff", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit" }}>
          ✅ Use this clip
        </button>
      </div>
    );
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(0,0,0,0.92)", display: "flex", alignItems: "flex-end" }}>
      <div style={{ width: "100%", background: "#111", borderRadius: "20px 20px 0 0", maxHeight: "85dvh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Handle + header */}
        <div style={{ padding: "10px 16px 0", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ flex: 1, display: "flex", justifyContent: "center" }}>
            <div style={{ width: 36, height: 4, borderRadius: 2, background: "rgba(255,255,255,0.2)" }} />
          </div>
          <button onClick={() => { audioRef.current?.pause(); cropAudio.current?.pause(); onClose(); }} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 22, cursor: "pointer", padding: "0 0 0 12px" }}>×</button>
        </div>
        <div style={{ padding: "8px 16px 12px", fontWeight: 800, fontSize: 16, color: "#fff" }}>🎵 Add Music</div>

        {/* Search box */}
        <div style={{ padding: "0 16px 12px", display: "flex", gap: 8 }}>
          <input
            value={query} onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === "Enter" && search()}
            placeholder="Search songs, artists…"
            style={{ flex: 1, background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 22, padding: "10px 14px", color: "#fff", fontSize: 14, outline: "none", fontFamily: "inherit" }}
          />
          <button onClick={search} disabled={loading} style={{ padding: "10px 18px", background: loading ? "rgba(255,255,255,0.1)" : "#0095f6", border: "none", borderRadius: 22, color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
            {loading ? "…" : "Search"}
          </button>
        </div>

        {/* Crop UI */}
        {cropping && (
          <div style={{ padding: "0 16px 16px", borderBottom: "0.5px solid rgba(255,255,255,0.08)" }}>
            <WaveformCrop cropping={cropping} setCropping={setCropping} />
          </div>
        )}

        {/* Results */}
        <div style={{ flex: 1, overflowY: "auto", padding: "0 16px 32px" }}>
          {!loading && results.length === 0 && (
            <p style={{ color: "rgba(255,255,255,0.3)", textAlign: "center", marginTop: 24, fontSize: 13 }}>
              Search for a song above 🎵
            </p>
          )}
          {results.map(track => (
            <div key={track.trackId} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "0.5px solid rgba(255,255,255,0.06)" }}>
              <img src={track.artworkUrl100} alt="" style={{ width: 46, height: 46, borderRadius: 8, objectFit: "cover", flexShrink: 0, background: "#222" }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{track.trackName}</div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", marginTop: 2 }}>{track.artistName}</div>
              </div>
              <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                <button onClick={() => startPreview(track)} style={{ background: "rgba(255,255,255,0.1)", border: "none", borderRadius: "50%", width: 32, height: 32, color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
                  title="Preview">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="#fff"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                </button>
                <button onClick={() => openCrop(track)} style={{ background: "#0095f6", border: "none", borderRadius: 20, padding: "6px 12px", color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                  Crop & Use
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Caption Modal ─────────────────────────────────────
function CaptionModal({ onPost, onCancel, uploading, progress }) {
  const [caption,      setCaption]      = useState("");
  const [showMusic,    setShowMusic]    = useState(false);
  const [selectedSong, setSelectedSong] = useState(null);

  return (
    <>
      <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(0,0,0,0.9)", display: "flex", alignItems: "flex-end" }}>
        <div style={{ width: "100%", background: "#111", borderRadius: "20px 20px 0 0", padding: "20px 20px 44px" }}>
          <h3 style={{ color: "#fff", fontSize: 16, fontWeight: 700, marginBottom: 14 }}>New Reel</h3>

          <textarea rows={3} placeholder="Write a caption… (optional)" value={caption} onChange={e => setCaption(e.target.value)}
            style={{ width: "100%", background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12, color: "#fff", fontSize: 14, padding: "10px 14px", outline: "none", fontFamily: "inherit", resize: "none", boxSizing: "border-box" }} />

          {/* Music row */}
          <button onClick={() => setShowMusic(true)} style={{ width: "100%", marginTop: 10, padding: "11px 14px", background: selectedSong ? "rgba(131,58,180,0.18)" : "rgba(255,255,255,0.06)", border: selectedSong ? "1px solid rgba(131,58,180,0.5)" : "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#fff", cursor: "pointer", textAlign: "left", fontFamily: "inherit", display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 18 }}>🎵</span>
            <span style={{ flex: 1, fontSize: 13, color: selectedSong ? "#fff" : "rgba(255,255,255,0.4)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {selectedSong ? `${selectedSong.trackName} — ${selectedSong.artistName}` : "Add music (optional)"}
            </span>
            {selectedSong && <button onClick={e => { e.stopPropagation(); setSelectedSong(null); }} style={{ background: "none", border: "none", color: "rgba(255,100,100,0.7)", cursor: "pointer", fontSize: 16, padding: 0 }}>×</button>}
          </button>

          {uploading && (
            <div style={{ marginTop: 12 }}>
              <div style={{ height: 3, background: "rgba(255,255,255,0.1)", borderRadius: 2 }}>
                <div style={{ height: "100%", width: progress + "%", background: "linear-gradient(90deg,#833ab4,#fd1d1d,#fcb045)", borderRadius: 2, transition: "width 0.3s" }} />
              </div>
              <p style={{ textAlign: "center", color: "rgba(255,255,255,0.5)", fontSize: 12, marginTop: 6 }}>Uploading {progress}%…</p>
            </div>
          )}

          <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
            <button onClick={onCancel} style={{ flex: 1, padding: 13, background: "transparent", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 12, color: "rgba(255,255,255,0.6)", cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
            <button onClick={() => onPost(caption, selectedSong)} disabled={uploading} style={{ flex: 1, padding: 13, background: "linear-gradient(90deg,#833ab4,#fd1d1d,#fcb045)", border: "none", borderRadius: 12, color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", opacity: uploading ? 0.6 : 1 }}>
              {uploading ? "Posting…" : "Share 🎬"}
            </button>
          </div>
        </div>
      </div>
      {showMusic && <MusicPicker onSelect={setSelectedSong} onClose={() => setShowMusic(false)} />}
    </>
  );
}

// ── Reel Card (Full Instagram-style) ────────────────────
function ReelCard({ reel, active, currentUser, onSwipeLeft, isTabActive = true }) {
  const vidRef      = useRef(null);
  const musicRef    = useRef(null); // Audio element for background music
  const playPromise = useRef(null);
  const [liked, setLiked]               = useState(false);
  const [likes, setLikes]               = useState(0);
  const [commentCount, setCommentCount] = useState(0);
  const [showComments, setShowComments] = useState(false);
  const [showSend, setShowSend]         = useState(false);
  const [heartAnim, setHeartAnim]       = useState(false);
  const [muted, setMuted]               = useState(false);
  const [paused, setPaused]             = useState(false);
  const [showCaption, setShowCaption]   = useState(false);
  const tapCount  = useRef(0);
  const tapTimer  = useRef(null);
  const isMaster  = currentUser?.displayName === "veil_app";
  const isOwner   = reel.uid === currentUser?.uid || isMaster;

  useEffect(() => {
    setLiked(!!(currentUser && (reel.likedBy || []).includes(currentUser.uid)));
    setLikes((reel.likedBy || []).length || reel.likes || 0);
    setCommentCount(Math.max(0, reel.commentCount || 0));
  }, [reel, currentUser]);

  // Live comment count listener — so count badge updates without feed re-mount
  useEffect(() => {
    return onSnapshot(doc(db, "reels", reel.id), snap => {
      const d = snap.data();
      if (d) setCommentCount(Math.max(0, d.commentCount || 0));
    });
  }, [reel.id]); // eslint-disable-line

  useEffect(() => {
    const vid = vidRef.current;
    if (!vid) return;
    if (active && !paused) {
      playPromise.current = vid.play();
      if (playPromise.current) playPromise.current.catch(() => {});
    } else {
      if (playPromise.current) {
        playPromise.current.then(() => { vid.pause(); if (!active) vid.currentTime = 0; }).catch(() => {});
      } else {
        vid.pause(); if (!active) vid.currentTime = 0;
      }
    }
  }, [active, paused]);

  // Background music for photo reels
  useEffect(() => {
    if (!reel.music?.previewUrl) return;
    const audio = new Audio(reel.music.previewUrl);
    audio.crossOrigin = "anonymous";
    audio.volume = 0.8;
    musicRef.current = audio;
    const start = reel.music.cropStart || 0;
    const end   = reel.music.cropEnd   || 30;
    audio.currentTime = start;
    const checkEnd = setInterval(() => {
      if (audio.currentTime >= end) { audio.currentTime = start; }
    }, 300);
    // Only auto-play if this card is active AND we're on the reels tab
    if (active && !paused && reel.type !== "video" && isTabActive) {
      audio.play().catch(() => {});
    }
    return () => { audio.pause(); clearInterval(checkEnd); musicRef.current = null; };
  }, [reel.id]); // eslint-disable-line

  // Play / pause music based on active card, pause state, AND tab visibility
  useEffect(() => {
    const audio = musicRef.current;
    if (!audio || reel.type === "video") return;
    if (active && !paused && isTabActive) {
      audio.play().catch(() => {});
    } else {
      audio.pause(); // stop whenever tab switches away or card goes inactive
    }
  }, [active, paused, reel.type, isTabActive]);

  const doLike = async () => {
    if (!currentUser) return;
    const newLiked = !liked;
    setLiked(newLiked);
    setLikes(l => newLiked ? l + 1 : Math.max(0, l - 1));
    if (newLiked) { setHeartAnim(true); setTimeout(() => setHeartAnim(false), 700); }
    await updateDoc(doc(db, "reels", reel.id), {
      likedBy: newLiked ? arrayUnion(currentUser.uid) : arrayRemove(currentUser.uid)
    }).catch(() => {});
  };

  const handleTap = (e) => {
    // Don't trigger on button taps
    if (e.target.closest("button")) return;
    tapCount.current++;
    if (tapCount.current === 2) {
      clearTimeout(tapTimer.current);
      tapCount.current = 0;
      doLike();
    } else {
      tapTimer.current = setTimeout(() => {
        tapCount.current = 0;
        // single tap = pause/unpause
        setPaused(p => !p);
      }, 260);
    }
  };

  const deleteReel = async () => {
    if (!window.confirm("Delete this reel?")) return;
    await deleteDoc(doc(db, "reels", reel.id));
  };

  const MAX_CAPTION = 80;

  return (
    <div style={{ width: "100%", height: "100%", position: "relative", background: "#000" }} onClick={handleTap}>
      <style>{`
        @keyframes heartPop{0%{opacity:0;transform:translate(-50%,-50%) scale(0.3)}40%{opacity:1;transform:translate(-50%,-50%) scale(1.4)}100%{opacity:0;transform:translate(-50%,-50%) scale(1)}}
        @keyframes igGrad{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}
      `}</style>

      {/* Media */}
      {reel.type === "video"
        ? <video ref={vidRef} src={reel.mediaUrl} loop playsInline muted={muted}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        : <img src={reel.mediaUrl} alt=""
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
      }

      {/* Bottom gradient */}
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(transparent 35%, rgba(0,0,0,0.3) 60%, rgba(0,0,0,0.85) 100%)", pointerEvents: "none" }} />

      {/* Pause indicator */}
      {paused && (
        <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: 64, height: 64, borderRadius: "50%", background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", zIndex: 5 }}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="#fff"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
        </div>
      )}

      {/* Double-tap heart */}
      {heartAnim && <div style={{ position: "absolute", top: "50%", left: "50%", fontSize: 80, pointerEvents: "none", zIndex: 10, animation: "heartPop 0.6s ease forwards" }}>❤️</div>}

      {/* ── Bottom left: user + caption ── */}
      <div style={{ position: "absolute", bottom: 80, left: 12, right: 68, zIndex: 20 }}>
        {/* Music badge */}
        {reel.music?.trackName && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, background: "rgba(0,0,0,0.5)", backdropFilter: "blur(8px)", borderRadius: 20, padding: "5px 10px", marginBottom: 8, width: "fit-content", maxWidth: "100%" }}>
            <span style={{ fontSize: 12, animation: active && !paused ? "spin 3s linear infinite" : "none", display: "inline-block" }}>🎵</span>
            <span style={{ fontSize: 11, color: "#fff", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{reel.music.trackName} · {reel.music.artistName}</span>
          </div>
        )}
        {/* User row */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 800, color: "#fff", border: "2px solid #fff", flexShrink: 0 }}>
            {reel.userPhoto ? <img src={reel.userPhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : reel.username?.[0]?.toUpperCase()}
          </div>
          <span style={{ fontWeight: 700, fontSize: 14, color: "#fff", textShadow: "0 1px 3px rgba(0,0,0,0.5)" }}>@{reel.username}</span>
          <span style={{ fontSize: 10, color: "rgba(255,255,255,0.55)", marginLeft: 2 }}>{timeAgo(reel.createdAt)}</span>
        </div>
        {/* Caption */}
        {reel.caption && (
          <div onClick={e => { e.stopPropagation(); setShowCaption(c => !c); }}>
            <p style={{ color: "rgba(255,255,255,0.92)", fontSize: 13, lineHeight: 1.5, margin: 0, textShadow: "0 1px 3px rgba(0,0,0,0.5)" }}>
              {showCaption || reel.caption.length <= MAX_CAPTION
                ? reel.caption
                : <>{reel.caption.slice(0, MAX_CAPTION)}<span style={{ color: "rgba(255,255,255,0.5)" }}> …more</span></>
              }
            </p>
          </div>
        )}
      </div>

      {/* ── Right side actions — Instagram style ── */}
      <div style={{ position: "absolute", right: 10, bottom: 80, display: "flex", flexDirection: "column", gap: 22, alignItems: "center", zIndex: 20 }} onClick={e => e.stopPropagation()}>

        {/* Like */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          <button onClick={doLike} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="30" height="30" viewBox="0 0 24 24" fill={liked ? "#ff4466" : "none"} stroke={liked ? "#ff4466" : "#fff"} strokeWidth="2" strokeLinecap="round">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
          </button>
          <span style={{ fontSize: 12, color: "#fff", fontWeight: 600 }}>{likes > 999 ? (likes/1000).toFixed(1)+"k" : likes}</span>
        </div>

        {/* Comment */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          <button onClick={() => setShowComments(true)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
          </button>
          <span style={{ fontSize: 12, color: "#fff", fontWeight: 600 }}>{commentCount}</span>
        </div>

        {/* Send / Share */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          <button onClick={() => setShowSend(true)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
              <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </div>

        {/* Mute/Unmute */}
        {reel.type === "video" && (
          <button onClick={() => setMuted(m => !m)} style={{ background: "rgba(0,0,0,0.4)", border: "none", cursor: "pointer", width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {muted
              ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
              : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
            }
          </button>
        )}

        {/* Delete (owner / master) */}
        {isOwner && (
          <button onClick={deleteReel} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255,100,100,0.9)" strokeWidth="2" strokeLinecap="round">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
            </svg>
          </button>
        )}

        {/* Rotating music disc */}
        <div style={{ width: 38, height: 38, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)", display: "flex", alignItems: "center", justifyContent: "center", animation: active && !paused ? "spin 4s linear infinite" : "none", border: "3px solid rgba(255,255,255,0.3)" }}>
          <div style={{ width: 16, height: 16, borderRadius: "50%", background: "#111", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 5, height: 5, borderRadius: "50%", background: "#fff" }} />
          </div>
        </div>
      </div>

      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>

      {showComments && <CommentsSheet reelId={reel.id} onClose={() => setShowComments(false)} onCommentDeleted={() => setCommentCount(c => Math.max(0, c - 1))} />}
      {showSend && <SendSheet reel={reel} onClose={() => setShowSend(false)} />}
    </div>
  );
}

// ── Main Reels page ──────────────────────────────────────
export default function Reels({ isTabActive = true }) {
  const [user] = useAuthState(auth);
  const [reels, setReels] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pendingFile, setPendingFile] = useState(null);
  const fileRef = useRef(null);
  const containerRef = useRef(null);

  useEffect(() => {
    const q = query(collection(db, "reels"), orderBy("createdAt", "desc"));
    return onSnapshot(q, snap =>
      setReels(snap.docs.map(d => ({ id: d.id, ...d.data() }))
        .filter(r => r.username !== "veil_app")
      )
    );
  }, []);

  const onScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    setCurrentIdx(idx);
  }, []);

  const postReel = async (caption, selectedSong) => {
    if (!pendingFile || !user) return;
    setUploading(true);
    try {
      const url = await uploadFile(pendingFile, setProgress);
      await addDoc(collection(db, "reels"), {
        uid: user.uid, username: user.displayName || "You", userPhoto: user.photoURL || "",
        mediaUrl: url, type: pendingFile.type.startsWith("video") ? "video" : "photo",
        caption: caption || "",
        music: selectedSong ? {
          trackName:  selectedSong.trackName,
          artistName: selectedSong.artistName,
          previewUrl: selectedSong.previewUrl,
          cropStart:  selectedSong.cropStart || 0,
          cropEnd:    selectedSong.cropEnd   || 30,
          artworkUrl: selectedSong.artworkUrl100 || "",
        } : null,
        likes: 0, likedBy: [], commentCount: 0, createdAt: serverTimestamp()
      });
      toast.success("Reel posted! 🎬");
      setPendingFile(null);
    } catch (err) {
      toast.error(err.message || "Upload failed");
    }
    setUploading(false); setProgress(0);
  };

  return (
    <div style={{ height: "100%", position: "relative", background: "#000", overflow: "hidden" }}>

      {/* Instagram-style top bar */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 50, padding: "calc(env(safe-area-inset-top, 44px) + 6px) 16px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", background: "linear-gradient(to bottom, rgba(0,0,0,0.6) 0%, transparent 100%)", pointerEvents: "none" }}>
        <span style={{ fontSize: 20, fontWeight: 800, color: "#fff", letterSpacing: "-0.5px", pointerEvents: "auto" }}>Reels</span>
        <div style={{ display: "flex", gap: 10, pointerEvents: "auto" }}>
          <input ref={fileRef} type="file" accept="video/*,image/*"
            onChange={e => { const f = e.target.files?.[0]; if (f) setPendingFile(f); e.target.value = ""; }}
            style={{ display: "none" }} />
          <button onClick={() => fileRef.current?.click()}
            style={{ background: "none", border: "none", cursor: "pointer", padding: 4, color: "#fff" }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round">
              <path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
              <line x1="8" y1="10" x2="8" y2="14" strokeWidth="2"/><line x1="6" y1="12" x2="10" y2="12" strokeWidth="2"/>
            </svg>
          </button>
        </div>
      </div>

      {/* Snap-scroll feed */}
      <div ref={containerRef} onScroll={onScroll}
        style={{ height: "100%", overflowY: "scroll", scrollSnapType: "y mandatory", msOverflowStyle: "none", scrollbarWidth: "none" }}>
        <style>{`.reel-scroll::-webkit-scrollbar{display:none}`}</style>

        {reels.length === 0 && (
          <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, color: "rgba(255,255,255,0.4)" }}>
            <div style={{ fontSize: 56 }}>🎬</div>
            <p style={{ fontSize: 16, fontWeight: 700 }}>No reels yet</p>
            <p style={{ fontSize: 13, opacity: 0.6 }}>Tap the camera icon above to post your first reel</p>
          </div>
        )}

        {reels.map((reel, i) => (
          <div key={reel.id} style={{ height: "100dvh", scrollSnapAlign: "start", scrollSnapStop: "always", flexShrink: 0, position: "relative" }}>
            <ReelCard reel={reel} active={i === currentIdx} currentUser={user} isTabActive={isTabActive} />
          </div>
        ))}
      </div>

      {pendingFile && (
        <CaptionModal onPost={postReel} onCancel={() => setPendingFile(null)} uploading={uploading} progress={progress} />
      )}
    </div>
  );
}