import { deleteApp, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  signOut,
} from 'firebase/auth';
import {
  doc,
  Firestore,
  type FirestoreSettings,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import appletConfig from '../../firebase-applet-config.json';

interface AppletFirebaseConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

const rawAppletConfig = appletConfig as AppletFirebaseConfig;

function cleanValue(envValue: unknown, fallbackValue?: string): string {
  if (typeof envValue === 'string' && envValue.trim().length > 0) {
    return envValue.trim();
  }
  return typeof fallbackValue === 'string' ? fallbackValue.trim() : '';
}

const env = import.meta.env;
const measurementId = cleanValue(
  env.VITE_FIREBASE_MEASUREMENT_ID,
  rawAppletConfig.measurementId
);

export const firebaseConfig: FirebaseOptions = {
  apiKey: cleanValue(env.VITE_FIREBASE_API_KEY, rawAppletConfig.apiKey),
  authDomain: cleanValue(env.VITE_FIREBASE_AUTH_DOMAIN, rawAppletConfig.authDomain),
  projectId: cleanValue(env.VITE_FIREBASE_PROJECT_ID, rawAppletConfig.projectId),
  storageBucket: cleanValue(
    env.VITE_FIREBASE_STORAGE_BUCKET,
    rawAppletConfig.storageBucket
  ),
  messagingSenderId: cleanValue(
    env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    rawAppletConfig.messagingSenderId
  ),
  appId: cleanValue(env.VITE_FIREBASE_APP_ID, rawAppletConfig.appId),
  ...(measurementId ? { measurementId } : {}),
};

const app = initializeApp(firebaseConfig);

const rawDatabaseId = cleanValue(
  env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ?? env.VITE_FIREBASE_DATABASE_ID,
  rawAppletConfig.firestoreDatabaseId
);
const databaseId =
  rawDatabaseId && rawDatabaseId !== '(default)' ? rawDatabaseId : undefined;

function createFirestoreInstance(settings: FirestoreSettings): Firestore {
  return databaseId
    ? initializeFirestore(app, settings, databaseId)
    : initializeFirestore(app, settings);
}

let firestoreInstance: Firestore;
let offlinePersistenceEnabled = false;

const supportsIndexedDb =
  typeof window !== 'undefined' && typeof indexedDB !== 'undefined';

if (supportsIndexedDb) {
  try {
    firestoreInstance = createFirestoreInstance({
      experimentalForceLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
    offlinePersistenceEnabled = true;
  } catch {
    try {
      firestoreInstance = createFirestoreInstance({
        experimentalForceLongPolling: true,
        localCache: memoryLocalCache(),
      });
    } catch {
      firestoreInstance = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    }
  }
} else {
  try {
    firestoreInstance = createFirestoreInstance({
      experimentalForceLongPolling: true,
      localCache: memoryLocalCache(),
    });
  } catch {
    firestoreInstance = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export const db = firestoreInstance;
export const isFirestoreOfflinePersistenceEnabled = offlinePersistenceEnabled;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export async function createStaffAuthUser(
  email: string,
  password: string
): Promise<{ uid: string; email: string }> {
  const secondaryName = `staff-provision-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const uid = cred.user.uid;
    const normalizedEmail = (cred.user.email || email).trim().toLowerCase();
    await signOut(secondaryAuth);
    return { uid, email: normalizedEmail };
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore running in offline cached mode.');
    }
    return false;
  }
}
