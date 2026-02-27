import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBasGKEEy5Y8WxsEgsu3nSjPrF45wytElc",
  authDomain: "veil-app-cca9b.firebaseapp.com",
  projectId: "veil-app-cca9b",
  storageBucket: "veil-app-cca9b.appspot.com",
  messagingSenderId: "128262510702",
  appId: "1:128262510702:web:c607f6645e943467b92e7f"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);