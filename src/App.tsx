import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  FolderTree,
  HardDrive,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  Mic,
  Shield,
  X,
} from 'lucide-react';
import { AgentView } from './components/AgentView';
import { AutomationHubView } from './components/AutomationHubView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DriveVaultView } from './components/DriveVaultView';
import { GmailHubView } from './components/GmailHubView';
import { NotesTreeView } from './components/NotesTreeView';
import { OverviewView } from './components/OverviewView';
import { SecuritySettingsView } from './components/SecuritySettingsView';
import { SignedOutConnect } from './components/SignedOutConnect';
import { VaultLockScreen } from './components/VaultLockScreen';
import {
  formatBytes,
  getDriveStorageQuota,
  listDriveFiles,
  WorkspaceAuthError,
} from './services/driveService';
import { listGmailMessages } from './services/gmailService';
import {
  addSecondaryGoogleAccount,
  getActiveAccount,
  googleSignIn,
  initAuth,
  logoutAll,
  removeConnectedAccount,
  setActiveAccountEmail,
} from './services/googleAuth';
import {
  DEFAULT_STORAGE_SECTIONS,
  loadWorkspaceData,
  removeAgentTask,
  removeAiPersona,
  removeAutomation,
  removeFolder,
  removeNote,
  removeStorageSection,
  removeWorkflow,
  removeWorkspaceFile,
  saveAgentTask,
  saveAiPersona,
  saveAutomation,
  saveFolder,
  saveNote,
  saveSecuritySettings,
  saveStorageSection,
  saveWorkflow,
  saveWorkspaceFile,
  type SyncStatus,
} from './services/tahsinDb';
import type {
  AutomationWorkflow,
  ConfirmDialogState,
  ConnectedGoogleAccount,
  CustomAiPersona,
  DailyAgentTask,
  DriveFileItem,
  DriveStorageQuota,
  GmailMessageSummary,
  NavSection,
  NoteDocument,
  NoteFolder,
  ReelsHandoffPayload,
  SecuritySettings,
  SocialAutomationItem,
  StorageSection,
  WorkspaceFile,
} from './types';

const PRIMARY_NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'drive', label: 'Storage', icon: HardDrive },
  { id: 'agent', label: 'AI Agent', icon: Mic },
  { id: 'social', label: 'Automation', icon: CalendarClock },
  { id: 'notes', label: 'Notes Tree', icon: FolderTree },
  { id: 'gmail', label: 'Gmail Hub', icon: Mail },
];

const SECURITY_NAV_ITEM = { id: 'security' as NavSection, label: 'Account Lock', icon: Shield };

const AUTHORIZED_OWNER_EMAILS = [
  'tahasinahammed58@gmail.com',
  'tahsinahmedprivate@gmail.com',
];

function isAuthorizedOwnerEmail(email: string): boolean {
  return AUTHORIZED_OWNER_EMAILS.includes(email.trim().toLowerCase());
}

const OWNER_PORTRAIT_URL = './assets/aistudio/Tahasin_Perfect_png_9aa9b730.png';

const DEFAULT_CONFIRM: ConfirmDialogState = {
  isOpen: false,
  title: '',
  description: '',
  confirmLabel: 'Confirm',
  variant: 'primary',
  onConfirm: () => {},
};

