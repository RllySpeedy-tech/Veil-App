import { auth, db } from "../firebase";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";

// Check if current user is master admin
export const isMasterAdmin = async () => {
  const user = auth.currentUser;
  if (!user) return false;
  
  try {
    const userDoc = await getDoc(doc(db, "users", user.uid));
    return userDoc.data()?.role === 'master_admin';
  } catch {
    return false;
  }
};

// Check if a specific user is master admin
export const isUserMasterAdmin = async (uid) => {
  try {
    const userDoc = await getDoc(doc(db, "users", uid));
    return userDoc.data()?.role === 'master_admin';
  } catch {
    return false;
  }
};

// Filter out master admins for regular users
export const filterVisibleUsers = async (users) => {
  const currentUser = auth.currentUser;
  if (!currentUser) return users;
  
  // Check if current user is master admin
  const currentUserDoc = await getDoc(doc(db, "users", currentUser.uid));
  const isMaster = currentUserDoc.data()?.role === 'master_admin';
  
  // If current user is master admin, show all users
  if (isMaster) return users;
  
  // Otherwise, filter out master admins
  const filteredUsers = [];
  for (const user of users) {
    const userDoc = await getDoc(doc(db, "users", user.uid || user.id));
    if (userDoc.exists() && userDoc.data()?.role !== 'master_admin') {
      filteredUsers.push(user);
    }
  }
  return filteredUsers;
};

// Get current user's role
export const getCurrentUserRole = async () => {
  const user = auth.currentUser;
  if (!user) return null;
  
  try {
    const userDoc = await getDoc(doc(db, "users", user.uid));
    return userDoc.data()?.role || 'user';
  } catch {
    return 'user';
  }
};