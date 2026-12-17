import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  FIRESTORE_DATABASE_ID,
  TAHSIN_PROJECT_ID,
} from './firebaseApp';
import type {
  AutomationWorkflow,
  CustomAiPersona,
  DailyAgentTask,
  DriveRoutingConfig,
  NoteDocument,
  NoteFolder,
  SecuritySettings,
  SocialAutomationItem,
  StorageSection,
  WorkspaceFile,
} from '../types';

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export type SyncStatus = 'synced' | 'local-fallback';

export interface WorkspacePersistedData {
  folders: NoteFolder[];
  notes: NoteDocument[];
  automations: SocialAutomationItem[];
  agentTasks: DailyAgentTask[];
  aiPersonas: CustomAiPersona[];
  storageSections: StorageSection[];
  workspaceFiles: WorkspaceFile[];
  workflows: AutomationWorkflow[];
  security: SecuritySettings;
  driveRouting: DriveRoutingConfig;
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

export const DEFAULT_SECURITY: SecuritySettings = {
  lockEnabled: false,
  passwordHash: null,
  updatedAt: '',
};

export const DEFAULT_DRIVE_ROUTING: DriveRoutingConfig = {
  imageAccount: null,
  videoAccount: null,
  documentAccount: null,
  audioAccount: null,
  updatedAt: '',
};

export const DEFAULT_STORAGE_SECTIONS: StorageSection[] = [
  {
    id: 'sec_images',
    name: 'Images',
    mediaKind: 'image',
    assignedEmails: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'sec_videos',
    name: 'Videos',
    mediaKind: 'video',
    assignedEmails: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'sec_documents',
    name: 'Documents',
    mediaKind: 'document',
    assignedEmails: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'sec_audio',
    name: 'Audio',
    mediaKind: 'audio',
    assignedEmails: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function getAuthenticatedUid(): string | null {
  return auth.currentUser?.uid || null;
}

function sanitizeId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `item_${Date.now()}`;
}

export async function loadWorkspaceData(email: string): Promise<WorkspacePersistedData> {
  const uid = getAuthenticatedUid();
  if (!uid) {
    const localSections = readLocal<StorageSection[]>(
      email,
      'storage_sections',
      DEFAULT_STORAGE_SECTIONS
    );
    return {
      folders: readLocal<NoteFolder[]>(email, 'folders', []),
      notes: readLocal<NoteDocument[]>(email, 'notes', []),
      automations: readLocal<SocialAutomationItem[]>(email, 'automations', []),
      agentTasks: readLocal<DailyAgentTask[]>(email, 'agent_tasks', []),
      aiPersonas: readLocal<CustomAiPersona[]>(email, 'ai_personas', []),
      storageSections: localSections.length > 0 ? localSections : DEFAULT_STORAGE_SECTIONS,
      workspaceFiles: readLocal<WorkspaceFile[]>(email, 'workspace_files', []),
      workflows: readLocal<AutomationWorkflow[]>(email, 'workflows', []),
      security: readLocal<SecuritySettings>(email, 'security', DEFAULT_SECURITY),
      driveRouting: readLocal<DriveRoutingConfig>(email, 'drive_routing', DEFAULT_DRIVE_ROUTING),
      syncStatus: 'local-fallback',
      syncError: 'Primary Firebase Auth user not active.',
    };
  }

  const basePath = `users/${uid}`;
  try {
    const [
      foldersSnap,
      notesSnap,
      automationsSnap,
      tasksSnap,
      personasSnap,
      sectionsSnap,
      wsFilesSnap,
      workflowsSnap,
      securitySnap,
      routingSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'folders'), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, 'users', uid, 'notes'), where('ownerId', '==', uid), limit(200))),
      getDocs(
        query(collection(db, 'users', uid, 'automations'), where('ownerId', '==', uid), limit(200))
      ),
      getDocs(
        query(collection(db, 'users', uid, 'agent_tasks'), where('ownerId', '==', uid), limit(200))
      ),
      getDocs(
        query(collection(db, 'users', uid, 'ai_personas'), where('ownerId', '==', uid), limit(100))
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'storage_sections'),
          where('ownerId', '==', uid),
          limit(60)
        )
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'workspace_files'),
          where('ownerId', '==', uid),
          limit(200)
        )
      ),
      getDocs(
        query(collection(db, 'users', uid, 'workflows'), where('ownerId', '==', uid), limit(100))
      ),
      getDoc(doc(db, 'users', uid, 'settings', 'security')),
      getDoc(doc(db, 'users', uid, 'settings', 'drive_routing')),
    ]);

    const folders: NoteFolder[] = foldersSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        name: String(data.name || 'Folder'),
        parentId: typeof data.parentId === 'string' ? data.parentId : null,
        createdAt: String(data.createdAt || ''),
        updatedAt: String(data.updatedAt || ''),
      };
    });

    const notes: NoteDocument[] = notesSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        title: String(data.title || 'Untitled Note'),
        content: String(data.content || ''),
        folderId: typeof data.folderId === 'string' ? data.folderId : null,
        pinned: Boolean(data.pinned),
        createdAt: String(data.createdAt || ''),
        updatedAt: String(data.updatedAt || ''),
      };
    });

    const automations: SocialAutomationItem[] = automationsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        platform: data.platform as SocialAutomationItem['platform'],
        accountName: String(data.accountName || 'Main Account'),
        title: String(data.title || ''),
        hook: String(data.hook || ''),
        caption: String(data.caption || ''),
        hashtags: Array.isArray(data.hashtags) ? data.hashtags.map(String) : [],
        scheduledFor: String(data.scheduledFor || ''),
        status: (data.status as SocialAutomationItem['status']) || 'Draft',
        mediaFileId: typeof data.mediaFileId === 'string' ? data.mediaFileId : undefined,
        mediaFileName: typeof data.mediaFileName === 'string' ? data.mediaFileName : undefined,
        mediaShareLink: typeof data.mediaShareLink === 'string' ? data.mediaShareLink : undefined,
        autoSeoEnabled: Boolean(data.autoSeoEnabled),
        createdAt: String(data.createdAt || ''),
      };
    });

    const agentTasks: DailyAgentTask[] = tasksSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        title: String(data.title || ''),
        prompt: String(data.prompt || ''),
        scheduleTime: String(data.scheduleTime || '09:00'),
        enabled: Boolean(data.enabled),
        lastRunAt: typeof data.lastRunAt === 'string' ? data.lastRunAt : undefined,
        lastOutput: typeof data.lastOutput === 'string' ? data.lastOutput : undefined,
      };
    });

    const aiPersonas: CustomAiPersona[] = personasSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        name: String(data.name || 'Specialist AI'),
        role: String(data.role || 'Assistant'),
        systemPrompt: String(data.systemPrompt || ''),
        preferredModel:
          data.preferredModel === 'gemini-3.5-flash-lite'
            ? 'gemini-3.5-flash-lite'
            : 'gemini-4-hydrogen',
        createdAt: String(data.createdAt || ''),
      };
    });

    const loadedSections: StorageSection[] = sectionsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        name: String(data.name || 'Section'),
        mediaKind: (data.mediaKind as StorageSection['mediaKind']) || 'custom',
        assignedEmails: Array.isArray(data.assignedEmails) ? data.assignedEmails.map(String) : [],
        createdAt: String(data.createdAt || ''),
        updatedAt: String(data.updatedAt || ''),
      };
    });
    const storageSections =
      loadedSections.length > 0 ? loadedSections : DEFAULT_STORAGE_SECTIONS;

    const workspaceFiles: WorkspaceFile[] = wsFilesSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        folderName: String(data.folderName || 'Workspace'),
        fileName: String(data.fileName || 'file.txt'),
        content: String(data.content || ''),
        mimeType: String(data.mimeType || 'text/plain'),
        sizeBytes: Number(data.sizeBytes || 0),
        movedToDrive: Boolean(data.movedToDrive),
        driveFileId: typeof data.driveFileId === 'string' ? data.driveFileId : undefined,
        createdAt: String(data.createdAt || ''),
        updatedAt: String(data.updatedAt || ''),
      };
    });

    const workflows: AutomationWorkflow[] = workflowsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        name: String(data.name || 'Automation'),
        description: String(data.description || ''),
        platform: (data.platform as AutomationWorkflow['platform']) || 'YouTube',
        triggerSchedule: String(data.triggerSchedule || 'Manual'),
        steps: Array.isArray(data.steps) ? data.steps.map(String) : [],
        enabled: Boolean(data.enabled),
        createdAt: String(data.createdAt || ''),
        updatedAt: String(data.updatedAt || ''),
      };
    });

    const security: SecuritySettings = securitySnap.exists()
      ? {
          lockEnabled: Boolean(securitySnap.data().lockEnabled),
          passwordHash:
            typeof securitySnap.data().passwordHash === 'string'
              ? securitySnap.data().passwordHash
              : null,
          updatedAt: String(securitySnap.data().updatedAt || ''),
        }
      : DEFAULT_SECURITY;

    const driveRouting: DriveRoutingConfig = routingSnap.exists()
      ? {
          imageAccount:
            typeof routingSnap.data().imageAccount === 'string'
              ? routingSnap.data().imageAccount
              : null,
          videoAccount:
            typeof routingSnap.data().videoAccount === 'string'
              ? routingSnap.data().videoAccount
              : null,
          documentAccount:
            typeof routingSnap.data().documentAccount === 'string'
              ? routingSnap.data().documentAccount
              : null,
          audioAccount:
            typeof routingSnap.data().audioAccount === 'string'
              ? routingSnap.data().audioAccount
              : null,
          updatedAt: String(routingSnap.data().updatedAt || ''),
        }
      : DEFAULT_DRIVE_ROUTING;

    writeLocal(email, 'folders', folders);
    writeLocal(email, 'notes', notes);
    writeLocal(email, 'automations', automations);
    writeLocal(email, 'agent_tasks', agentTasks);
    writeLocal(email, 'ai_personas', aiPersonas);
    writeLocal(email, 'storage_sections', storageSections);
    writeLocal(email, 'workspace_files', workspaceFiles);
    writeLocal(email, 'workflows', workflows);
    writeLocal(email, 'security', security);
    writeLocal(email, 'drive_routing', driveRouting);

    return {
      folders,
      notes,
      automations,
      agentTasks,
      aiPersonas,
      storageSections,
      workspaceFiles,
      workflows,
      security,
      driveRouting,
      syncStatus: 'synced',
    };
  } catch (err) {
    const errInfo = handleFirestoreError(err, OperationType.LIST, basePath);
    const localSections = readLocal<StorageSection[]>(
      email,
      'storage_sections',
      DEFAULT_STORAGE_SECTIONS
    );
    return {
      folders: readLocal<NoteFolder[]>(email, 'folders', []),
      notes: readLocal<NoteDocument[]>(email, 'notes', []),
      automations: readLocal<SocialAutomationItem[]>(email, 'automations', []),
      agentTasks: readLocal<DailyAgentTask[]>(email, 'agent_tasks', []),
      aiPersonas: readLocal<CustomAiPersona[]>(email, 'ai_personas', []),
      storageSections: localSections.length > 0 ? localSections : DEFAULT_STORAGE_SECTIONS,
      workspaceFiles: readLocal<WorkspaceFile[]>(email, 'workspace_files', []),
      workflows: readLocal<AutomationWorkflow[]>(email, 'workflows', []),
      security: readLocal<SecuritySettings>(email, 'security', DEFAULT_SECURITY),
      driveRouting: readLocal<DriveRoutingConfig>(email, 'drive_routing', DEFAULT_DRIVE_ROUTING),
      syncStatus: 'local-fallback',
      syncError: errInfo.error,
    };
  }
}

