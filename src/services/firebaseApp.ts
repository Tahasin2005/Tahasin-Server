import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const UNIFIED_PROJECT_ID = firebaseConfig.projectId;
export const TAHSIN_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const primaryApp: FirebaseApp = getApps().some((a) => a.name === '[DEFAULT]')
  ? getApp('[DEFAULT]')
  : initializeApp(firebaseConfig);

export const app: FirebaseApp = primaryApp;
export const auth: Auth = getAuth(primaryApp);
export const db: Firestore = getFirestore(primaryApp, firebaseConfig.firestoreDatabaseId);

const SECONDARY_AUTH_APP_NAME = 'tahasin-secondary-picker';

export function getSecondaryPickerApp(): FirebaseApp {
  return getApps().some((a) => a.name === SECONDARY_AUTH_APP_NAME)
    ? getApp(SECONDARY_AUTH_APP_NAME)
    : initializeApp(firebaseConfig, SECONDARY_AUTH_APP_NAME);
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: Firestore client is offline.');
    }
  }
}

void testConnection();
