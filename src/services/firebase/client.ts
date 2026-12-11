import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, setPersistence, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getFirebaseEnvConfig, isFirebaseConfigured } from '@/services/firebase/config';

interface AdminFirebaseClients {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

let cached: AdminFirebaseClients | null = null;
let persistenceApplied = false;

/** Returns singleton Firebase App, Auth, and Firestore instances for the standalone Admin app. */
export function getAdminFirebaseClients(): AdminFirebaseClients {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase web configuration is incomplete (VITE_FIREBASE_API_KEY missing).');
  }

  if (!cached) {
    const cfg = getFirebaseEnvConfig();
    const app = getApps().length > 0 ? getApp() : initializeApp(cfg);
    const auth = getAuth(app);
    auth.languageCode = 'ar';
    const db = getFirestore(app);
    cached = { app, auth, db };
  }

  if (!persistenceApplied) {
    persistenceApplied = true;
    void setPersistence(cached.auth, browserLocalPersistence).catch(() => {
      // Safe fallback when storage persistence is restricted
    });
  }

  return cached;
}
