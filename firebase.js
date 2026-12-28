import { initializeApp, getApps } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut
} from "firebase/auth";
import {
  getFirestore,
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc
} from "firebase/firestore";
import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";

let auth = null;
let db = null;
let initializationError = null;

if (isFirebaseConfigured()) {
  try {
    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
  } catch (error) {
    initializationError = error;
    console.error("Falha ao inicializar Firebase:", error);
  }
}

export const firebaseReady = Boolean(auth && db);
export const firebaseError = initializationError;

export function observeAuth(callback) {
  if (!auth) return () => {};
  return onAuthStateChanged(auth, callback);
}

export function signIn(email, password) {
  if (!auth) throw new Error("Firebase ainda não foi configurado.");
  return signInWithEmailAndPassword(auth, email, password);
}

export async function registerAccount(email, password, displayName) {
  if (!auth) throw new Error("Firebase ainda não foi configurado.");
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName) await updateProfile(credential.user, { displayName });
  return credential;
}

export function sendPasswordRecovery(email) {
  if (!auth) throw new Error("Firebase ainda não foi configurado.");
  return sendPasswordResetEmail(auth, email);
}

export function signOutAccount() {
  if (!auth) return Promise.resolve();
  return signOut(auth);
}

function userTasksCollection(uid) {
  if (!db || !uid) throw new Error("Conta ou banco de dados indisponível.");
  return collection(db, "users", uid, "tasks");
}

export function observeTasks(uid, onData, onError) {
  return onSnapshot(userTasksCollection(uid), snapshot => {
    onData(snapshot.docs.map(item => ({ ...item.data(), id: item.id })));
  }, onError);
}

export function saveTaskToCloud(uid, task) {
  const { id, ...data } = task;
  return setDoc(doc(userTasksCollection(uid), String(id)), data, { merge: true });
}

export function deleteTaskFromCloud(uid, taskId) {
  return deleteDoc(doc(userTasksCollection(uid), String(taskId)));
}
