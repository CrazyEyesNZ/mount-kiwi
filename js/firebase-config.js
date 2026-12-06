// js/firebase-config.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore }  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAONyQ-NzS4b40Bqeu7AqIWbelPKg9k_wo",
  authDomain: "sofix-8957d.firebaseapp.com",
  projectId: "sofix-8957d",
  storageBucket: "sofix-8957d.firebasestorage.app",
  messagingSenderId: "156447440286",
  appId: "1:156447440286:web:e3ebbbf9b52ce7e4b4aa8f"
};

export const app = initializeApp(firebaseConfig);
export const db  = getFirestore(app);

// (optional) expose only db for console helpers
window.db = db;