import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  collection, query, where, getDocs,
  setDoc, doc, serverTimestamp
} from "firebase/firestore";
import { auth, db } from "../firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import toast from "react-hot-toast";

export default function CreateGroup() {
  const [user]           = useAuthState(auth);
  const nav              = useNavigate();
  const [friends, setFriends]     = useState([]);
  const [selected, setSelected]   = useState([]);
  const [groupName, setGroupName] = useState("");
  const [step, setStep]           = useState(1); // 1=pick members, 2=set name
  const [creating, setCreating]   = useState(false);
  const nameRef = useRef(null);

  // Load friends (people you have accepted chats with)
  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const snap = await getDocs(
        query(collection(db, "chats"),
          where("participants", "array-contains", user.uid)
        )
      );
      const seen = new Set();
      const list = [];
      for (const d of snap.docs) {
        const data = d.data();
        if (data.isGroup) continue; // skip group chats
        const otherId = data.participants?.find(p => p !== user.uid);
        if (!otherId || seen.has(otherId)) continue;
        seen.add(otherId);
        list.push({
          uid: otherId,
          name: data.names?.[otherId] || "User",
          photo: data.photos?.[otherId] || "",
        });
      }
      setFriends(list);
    };
    load();
  }, [user]);

  const toggle = (f) => {
    setSelected(s => s.find(x => x.uid === f.uid)
      ? s.filter(x => x.uid !== f.uid)
      : [...s, f]
    );
  };

  const goToName = () => {
    if (selected.length < 1) { toast("Add at least 1 person"); return; }
    setStep(2);
    setTimeout(() => nameRef.current?.focus(), 120);
  };

  const createGroup = async () => {
    if (!groupName.trim()) { toast("Enter a group name"); return; }
    setCreating(true);
    try {
      const groupId = `grp_${Date.now()}_${user.uid.slice(0,6)}`;
      const participants = [user.uid, ...selected.map(s => s.uid)];
      const names = { [user.uid]: user.displayName || "Me" };
      const photos = { [user.uid]: user.photoURL || "" };
      selected.forEach(s => {
        names[s.uid]  = s.name;
        photos[s.uid] = s.photo;
      });

      await setDoc(doc(db, "chats", groupId), {
        isGroup: true,
        groupName: groupName.trim(),
        groupPhoto: "",
        admin: user.uid,
        participants,
        names,
        photos,
        lastMessage: `${user.displayName || "You"} created the group`,
        lastMessageAt: serverTimestamp(),
        unreadCounts: Object.fromEntries(participants.map(p => [p, 0])),
        createdAt: serverTimestamp(),
      });

      toast.success(`"${groupName}" created!`);
      nav(`/chat/${groupId}`);
    } catch (err) {
      toast.error(err.message || "Failed to create group");
    }
    setCreating(false);
  };

  const ACC = "var(--accent)";

  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "var(--bg)", fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}>

      {/* Header */}
      <div style={{ padding: "52px 16px 14px", background: "var(--bg2)", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
        <button onClick={() => step === 2 ? setStep(1) : nav(-1)} style={{ background: "none", border: "none", color: "var(--text)", cursor: "pointer", fontSize: 22, fontWeight: 700, padding: "4px 8px" }}>←</button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: "var(--text)" }}>
            {step === 1 ? "New Group" : "Group Name"}
          </div>
          <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 1 }}>
            {step === 1 ? `${selected.length} of ${friends.length} selected` : "Give your group a name"}
          </div>
        </div>
        {step === 1 && selected.length > 0 && (
          <button onClick={goToName} style={{ background: ACC, border: "none", color: "#fff", borderRadius: "50%", width: 40, height: 40, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        )}
      </div>

      {step === 1 && (
        <>
          {/* Selected chips */}
          {selected.length > 0 && (
            <div style={{ display: "flex", gap: 10, padding: "12px 16px", overflowX: "auto", background: "var(--bg2)", borderBottom: "0.5px solid var(--border)", flexShrink: 0 }}>
              {selected.map(f => (
                <div key={f.uid} onClick={() => toggle(f)} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, cursor: "pointer", flexShrink: 0, position: "relative" }}>
                  <div style={{ width: 46, height: 46, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 800, color: "#fff" }}>
                    {f.photo ? <img src={f.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : f.name[0]?.toUpperCase()}
                  </div>
                  <div style={{ position: "absolute", top: -3, right: -3, width: 18, height: 18, borderRadius: "50%", background: "var(--danger)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <svg width="10" height="10" viewBox="0 0 14 14" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><line x1="2" y1="2" x2="12" y2="12"/><line x1="12" y1="2" x2="2" y2="12"/></svg>
                  </div>
                  <span style={{ fontSize: 10, color: "var(--text3)", maxWidth: 52, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name.split(" ")[0]}</span>
                </div>
              ))}
            </div>
          )}

          {/* Friends list */}
          <div style={{ flex: 1, overflowY: "auto" }}>
            {friends.length === 0 ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "60px 30px", color: "var(--text3)" }}>
                <div style={{ fontSize: 52, marginBottom: 14 }}>👥</div>
                <p style={{ fontSize: 15, fontWeight: 700, color: "var(--text3)", textAlign: "center" }}>No friends to add yet</p>
                <p style={{ fontSize: 13, color: "var(--text3)", textAlign: "center", marginTop: 6 }}>Add friends first before creating a group</p>
              </div>
            ) : friends.map(f => {
              const isSelected = !!selected.find(x => x.uid === f.uid);
              return (
                <div key={f.uid} onClick={() => toggle(f)} style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 18px", borderBottom: "0.5px solid var(--border)", cursor: "pointer", background: isSelected ? "rgba(184,92,56,0.06)" : "var(--bg)" }}>
                  <div style={{ width: 48, height: 48, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                    {f.photo ? <img src={f.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : f.name[0]?.toUpperCase()}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text)" }}>{f.name}</div>
                  </div>
                  {/* Checkmark */}
                  <div style={{ width: 26, height: 26, borderRadius: "50%", background: isSelected ? ACC : "transparent", border: `2px solid ${isSelected ? ACC : "var(--border)"}`, display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.18s", flexShrink: 0 }}>
                    {isSelected && <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><polyline points="2 7 6 11 12 3"/></svg>}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Next button */}
          {selected.length > 0 && (
            <div style={{ padding: "16px 20px", background: "var(--bg2)", borderTop: "0.5px solid var(--border)", flexShrink: 0 }}>
              <button onClick={goToName} style={{ width: "100%", padding: "14px", borderRadius: 14, background: ACC, border: "none", color: "#fff", fontWeight: 800, fontSize: 16, cursor: "pointer", fontFamily: "inherit" }}>
                Next →
              </button>
            </div>
          )}
        </>
      )}

      {step === 2 && (
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          {/* Group icon placeholder */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "32px 20px 20px", background: "var(--bg2)", borderBottom: "0.5px solid var(--border)" }}>
            <div style={{ width: 90, height: 90, borderRadius: "50%", background: "linear-gradient(135deg, var(--accent), #A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, marginBottom: 14, cursor: "pointer" }}>
              👥
            </div>
            <input
              ref={nameRef}
              value={groupName}
              onChange={e => setGroupName(e.target.value)}
              placeholder="Group name"
              maxLength={60}
              onKeyDown={e => e.key === "Enter" && createGroup()}
              style={{ width: "100%", maxWidth: 280, padding: "12px 16px", borderRadius: 12, background: "var(--bg3)", border: "1px solid var(--border)", color: "var(--text)", fontSize: 16, fontWeight: 700, textAlign: "center", outline: "none", fontFamily: "inherit" }}
            />
            <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 6 }}>{60 - groupName.length} characters remaining</div>
          </div>

          {/* Member summary */}
          <div style={{ padding: "14px 18px", background: "var(--bg2)", marginTop: 10, borderTop: "0.5px solid var(--border)" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text3)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>
              Members · {selected.length + 1}
            </div>
            {/* You (admin) */}
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 12 }}>
              <div style={{ width: 44, height: 44, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                {user?.photoURL ? <img src={user.photoURL} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : user?.displayName?.[0]?.toUpperCase()}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{user?.displayName || "You"}</div>
                <div style={{ fontSize: 11, color: ACC, fontWeight: 700, marginTop: 1 }}>Group Admin</div>
              </div>
            </div>
            {selected.map(f => (
              <div key={f.uid} style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 12 }}>
                <div style={{ width: 44, height: 44, borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,var(--accent),#A0402A)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                  {f.photo ? <img src={f.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : f.name[0]?.toUpperCase()}
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{f.name}</div>
              </div>
            ))}
          </div>

          {/* Create button */}
          <div style={{ padding: "16px 20px", background: "var(--bg2)", borderTop: "0.5px solid var(--border)", marginTop: "auto" }}>
            <button onClick={createGroup} disabled={creating || !groupName.trim()}
              style={{ width: "100%", padding: "14px", borderRadius: 14, background: groupName.trim() ? ACC : "var(--bg3)", border: "none", color: groupName.trim() ? "#fff" : "var(--text3)", fontWeight: 800, fontSize: 16, cursor: groupName.trim() ? "pointer" : "default", fontFamily: "inherit", opacity: creating ? 0.7 : 1, transition: "background 0.2s" }}>
              {creating ? "Creating…" : "✓ Create Group"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}