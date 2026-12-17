import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ConnectedGoogleAccount } from '../types';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/gmail.modify',
];

const app = getApps().some((a) => a.name === '[DEFAULT]')
  ? getApp('[DEFAULT]')
  : initializeApp(firebaseConfig);

const auth = getAuth(app);

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  return provider;
}

let isSigningIn = false;
let activeAccountEmail: string | null = null;
const inMemoryAccounts = new Map<string, ConnectedGoogleAccount>();

export const initAuth = (
  onAuthSuccess?: (user: User, token: string, accounts: ConnectedGoogleAccount[]) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && user.email) {
      const active =
        (activeAccountEmail && inMemoryAccounts.get(activeAccountEmail)) ||
        inMemoryAccounts.get(user.email);

      if (active?.accessToken) {
        activeAccountEmail = active.email;
        if (onAuthSuccess) {
          onAuthSuccess(user, active.accessToken, Array.from(inMemoryAccounts.values()));
        }
      } else if (!isSigningIn) {
        inMemoryAccounts.clear();
        activeAccountEmail = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else if (!isSigningIn) {
      inMemoryAccounts.clear();
      activeAccountEmail = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
  account: ConnectedGoogleAccount;
  accounts: ConnectedGoogleAccount[];
}> => {
  try {
    isSigningIn = true;
    const provider = createGoogleProvider();
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Workspace access token. Please try again.');
    }

    const email = result.user.email || result.user.uid;
    const account: ConnectedGoogleAccount = {
      uid: result.user.uid,
      email,
      displayName: result.user.displayName || email.split('@')[0],
      photoURL: result.user.photoURL,
      accessToken: credential.accessToken,
      connectedAt: new Date().toISOString(),
    };

    inMemoryAccounts.set(email, account);
    activeAccountEmail = email;

    return {
      user: result.user,
      accessToken: credential.accessToken,
      account,
      accounts: Array.from(inMemoryAccounts.values()),
    };
  } finally {
    isSigningIn = false;
  }
};

export const getConnectedAccounts = (): ConnectedGoogleAccount[] => {
  return Array.from(inMemoryAccounts.values());
};

export const getActiveAccount = (): ConnectedGoogleAccount | null => {
  if (activeAccountEmail && inMemoryAccounts.has(activeAccountEmail)) {
    return inMemoryAccounts.get(activeAccountEmail) || null;
  }
  const first = inMemoryAccounts.values().next().value;
  return first || null;
};

export const setActiveAccountEmail = (email: string): ConnectedGoogleAccount | null => {
  if (!inMemoryAccounts.has(email)) return null;
  activeAccountEmail = email;
  return inMemoryAccounts.get(email) || null;
};

export const removeConnectedAccount = (email: string): ConnectedGoogleAccount[] => {
  inMemoryAccounts.delete(email);
  if (activeAccountEmail === email) {
    const next = inMemoryAccounts.keys().next().value;
    activeAccountEmail = next || null;
  }
  return Array.from(inMemoryAccounts.values());
};

export const getAccessToken = (email?: string): string | null => {
  if (email && inMemoryAccounts.has(email)) {
    return inMemoryAccounts.get(email)?.accessToken || null;
  }
  return getActiveAccount()?.accessToken || null;
};

export const logoutAll = async (): Promise<void> => {
  inMemoryAccounts.clear();
  activeAccountEmail = null;
  await auth.signOut();
};