export async function saveFolder(
  email: string,
  folder: NoteFolder,
  allFolders: NoteFolder[]
): Promise<SyncStatus> {
  writeLocal(email, 'folders', allFolders);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(folder.id);
  const path = `users/${uid}/folders/${id}`;
  try {
    const now = new Date().toISOString();
    await setDoc(doc(db, 'users', uid, 'folders', id), {
      id,
      ownerId: uid,
      name: (folder.name.trim() || 'Untitled Folder').slice(0, 160),
      parentId: folder.parentId ? sanitizeId(folder.parentId) : null,
      createdAt: (folder.createdAt || now).slice(0, 64),
      updatedAt: (folder.updatedAt || now).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeFolder(
  email: string,
  folderId: string,
  remainingFolders: NoteFolder[]
): Promise<SyncStatus> {
  writeLocal(email, 'folders', remainingFolders);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(folderId);
  const path = `users/${uid}/folders/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'folders', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveNote(
  email: string,
  note: NoteDocument,
  allNotes: NoteDocument[]
): Promise<SyncStatus> {
  writeLocal(email, 'notes', allNotes);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(note.id);
  const path = `users/${uid}/notes/${id}`;
  try {
    const now = new Date().toISOString();
    await setDoc(doc(db, 'users', uid, 'notes', id), {
      id,
      ownerId: uid,
      title: (note.title.trim() || 'Untitled Note').slice(0, 240),
      content: (note.content || '').slice(0, 100000),
      folderId: note.folderId ? sanitizeId(note.folderId) : null,
      pinned: Boolean(note.pinned),
      createdAt: (note.createdAt || now).slice(0, 64),
      updatedAt: (note.updatedAt || now).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeNote(
  email: string,
  noteId: string,
  remainingNotes: NoteDocument[]
): Promise<SyncStatus> {
  writeLocal(email, 'notes', remainingNotes);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(noteId);
  const path = `users/${uid}/notes/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveAutomation(
  email: string,
  item: SocialAutomationItem,
  allItems: SocialAutomationItem[]
): Promise<SyncStatus> {
  writeLocal(email, 'automations', allItems);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(item.id);
  const path = `users/${uid}/automations/${id}`;
  try {
    const now = new Date().toISOString();
    await setDoc(doc(db, 'users', uid, 'automations', id), {
      id,
      ownerId: uid,
      platform: item.platform,
      accountName: (item.accountName.trim() || 'Main Account').slice(0, 160),
      title: (item.title.trim() || 'Untitled Post').slice(0, 300),
      hook: (item.hook || '').slice(0, 500),
      caption: (item.caption || '').slice(0, 10000),
      hashtags: (item.hashtags || []).slice(0, 30).map((t) => String(t).slice(0, 80)),
      scheduledFor: (item.scheduledFor || now).slice(0, 64),
      status: item.status,
      mediaFileId: item.mediaFileId ? item.mediaFileId.slice(0, 256) : null,
      mediaFileName: item.mediaFileName ? item.mediaFileName.slice(0, 256) : null,
      mediaShareLink: item.mediaShareLink ? item.mediaShareLink.slice(0, 1024) : null,
      autoSeoEnabled: Boolean(item.autoSeoEnabled),
      createdAt: (item.createdAt || now).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeAutomation(
  email: string,
  itemId: string,
  remainingItems: SocialAutomationItem[]
): Promise<SyncStatus> {
  writeLocal(email, 'automations', remainingItems);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(itemId);
  const path = `users/${uid}/automations/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'automations', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveAgentTask(
  email: string,
  task: DailyAgentTask,
  allTasks: DailyAgentTask[]
): Promise<SyncStatus> {
  writeLocal(email, 'agent_tasks', allTasks);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(task.id);
  const path = `users/${uid}/agent_tasks/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'agent_tasks', id), {
      id,
      ownerId: uid,
      title: (task.title.trim() || 'Daily Routine').slice(0, 200),
      prompt: (task.prompt.trim() || 'Briefing').slice(0, 4000),
      scheduleTime: (task.scheduleTime || '09:00').slice(0, 32),
      enabled: Boolean(task.enabled),
      lastRunAt: task.lastRunAt ? task.lastRunAt.slice(0, 64) : null,
      lastOutput: task.lastOutput ? task.lastOutput.slice(0, 20000) : null,
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeAgentTask(
  email: string,
  taskId: string,
  remainingTasks: DailyAgentTask[]
): Promise<SyncStatus> {
  writeLocal(email, 'agent_tasks', remainingTasks);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(taskId);
  const path = `users/${uid}/agent_tasks/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'agent_tasks', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveAiPersona(
  email: string,
  persona: CustomAiPersona,
  allPersonas: CustomAiPersona[]
): Promise<SyncStatus> {
  writeLocal(email, 'ai_personas', allPersonas);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(persona.id);
  const path = `users/${uid}/ai_personas/${id}`;
  try {
    const now = new Date().toISOString();
    await setDoc(doc(db, 'users', uid, 'ai_personas', id), {
      id,
      ownerId: uid,
      name: (persona.name.trim() || 'Custom AI').slice(0, 120),
      role: (persona.role.trim() || 'Specialist Assistant').slice(0, 160),
      systemPrompt: (persona.systemPrompt.trim() || 'Help Boss accurately.').slice(0, 4000),
      preferredModel:
        persona.preferredModel === 'gemini-3.5-flash-lite'
          ? 'gemini-3.5-flash-lite'
          : 'gemini-4-hydrogen',
      createdAt: (persona.createdAt || now).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeAiPersona(
  email: string,
  personaId: string,
  remainingPersonas: CustomAiPersona[]
): Promise<SyncStatus> {
  writeLocal(email, 'ai_personas', remainingPersonas);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(personaId);
  const path = `users/${uid}/ai_personas/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'ai_personas', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveStorageSection(
  email: string,
  section: StorageSection,
  allSections: StorageSection[]
): Promise<SyncStatus> {
  writeLocal(email, 'storage_sections', allSections);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(section.id);
  const path = `users/${uid}/storage_sections/${id}`;
  try {
    const now = new Date().toISOString();
    await setDoc(doc(db, 'users', uid, 'storage_sections', id), {
      id,
      ownerId: uid,
      name: (section.name.trim() || 'Section').slice(0, 120),
      mediaKind: section.mediaKind,
      assignedEmails: (section.assignedEmails || []).slice(0, 20).map((e) => e.slice(0, 254)),
      createdAt: (section.createdAt || now).slice(0, 64),
      updatedAt: (section.updatedAt || now).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeStorageSection(
  email: string,
  sectionId: string,
  remainingSections: StorageSection[]
): Promise<SyncStatus> {
  writeLocal(email, 'storage_sections', remainingSections);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(sectionId);
  const path = `users/${uid}/storage_sections/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'storage_sections', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveWorkspaceFile(
  email: string,
  file: WorkspaceFile,
  allFiles: WorkspaceFile[]
): Promise<SyncStatus> {
  writeLocal(email, 'workspace_files', allFiles);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(file.id);
  const path = `users/${uid}/workspace_files/${id}`;
  try {
    const now = new Date().toISOString();
    const content = (file.content || '').slice(0, 120000);
    await setDoc(doc(db, 'users', uid, 'workspace_files', id), {
      id,
      ownerId: uid,
      folderName: (file.folderName.trim() || 'AI Project').slice(0, 160),
      fileName: (file.fileName.trim() || 'file.txt').slice(0, 200),
      content,
      mimeType: (file.mimeType || 'text/plain').slice(0, 120),
      sizeBytes: Math.min(500000, Math.max(0, Number(file.sizeBytes) || content.length)),
      movedToDrive: Boolean(file.movedToDrive),
      driveFileId: file.driveFileId ? file.driveFileId.slice(0, 256) : null,
      createdAt: (file.createdAt || now).slice(0, 64),
      updatedAt: (file.updatedAt || now).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeWorkspaceFile(
  email: string,
  fileId: string,
  remainingFiles: WorkspaceFile[]
): Promise<SyncStatus> {
  writeLocal(email, 'workspace_files', remainingFiles);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(fileId);
  const path = `users/${uid}/workspace_files/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'workspace_files', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveWorkflow(
  email: string,
  workflow: AutomationWorkflow,
  allWorkflows: AutomationWorkflow[]
): Promise<SyncStatus> {
  writeLocal(email, 'workflows', allWorkflows);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(workflow.id);
  const path = `users/${uid}/workflows/${id}`;
  try {
    const now = new Date().toISOString();
    await setDoc(doc(db, 'users', uid, 'workflows', id), {
      id,
      ownerId: uid,
      name: (workflow.name.trim() || 'Automation').slice(0, 160),
      description: (workflow.description || '').slice(0, 2000),
      platform: workflow.platform,
      triggerSchedule: (workflow.triggerSchedule.trim() || 'Manual').slice(0, 120),
      steps: (workflow.steps || []).slice(0, 20).map((s) => String(s).slice(0, 400)),
      enabled: Boolean(workflow.enabled),
      createdAt: (workflow.createdAt || now).slice(0, 64),
      updatedAt: (workflow.updatedAt || now).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function removeWorkflow(
  email: string,
  workflowId: string,
  remainingWorkflows: AutomationWorkflow[]
): Promise<SyncStatus> {
  writeLocal(email, 'workflows', remainingWorkflows);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const id = sanitizeId(workflowId);
  const path = `users/${uid}/workflows/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'workflows', id));
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 'local-fallback';
  }
}

export async function saveSecuritySettings(
  email: string,
  settings: SecuritySettings
): Promise<SyncStatus> {
  writeLocal(email, 'security', settings);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const path = `users/${uid}/settings/security`;
  try {
    await setDoc(doc(db, 'users', uid, 'settings', 'security'), {
      ownerId: uid,
      kind: 'security',
      lockEnabled: Boolean(settings.lockEnabled),
      passwordHash: settings.passwordHash ? settings.passwordHash.slice(0, 300) : null,
      updatedAt: (settings.updatedAt || new Date().toISOString()).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export async function saveDriveRouting(
  email: string,
  routing: DriveRoutingConfig
): Promise<SyncStatus> {
  writeLocal(email, 'drive_routing', routing);
  const uid = getAuthenticatedUid();
  if (!uid) return 'local-fallback';
  const path = `users/${uid}/settings/drive_routing`;
  try {
    await setDoc(doc(db, 'users', uid, 'settings', 'drive_routing'), {
      ownerId: uid,
      kind: 'drive_routing',
      imageAccount: routing.imageAccount ? routing.imageAccount.slice(0, 254) : null,
      videoAccount: routing.videoAccount ? routing.videoAccount.slice(0, 254) : null,
      documentAccount: routing.documentAccount ? routing.documentAccount.slice(0, 254) : null,
      audioAccount: routing.audioAccount ? routing.audioAccount.slice(0, 254) : null,
      updatedAt: (routing.updatedAt || new Date().toISOString()).slice(0, 64),
    });
    return 'synced';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return 'local-fallback';
  }
}

export { FIRESTORE_DATABASE_ID, TAHSIN_PROJECT_ID };
