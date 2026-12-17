import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import type {
  DailyAgentTask,
  NoteDocument,
  NoteFolder,
  SecuritySettings,
  SocialAutomationItem,
} from '../types';

// User-provided Firebase web project configuration ("tahsin-server")
const TAHSIN_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCmwe24T9zj5ccdSl9dbW1DiIciTRDTGq0',
  authDomain: 'tahsin-server.firebaseapp.com',
  projectId: 'tahsin-server',
  storageBucket: 'tahsin-server.firebasestorage.app',
  messagingSenderId: '542223785681',
  appId: '1:542223785681:web:1c7a6e7f307e624d1daff0',
  measurementId: 'G-J0L8RQ4XES',
};

const TAHSIN_APP_NAME = 'tahsin-server-db';

let tahsinDbInstance: Firestore | null = null;

function getTahsinFirestore(): Firestore {
  if (tahsinDbInstance) return tahsinDbInstance;
  const app = getApps().some((a) => a.name === TAHSIN_APP_NAME)
    ? getApp(TAHSIN_APP_NAME)
    : initializeApp(TAHSIN_FIREBASE_CONFIG, TAHSIN_APP_NAME);
  tahsinDbInstance = getFirestore(app);
  return tahsinDbInstance;
}

export type SyncStatus = 'synced' | 'local-fallback';

export interface WorkspacePersistedData {
  folders: NoteFolder[];
  notes: NoteDocument[];
  automations: SocialAutomationItem[];
  agentTasks: DailyAgentTask[];
  security: SecuritySettings;
  syncStatus: SyncStatus;
  syncError?: string;
}

function userKeyFromEmail(email: string): string {
  return email.toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function localStorageKey(email: string, section: string): string {
  return `tahsin_server_${userKeyFromEmail(email)}_${section}`;
}

function readLocal<T>(email: string, section: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(localStorageKey(email, section));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(email: string, section: string, value: T): void {
  try {
    localStorage.setItem(localStorageKey(email, section), JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

const DEFAULT_SECURITY: SecuritySettings = {
  lockEnabled: false,
  passwordHash: null,
  updatedAt: '',
};

export async function loadWorkspaceData(email: string): Promise<WorkspacePersistedData> {
  const key = userKeyFromEmail(email);
  try {
    const db = getTahsinFirestore();
    const [foldersSnap, notesSnap, automationsSnap, tasksSnap, securitySnap] = await Promise.all([
      getDocs(collection(db, 'tahsin_users', key, 'folders')),
      getDocs(collection(db, 'tahsin_users', key, 'notes')),
      getDocs(collection(db, 'tahsin_users', key, 'automations')),
      getDocs(collection(db, 'tahsin_users', key, 'agent_tasks')),
      getDoc(doc(db, 'tahsin_users', key, 'settings', 'security')),
    ]);

    const folders = foldersSnap.docs.map((d) => d.data() as NoteFolder);
    const notes = notesSnap.docs.map((d) => d.data() as NoteDocument);
    const automations = automationsSnap.docs.map((d) => d.data() as SocialAutomationItem);
    const agentTasks = tasksSnap.docs.map((d) => d.data() as DailyAgentTask);
    const security = securitySnap.exists()
      ? (securitySnap.data() as SecuritySettings)
      : DEFAULT_SECURITY;

    writeLocal(email, 'folders', folders);
    writeLocal(email, 'notes', notes);
    writeLocal(email, 'automations', automations);
    writeLocal(email, 'agent_tasks', agentTasks);
    writeLocal(email, 'security', security);

    return {
      folders,
      notes,
      automations,
      agentTasks,
      security,
      syncStatus: 'synced',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Firestore unavailable';
    return {
      folders: readLocal<NoteFolder[]>(email, 'folders', []),
      notes: readLocal<NoteDocument[]>(email, 'notes', []),
      automations: readLocal<SocialAutomationItem[]>(email, 'automations', []),
      agentTasks: readLocal<DailyAgentTask[]>(email, 'agent_tasks', []),
      security: readLocal<SecuritySettings>(email, 'security', DEFAULT_SECURITY),
      syncStatus: 'local-fallback',
      syncError: message,
    };
  }
}

export async function saveFolder(
  email: string,
  folder: NoteFolder,
  allFolders: NoteFolder[]
): Promise<SyncStatus> {
  writeLocal(email, 'folders', allFolders);
  try {
    const db = getTahsinFirestore();
    await setDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'folders', folder.id), folder);
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function removeFolder(
  email: string,
  folderId: string,
  remainingFolders: NoteFolder[]
): Promise<SyncStatus> {
  writeLocal(email, 'folders', remainingFolders);
  try {
    const db = getTahsinFirestore();
    await deleteDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'folders', folderId));
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function saveNote(
  email: string,
  note: NoteDocument,
  allNotes: NoteDocument[]
): Promise<SyncStatus> {
  writeLocal(email, 'notes', allNotes);
  try {
    const db = getTahsinFirestore();
    await setDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'notes', note.id), note);
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function removeNote(
  email: string,
  noteId: string,
  remainingNotes: NoteDocument[]
): Promise<SyncStatus> {
  writeLocal(email, 'notes', remainingNotes);
  try {
    const db = getTahsinFirestore();
    await deleteDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'notes', noteId));
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function saveAutomation(
  email: string,
  item: SocialAutomationItem,
  allItems: SocialAutomationItem[]
): Promise<SyncStatus> {
  writeLocal(email, 'automations', allItems);
  try {
    const db = getTahsinFirestore();
    await setDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'automations', item.id), item);
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function removeAutomation(
  email: string,
  itemId: string,
  remainingItems: SocialAutomationItem[]
): Promise<SyncStatus> {
  writeLocal(email, 'automations', remainingItems);
  try {
    const db = getTahsinFirestore();
    await deleteDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'automations', itemId));
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function saveAgentTask(
  email: string,
  task: DailyAgentTask,
  allTasks: DailyAgentTask[]
): Promise<SyncStatus> {
  writeLocal(email, 'agent_tasks', allTasks);
  try {
    const db = getTahsinFirestore();
    await setDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'agent_tasks', task.id), task);
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function removeAgentTask(
  email: string,
  taskId: string,
  remainingTasks: DailyAgentTask[]
): Promise<SyncStatus> {
  writeLocal(email, 'agent_tasks', remainingTasks);
  try {
    const db = getTahsinFirestore();
    await deleteDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'agent_tasks', taskId));
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export async function saveSecuritySettings(
  email: string,
  settings: SecuritySettings
): Promise<SyncStatus> {
  writeLocal(email, 'security', settings);
  try {
    const db = getTahsinFirestore();
    await setDoc(doc(db, 'tahsin_users', userKeyFromEmail(email), 'settings', 'security'), settings);
    return 'synced';
  } catch {
    return 'local-fallback';
  }
}

export const TAHSIN_PROJECT_ID = TAHSIN_FIREBASE_CONFIG.projectId;