export default function App() {
  // Auth state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<ConnectedGoogleAccount[]>([]);
  const [activeAccount, setActiveAccount] = useState<ConnectedGoogleAccount | null>(null);
  const [primaryOwnerEmail, setPrimaryOwnerEmail] = useState<string>(AUTHORIZED_OWNER_EMAILS[0]);
  const loadedOwnerEmailRef = useRef<string | null>(null);

  // Navigation & mobile sidebar
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Live Google Drive state
  const [quota, setQuota] = useState<DriveStorageQuota | null>(null);
  const [accountQuotas, setAccountQuotas] = useState<Record<string, DriveStorageQuota>>({});
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);

  // Live Gmail state
  const [gmailMessages, setGmailMessages] = useState<GmailMessageSummary[]>([]);
  const [isLoadingGmail, setIsLoadingGmail] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);

  // Unified Firebase synced data
  const [folders, setFolders] = useState<NoteFolder[]>([]);
  const [notes, setNotes] = useState<NoteDocument[]>([]);
  const [automations, setAutomations] = useState<SocialAutomationItem[]>([]);
  const [agentTasks, setAgentTasks] = useState<DailyAgentTask[]>([]);
  const [aiPersonas, setAiPersonas] = useState<CustomAiPersona[]>([]);
  const [storageSections, setStorageSections] = useState<StorageSection[]>(
    DEFAULT_STORAGE_SECTIONS
  );
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>([]);
  const [workflows, setWorkflows] = useState<AutomationWorkflow[]>([]);
  const [security, setSecurity] = useState<SecuritySettings>({
    lockEnabled: false,
    passwordHash: null,
    updatedAt: '',
  });
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [syncError, setSyncError] = useState<string | undefined>(undefined);
  const [isVaultLocked, setIsVaultLocked] = useState(false);

  // Reels Studio -> Social Upload handoff inside Automation Hub
  const [pendingReelsHandoff, setPendingReelsHandoff] = useState<ReelsHandoffPayload | null>(null);

  // Confirmation modal
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(DEFAULT_CONFIRM);

  const requestConfirm = useCallback((config: Omit<ConfirmDialogState, 'isOpen'>) => {
    setConfirmDialog({ ...config, isOpen: true });
  }, []);

  const handleAuthExpired = useCallback(() => {
    setAuthNotice('Your Google session expired. Please sign in again to continue.');
    setNeedsAuth(true);
    setActiveAccount(null);
    setAccounts([]);
    loadedOwnerEmailRef.current = null;
  }, []);

  const fetchDriveData = useCallback(
    async (
      account: ConnectedGoogleAccount,
      category: 'all' | 'image' | 'video' | 'document' | 'audio' | 'folder' = 'all',
      query = ''
    ) => {
      setIsLoadingDrive(true);
      try {
        const [q, files] = await Promise.all([
          getDriveStorageQuota(account.accessToken),
          listDriveFiles(account.accessToken, {
            category,
            query,
            accountEmail: account.email,
          }),
        ]);
        setQuota(q);
        setAccountQuotas((prev) => ({ ...prev, [account.email]: q }));
        setDriveFiles(files);
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          handleAuthExpired();
          return;
        }
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [handleAuthExpired]
  );

  const handleRefreshAccountQuota = useCallback(
    (account: ConnectedGoogleAccount) => {
      getDriveStorageQuota(account.accessToken)
        .then((q) => {
          setAccountQuotas((prev) => ({ ...prev, [account.email]: q }));
          if (activeAccount && account.email.toLowerCase() === activeAccount.email.toLowerCase()) {
            setQuota(q);
          }
        })
        .catch(() => {});
    },
    [activeAccount]
  );

  const fetchGmailData = useCallback(
    async (account: ConnectedGoogleAccount, query = '') => {
      setIsLoadingGmail(true);
      setGmailError(null);
      try {
        const msgs = await listGmailMessages(account.accessToken, { query, maxResults: 20 });
        setGmailMessages(msgs);
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          handleAuthExpired();
          return;
        }
        setGmailError(err instanceof Error ? err.message : 'Unable to load Gmail messages.');
      } finally {
        setIsLoadingGmail(false);
      }
    },
    [handleAuthExpired]
  );

  const loadDbForEmail = useCallback(async (email: string, checkLock = false) => {
    const normalized = email.trim().toLowerCase();
    loadedOwnerEmailRef.current = normalized;
    const data = await loadWorkspaceData(normalized);
    setFolders(data.folders);
    setNotes(data.notes);
    setAutomations(data.automations);
    setAgentTasks(data.agentTasks);
    setAiPersonas(data.aiPersonas);
    setStorageSections(
      data.storageSections.length > 0 ? data.storageSections : DEFAULT_STORAGE_SECTIONS
    );
    setWorkspaceFiles(data.workspaceFiles);
    setWorkflows(data.workflows);
    setSecurity(data.security);
    setSyncStatus(data.syncStatus);
    setSyncError(data.syncError);
    if (checkLock && data.security.lockEnabled && data.security.passwordHash) {
      setIsVaultLocked(true);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (_user, _token, connected) => {
        const ownerAcc = connected.find((acc) => isAuthorizedOwnerEmail(acc.email));
        if (!ownerAcc) {
          setAccounts([]);
          setActiveAccount(null);
          setNeedsAuth(true);
          setIsCheckingAuth(false);
          loadedOwnerEmailRef.current = null;
          return;
        }
        const ownerEmailNorm = ownerAcc.email.toLowerCase();
        const current = getActiveAccount() || ownerAcc;
        setPrimaryOwnerEmail(ownerEmailNorm);
        setAccounts(connected);
        setActiveAccount(current);
        setNeedsAuth(!current);
        setIsCheckingAuth(false);
        if (loadedOwnerEmailRef.current !== ownerEmailNorm) {
          void loadDbForEmail(ownerEmailNorm, true);
        }
      },
      () => {
        setAccounts([]);
        setActiveAccount(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
        loadedOwnerEmailRef.current = null;
      }
    );
    return unsubscribe;
  }, [loadDbForEmail]);

  useEffect(() => {
    if (!activeAccount || needsAuth) return;
    fetchDriveData(activeAccount);
    fetchGmailData(activeAccount);
  }, [activeAccount, needsAuth, fetchDriveData, fetchGmailData]);

  useEffect(() => {
    if (needsAuth || accounts.length === 0) return;
    accounts.forEach((acc) => {
      getDriveStorageQuota(acc.accessToken)
        .then((q) => {
          setAccountQuotas((prev) => ({ ...prev, [acc.email]: q }));
        })
        .catch(() => {});
    });
  }, [accounts, needsAuth]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (!isAuthorizedOwnerEmail(result.account.email)) {
        await logoutAll();
        setAccounts([]);
        setActiveAccount(null);
        setNeedsAuth(true);
        setAuthNotice(
          `Access Denied: "${result.account.email}" is not authorized. Only Tahasin Ahammed (${AUTHORIZED_OWNER_EMAILS.join(' / ')}) can unlock Tahasin Server.`
        );
        return;
      }
      const ownerEmailNorm = result.account.email.toLowerCase();
      setPrimaryOwnerEmail(ownerEmailNorm);
      setAccounts(result.accounts);
      setActiveAccount(result.account);
      setNeedsAuth(false);
      await loadDbForEmail(ownerEmailNorm, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('unauthorized-domain')) {
        setAuthNotice(
          `Add "${window.location.hostname}" to Firebase Console → "Tahasin Server 2" (gen-lang-client-0898913492) → Authentication → Settings → Authorized domains, then sign in again.`
        );
      } else {
        setAuthNotice(
          msg && !msg.includes('popup-closed-by-user')
            ? msg
            : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAddAnotherAccount = async () => {
    try {
      const result = await addSecondaryGoogleAccount();
      setAccounts(result.accounts);
      getDriveStorageQuota(result.account.accessToken)
        .then((q) => {
          setAccountQuotas((prev) => ({ ...prev, [result.account.email]: q }));
        })
        .catch(() => {});
    } catch {
      // User closed account picker
    }
  };

  const handleSwitchAccount = (email: string) => {
    const next = setActiveAccountEmail(email);
    if (next) {
      setActiveAccount(next);
    }
  };

  const handleRemoveAccount = (email: string) => {
    const remaining = removeConnectedAccount(email);
    setAccounts(remaining);
    if (remaining.length === 0) {
      setActiveAccount(null);
      setNeedsAuth(true);
    } else if (activeAccount?.email === email) {
      setActiveAccount(remaining[0]);
    }
  };

  const handleSignOut = async () => {
    await logoutAll();
    loadedOwnerEmailRef.current = null;
    setAccounts([]);
    setActiveAccount(null);
    setNeedsAuth(true);
    setIsVaultLocked(false);
    setDriveFiles([]);
    setGmailMessages([]);
    setQuota(null);
  };

  // Database mutation handlers — anchored to the authorized owner profile
  const ownerEmail = activeAccount ? primaryOwnerEmail : '';

  const handleSaveFolder = async (folder: NoteFolder) => {
    if (!ownerEmail) return;
    const next = [...folders.filter((f) => f.id !== folder.id), folder];
    setFolders(next);
    const status = await saveFolder(ownerEmail, folder, next);
    setSyncStatus(status);
  };

  const handleDeleteFolder = async (folderId: string) => {
    if (!ownerEmail) return;
    const nextFolders = folders
      .filter((f) => f.id !== folderId)
      .map((f) => (f.parentId === folderId ? { ...f, parentId: null } : f));
    const nextNotes = notes.map((n) =>
      n.folderId === folderId ? { ...n, folderId: null } : n
    );
    setFolders(nextFolders);
    setNotes(nextNotes);
    const status = await removeFolder(ownerEmail, folderId, nextFolders);
    setSyncStatus(status);
  };

  const handleSaveNote = async (note: NoteDocument) => {
    if (!ownerEmail) return;
    const next = [...notes.filter((n) => n.id !== note.id), note];
    setNotes(next);
    const status = await saveNote(ownerEmail, note, next);
    setSyncStatus(status);
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!ownerEmail) return;
    const next = notes.filter((n) => n.id !== noteId);
    setNotes(next);
    const status = await removeNote(ownerEmail, noteId, next);
    setSyncStatus(status);
  };

  const handleSaveAutomation = async (item: SocialAutomationItem) => {
    if (!ownerEmail) return;
    const next = [item, ...automations.filter((a) => a.id !== item.id)];
    setAutomations(next);
    const status = await saveAutomation(ownerEmail, item, next);
    setSyncStatus(status);
  };

  const handleDeleteAutomation = async (itemId: string) => {
    if (!ownerEmail) return;
    const next = automations.filter((a) => a.id !== itemId);
    setAutomations(next);
    const status = await removeAutomation(ownerEmail, itemId, next);
    setSyncStatus(status);
  };

  const handleSaveAgentTask = async (task: DailyAgentTask) => {
    if (!ownerEmail) return;
    const next = [task, ...agentTasks.filter((t) => t.id !== task.id)];
    setAgentTasks(next);
    const status = await saveAgentTask(ownerEmail, task, next);
    setSyncStatus(status);
  };

  const handleDeleteAgentTask = async (taskId: string) => {
    if (!ownerEmail) return;
    const next = agentTasks.filter((t) => t.id !== taskId);
    setAgentTasks(next);
    const status = await removeAgentTask(ownerEmail, taskId, next);
    setSyncStatus(status);
  };

  const handleSaveAiPersona = async (persona: CustomAiPersona) => {
    if (!ownerEmail) return;
    const next = [...aiPersonas.filter((p) => p.id !== persona.id), persona];
    setAiPersonas(next);
    const status = await saveAiPersona(ownerEmail, persona, next);
    setSyncStatus(status);
  };

  const handleDeleteAiPersona = async (personaId: string) => {
    if (!ownerEmail) return;
    const next = aiPersonas.filter((p) => p.id !== personaId);
    setAiPersonas(next);
    const status = await removeAiPersona(ownerEmail, personaId, next);
    setSyncStatus(status);
  };

  const handleSaveStorageSection = async (section: StorageSection) => {
    if (!ownerEmail) return;
    const exists = storageSections.some((s) => s.id === section.id);
    const next = exists
      ? storageSections.map((s) => (s.id === section.id ? section : s))
      : [...storageSections, section];
    setStorageSections(next);
    const status = await saveStorageSection(ownerEmail, section, next);
    setSyncStatus(status);
  };

  const handleDeleteStorageSection = async (sectionId: string) => {
    if (!ownerEmail) return;
    const next = storageSections.filter((s) => s.id !== sectionId);
    setStorageSections(next);
    const status = await removeStorageSection(ownerEmail, sectionId, next);
    setSyncStatus(status);
  };

  const handleSaveWorkspaceFile = async (file: WorkspaceFile) => {
    if (!ownerEmail) return;
    const exists = workspaceFiles.some((f) => f.id === file.id);
    const next = exists
      ? workspaceFiles.map((f) => (f.id === file.id ? file : f))
      : [file, ...workspaceFiles];
    setWorkspaceFiles(next);
    const status = await saveWorkspaceFile(ownerEmail, file, next);
    setSyncStatus(status);
  };

  const handleDeleteWorkspaceFile = async (fileId: string) => {
    if (!ownerEmail) return;
    const next = workspaceFiles.filter((f) => f.id !== fileId);
    setWorkspaceFiles(next);
    const status = await removeWorkspaceFile(ownerEmail, fileId, next);
    setSyncStatus(status);
  };

  const handleSaveWorkflow = async (workflow: AutomationWorkflow) => {
    if (!ownerEmail) return;
    const exists = workflows.some((w) => w.id === workflow.id);
    const next = exists
      ? workflows.map((w) => (w.id === workflow.id ? workflow : w))
      : [workflow, ...workflows];
    setWorkflows(next);
    const status = await saveWorkflow(ownerEmail, workflow, next);
    setSyncStatus(status);
  };

  const handleDeleteWorkflow = async (workflowId: string) => {
    if (!ownerEmail) return;
    const next = workflows.filter((w) => w.id !== workflowId);
    setWorkflows(next);
    const status = await removeWorkflow(ownerEmail, workflowId, next);
    setSyncStatus(status);
  };

  const handleUpdateSecurity = async (next: SecuritySettings) => {
    if (!ownerEmail) return;
    setSecurity(next);
    const status = await saveSecuritySettings(ownerEmail, next);
    setSyncStatus(status);
  };

  const workspaceContext = useMemo(() => {
    if (!activeAccount) return '';
    const unread = gmailMessages.filter((m) => m.isUnread).length;
    const quotaText = quota
      ? `${formatBytes(quota.usageBytes)} used of ${formatBytes(quota.limitBytes)}`
      : 'not loaded';

    const folderMap = new Map(folders.map((f) => [f.id, f]));
    const resolveFolderPath = (folderId: string | null): string => {
      if (!folderId) return 'Root';
      const parts: string[] = [];
      let currentId: string | null = folderId;
      let depth = 0;
      while (currentId && depth < 8) {
        const folder = folderMap.get(currentId);
        if (!folder) break;
        parts.unshift(folder.name);
        currentId = folder.parentId;
        depth += 1;
      }
      return parts.length > 0 ? parts.join(' / ') : 'Root';
    };

    const sortedNotes = [...notes].sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );

    const noteBlocks: string[] = [];
    let notesChars = 0;
    const MAX_NOTES_CHARS = 18500;
    for (const note of sortedNotes) {
      const folderPath = resolveFolderPath(note.folderId);
      const updated = note.updatedAt ? note.updatedAt.slice(0, 10) : 'unknown date';
      const block = `- [${note.pinned ? 'PINNED · ' : ''}${folderPath}] "${note.title}" (Updated: ${updated})\n  ${(note.content || '(empty note)').trim().slice(0, 2200)}`;
      if (notesChars + block.length > MAX_NOTES_CHARS) break;
      noteBlocks.push(block);
      notesChars += block.length;
    }

    const sectionSummary = storageSections
      .map(
        (s) =>
          `${s.name} -> ${s.assignedEmails.length > 0 ? s.assignedEmails.join(', ') : 'Active Gmail'}`
      )
      .join(' | ');

    return [
      `Active Google account: ${activeAccount.email} (${accounts.length} connected: ${accounts.map((a) => a.email).join(', ')})`,
      `Storage Vault sections: ${sectionSummary}`,
      `Firebase Staging workspace files: ${workspaceFiles.length} (${workspaceFiles.filter((f) => !f.movedToDrive).length} pending move to Drive)`,
      `Active Google Drive storage: ${quotaText}, ${driveFiles.length} recent files visible`,
      `Gmail inbox: ${unread} unread out of ${gmailMessages.length} loaded messages`,
      `Automation hub: ${workflows.length} saved workflows (${workflows.filter((w) => w.enabled).length} active), ${automations.length} scheduled/draft social posts`,
      `Notes tree total: ${notes.length} notes across ${folders.length} folders`,
      noteBlocks.length > 0
        ? `\n=== LIVE NOTES TREE MEMORY (${noteBlocks.length}/${notes.length} indexed) ===\n${noteBlocks.join('\n')}`
        : '\n=== LIVE NOTES TREE MEMORY ===\n(No notes saved yet)',
    ].join('\n');
  }, [
    activeAccount,
    accounts,
    storageSections,
    workspaceFiles,
    quota,
    driveFiles.length,
    gmailMessages,
    notes,
    folders,
    workflows,
    automations.length,
  ]);

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0F17] text-slate-300">
        <div className="text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-sky-400" />
          <p className="mt-3 text-xs text-slate-400">Initializing Tahasin Server...</p>
        </div>
      </div>
    );
  }

  if (needsAuth || !activeAccount) {
    return (
      <SignedOutConnect
        onSignIn={handleLogin}
        isSigningIn={isLoggingIn}
        notice={authNotice}
        authorizedEmail={AUTHORIZED_OWNER_EMAILS.join(' / ')}
      />
    );
  }

  if (isVaultLocked && security.lockEnabled && security.passwordHash) {
    return (
      <VaultLockScreen
        userEmail={activeAccount.email}
        accessToken={activeAccount.accessToken}
        passwordHash={security.passwordHash}
        onUnlock={() => setIsVaultLocked(false)}
        onSignOut={handleSignOut}
      />
    );
  }

  const normalizedSection: NavSection = activeSection === 'reels' ? 'social' : activeSection;
  const currentNavLabel =
    normalizedSection === 'security'
      ? SECURITY_NAV_ITEM.label
      : PRIMARY_NAV_ITEMS.find((item) => item.id === normalizedSection)?.label || 'Overview';

  const SecurityIcon = SECURITY_NAV_ITEM.icon;
  const isOwnerAvatar = isAuthorizedOwnerEmail(activeAccount.email);

  return (
    <div className="flex min-h-screen bg-[#0B0F17] bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.06),transparent_55%)] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="glass-sidebar hidden w-64 shrink-0 flex-col lg:flex">
        <div className="flex h-16 items-center border-b border-slate-800/70 px-6">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            Tahasin Server
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-4" aria-label="Workspace navigation">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = normalizedSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-all whitespace-nowrap ${
                  isActive
                    ? 'bg-sky-500/15 text-sky-300 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.22)]'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/70 p-4 space-y-3">
          <button
            type="button"
            onClick={() => setActiveSection('security')}
            className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-all whitespace-nowrap ${
              normalizedSection === 'security'
                ? 'bg-sky-500/15 text-sky-300 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.22)]'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
            }`}
          >
            <SecurityIcon className="h-4 w-4 shrink-0" />
            <span>{SECURITY_NAV_ITEM.label}</span>
          </button>

          <div className="border-t border-slate-800/70 pt-3 flex items-center gap-3 min-w-0">
            <img
              src={isOwnerAvatar ? OWNER_PORTRAIT_URL : activeAccount.photoURL || OWNER_PORTRAIT_URL}
              alt={activeAccount.displayName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-full border border-sky-500/35 bg-[#0B0F17] object-cover object-top shrink-0"
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-100">
                {activeAccount.displayName}
              </p>
              <p className="truncate text-[11px] text-slate-400">{activeAccount.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800/80 bg-slate-900/50 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <aside className="glass-sidebar relative z-10 flex w-64 flex-col">
            <div className="flex h-14 items-center justify-between border-b border-slate-800/70 px-5">
              <span className="font-display text-base font-bold text-white">Tahasin Server</span>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {PRIMARY_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = normalizedSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setIsMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium ${
                      isActive
                        ? 'bg-sky-500/15 text-sky-300'
                        : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-800/70 p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setActiveSection('security');
                  setIsMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium ${
                  normalizedSection === 'security'
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                <SecurityIcon className="h-4 w-4 shrink-0" />
                <span>{SECURITY_NAV_ITEM.label}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass-header sticky top-0 z-20 flex h-14 lg:h-16 items-center justify-between gap-4 px-4 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                Tahasin Server
              </span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-100 truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {security.lockEnabled && security.passwordHash && (
              <button
                type="button"
                onClick={() => setIsVaultLocked(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
              >
                <Lock className="h-3.5 w-3.5 text-sky-400" />
                Lock
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSection('drive')}
              className="whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400"
            >
              Storage
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-5 lg:p-8">
          <div key={normalizedSection} className="animate-view-enter">
            {normalizedSection === 'overview' && (
              <OverviewView
                activeAccount={activeAccount}
                connectedAccountsCount={accounts.length}
                quota={quota}
                driveFiles={driveFiles}
                isLoadingDrive={isLoadingDrive}
                gmailMessages={gmailMessages}
                isLoadingGmail={isLoadingGmail}
                notes={notes}
                folders={folders}
                automations={automations}
                agentTasks={agentTasks}
                onNavigate={setActiveSection}
              />
            )}

            {normalizedSection === 'agent' && (
              <AgentView
                accessToken={activeAccount.accessToken}
                activeAccount={activeAccount}
                workspaceContext={workspaceContext}
                notesCount={notes.length}
                tasks={agentTasks}
                personas={aiPersonas}
                onSaveTask={handleSaveAgentTask}
                onDeleteTask={handleDeleteAgentTask}
                onSavePersona={handleSaveAiPersona}
                onDeletePersona={handleDeleteAiPersona}
                onSaveWorkspaceFile={handleSaveWorkspaceFile}
                onAuthExpired={handleAuthExpired}
                requestConfirm={requestConfirm}
              />
            )}

            {normalizedSection === 'drive' && (
              <DriveVaultView
                activeAccount={activeAccount}
                accounts={accounts}
                accountQuotas={accountQuotas}
                storageSections={storageSections}
                workspaceFiles={workspaceFiles}
                onSaveSection={handleSaveStorageSection}
                onDeleteSection={handleDeleteStorageSection}
                onSaveWorkspaceFile={handleSaveWorkspaceFile}
                onDeleteWorkspaceFile={handleDeleteWorkspaceFile}
                onSwitchAccount={handleSwitchAccount}
                onAddAccount={handleAddAnotherAccount}
                quota={quota}
                onRefreshQuota={handleRefreshAccountQuota}
                onAuthExpired={handleAuthExpired}
                requestConfirm={requestConfirm}
              />
            )}

            {normalizedSection === 'gmail' && (
              <GmailHubView
                activeAccount={activeAccount}
                accounts={accounts}
                onSwitchAccount={handleSwitchAccount}
                onAddAccount={handleAddAnotherAccount}
                messages={gmailMessages}
                isLoading={isLoadingGmail}
                error={gmailError}
                onRefresh={(q) => fetchGmailData(activeAccount, q)}
                onMessageRead={(id) =>
                  setGmailMessages((prev) =>
                    prev.map((m) => (m.id === id ? { ...m, isUnread: false } : m))
                  )
                }
                onAuthExpired={handleAuthExpired}
                requestConfirm={requestConfirm}
              />
            )}

            {normalizedSection === 'notes' && (
              <NotesTreeView
                folders={folders}
                notes={notes}
                syncStatus={syncStatus}
                onSaveFolder={handleSaveFolder}
                onDeleteFolder={handleDeleteFolder}
                onSaveNote={handleSaveNote}
                onDeleteNote={handleDeleteNote}
                requestConfirm={requestConfirm}
              />
            )}

            {normalizedSection === 'social' && (
              <AutomationHubView
                accessToken={activeAccount.accessToken}
                driveFiles={driveFiles}
                automations={automations}
                workflows={workflows}
                pendingHandoff={pendingReelsHandoff}
                onConsumeHandoff={() => setPendingReelsHandoff(null)}
                onDriveFileUploaded={(file) => {
                  setDriveFiles((prev) => [file, ...prev]);
                  handleRefreshAccountQuota(activeAccount);
                }}
                onSendToSocial={(payload) => {
                  setPendingReelsHandoff(payload);
                }}
                onSaveAutomation={handleSaveAutomation}
                onDeleteAutomation={handleDeleteAutomation}
                onSaveWorkflow={handleSaveWorkflow}
                onDeleteWorkflow={handleDeleteWorkflow}
                onAuthExpired={handleAuthExpired}
                requestConfirm={requestConfirm}
              />
            )}

            {normalizedSection === 'security' && (
              <SecuritySettingsView
                activeAccount={activeAccount}
                accounts={accounts}
                onSwitchAccount={handleSwitchAccount}
                onAddAccount={handleAddAnotherAccount}
                onRemoveAccount={handleRemoveAccount}
                security={security}
                onUpdateSecurity={handleUpdateSecurity}
                onLockNow={() => setIsVaultLocked(true)}
                syncStatus={syncStatus}
                syncError={syncError}
                onResyncDb={() => loadDbForEmail(primaryOwnerEmail, false)}
                onAuthExpired={handleAuthExpired}
                requestConfirm={requestConfirm}
              />
            )}
          </div>
        </main>
      </div>

      <ConfirmDialog
        dialog={confirmDialog}
        onClose={() => setConfirmDialog(DEFAULT_CONFIRM)}
      />
    </div>
  );
}
