import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

// O Next só embute no cliente os acessos literais a process.env.NEXT_PUBLIC_*.
const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const novo = getApps().length === 0;
// Sem configuração (ex.: build sem .env.local), auth e db ficam null e a tela avisa.
const app =
  config.apiKey && config.projectId
    ? novo
      ? initializeApp(config)
      : getApps()[0]
    : null;

export const auth = app && getAuth(app);
export const db = app && getFirestore(app);

// "novo" evita conectar duas vezes no hot reload.
if (
  novo &&
  auth &&
  db &&
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_EMULATORS === "true"
) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}
