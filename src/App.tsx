import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Film,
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
import { ConfirmDialog } from './components/ConfirmDialog';
import { DriveVaultView } from './components/DriveVaultView';
import { GmailHubView } from './components/GmailHubView';
import { NotesTreeView } from './components/NotesTreeView';
import { OverviewView } from './components/OverviewView';
import { ReelsStudioView } from './components/ReelsStudioView';
import { SecuritySettingsView } from './components/SecuritySettingsView';
import { SignedOutConnect } from './components/SignedOutConnect';
import { SocialStudioView } from './components/SocialStudioView';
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
  DEFAULT_DRIVE_ROUTING,
  loadWorkspaceData,
  removeAgentTask,
  removeAiPersona,
  removeAutomation,
  removeFolder,
  removeNote,
  saveAgentTask,
  saveAiPersona,
  saveAutomation,
  saveDriveRouting,
  saveFolder,
  saveNote,
  saveSecuritySettings,
  type SyncStatus,
} from './services/tahsinDb';
import type {
  ConfirmDialogState,
  ConnectedGoogleAccount,
  CustomAiPersona,
  DailyAgentTask,
  DriveFileItem,
  DriveRoutingConfig,
  DriveStorageQuota,
  GmailMessageSummary,
  NavSection,
  NoteDocument,
  NoteFolder,
  ReelsHandoffPayload,
  SecuritySettings,
  SocialAutomationItem,
} from './types';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'agent', label: 'AI Agent', icon: Mic },
  { id: 'reels', label: 'Reels Studio', icon: Film },
  { id: 'drive', label: 'Drive Vault', icon: HardDrive },
  { id: 'gmail', label: 'Gmail Hub', icon: Mail },
  { id: 'notes', label: 'Notes Tree', icon: FolderTree },
  { id: 'social', label: 'Social Studio', icon: CalendarClock },
  { id: 'security', label: 'Accounts & Lock', icon: Shield },
];

const AUTHORIZED_OWNER_EMAIL = 'tahasinahammed58@gmail.com';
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

  // Navigation & mobile sidebar
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Live Google Drive state
  const [quota, setQuota] = useState<DriveStorageQuota | null>(null);
  const [accountQuotas, setAccountQuotas] = useState<Record<string, DriveStorageQuota>>({});
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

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
  const [driveRouting, setDriveRouting] = useState<DriveRoutingConfig>(DEFAULT_DRIVE_ROUTING);
  const [security, setSecurity] = useState<SecuritySettings>({
    lockEnabled: false,
    passwordHash: null,
    updatedAt: '',
  });
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [syncError, setSyncError] = useState<string | undefined>(undefined);
  const [isVaultLocked, setIsVaultLocked] = useState(false);

  // Reels Studio -> Social Studio handoff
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
  }, []);

  const fetchDriveData = useCallback(
    async (
      account: ConnectedGoogleAccount,
      category: 'all' | 'image' | 'video' | 'document' | 'audio' | 'folder' = 'all',
      query = ''
    ) => {
      setIsLoadingDrive(true);
      setDriveError(null);
      try {
        const [q, files] = await Promise.all([
          getDriveStorageQuota(account.accessToken),
          listDriveFiles(account.accessToken, { category, query }),
        ]);
        setQuota(q);
        setAccountQuotas((prev) => ({ ...prev, [account.email]: q }));
        setDriveFiles(files);
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          handleAuthExpired();
          return;
        }
        setDriveError(err instanceof Error ? err.message : 'Unable to load Google Drive.');
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [handleAuthExpired]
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
    const data = await loadWorkspaceData(email);
    setFolders(data.folders);
    setNotes(data.notes);
    setAutomations(data.automations);
    setAgentTasks(data.agentTasks);
    setAiPersonas(data.aiPersonas);
    setDriveRouting(data.driveRouting);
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
        const hasAuthorizedOwner = connected.some(
          (acc) => acc.email.toLowerCase() === AUTHORIZED_OWNER_EMAIL
        );
        if (!hasAuthorizedOwner) {
          setAccounts([]);
          setActiveAccount(null);
          setNeedsAuth(true);
          setIsCheckingAuth(false);
          return;
        }
        const current = getActiveAccount() || connected[0] || null;
        setAccounts(connected);
        setActiveAccount(current);
        setNeedsAuth(!current);
        setIsCheckingAuth(false);
      },
      () => {
        setAccounts([]);
        setActiveAccount(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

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
      if (result.account.email.toLowerCase() !== AUTHORIZED_OWNER_EMAIL) {
        await logoutAll();
        setAccounts([]);
        setActiveAccount(null);
        setNeedsAuth(true);
        setAuthNotice(
          `Access Denied: "${result.account.email}" is not authorized. Only Tahasin Ahammed (${AUTHORIZED_OWNER_EMAIL}) can unlock Tahasin Server.`
        );
        return;
      }
      setAccounts(result.accounts);
      setActiveAccount(result.account);
      setNeedsAuth(false);
      await loadDbForEmail(AUTHORIZED_OWNER_EMAIL, true);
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
    setAccounts([]);
    setActiveAccount(null);
    setNeedsAuth(true);
    setIsVaultLocked(false);
    setDriveFiles([]);
    setGmailMessages([]);
    setQuota(null);
  };

  // Database mutation handlers — anchored to the authorized owner profile
  const ownerEmail = activeAccount ? AUTHORIZED_OWNER_EMAIL : '';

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

  const handleSaveDriveRouting = async (next: DriveRoutingConfig) => {
    if (!ownerEmail) return;
    setDriveRouting(next);
    const status = await saveDriveRouting(ownerEmail, next);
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

    const routingSummary = [
      `Images -> ${driveRouting.imageAccount || 'Active Gmail'}`,
      `Videos -> ${driveRouting.videoAccount || 'Active Gmail'}`,
      `Documents -> ${driveRouting.documentAccount || 'Active Gmail'}`,
      `Audio -> ${driveRouting.audioAccount || 'Active Gmail'}`,
    ].join(' | ');

    return [
      `Active Google account: ${activeAccount.email} (${accounts.length} connected: ${accounts.map((a) => a.email).join(', ')})`,
      `Dedicated Drive routing: ${routingSummary}`,
      `Active Google Drive storage: ${quotaText}, ${driveFiles.length} recent files visible`,
      `Gmail inbox: ${unread} unread out of ${gmailMessages.length} loaded messages`,
      `Social automation queue: ${automations.length} posts`,
      `Notes tree total: ${notes.length} notes across ${folders.length} folders`,
      noteBlocks.length > 0
        ? `\n=== LIVE NOTES TREE MEMORY (${noteBlocks.length}/${notes.length} indexed) ===\n${noteBlocks.join('\n')}`
        : '\n=== LIVE NOTES TREE MEMORY ===\n(No notes saved yet)',
    ].join('\n');
  }, [
    activeAccount,
    accounts,
    driveRouting,
    quota,
    driveFiles.length,
    gmailMessages,
    notes,
    folders,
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
        authorizedEmail={AUTHORIZED_OWNER_EMAIL}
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

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeSection)?.label || 'Overview';

  return (
    <div className="flex min-h-screen bg-[#0B0F17] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#0E1420] lg:flex">
        <div className="flex h-16 items-center border-b border-slate-800/80 px-6">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            Tahasin Server
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-4" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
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

        <div className="border-t border-slate-800/80 p-4 space-y-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={
                activeAccount.email.toLowerCase() === AUTHORIZED_OWNER_EMAIL
                  ? OWNER_PORTRAIT_URL
                  : activeAccount.photoURL || OWNER_PORTRAIT_URL
              }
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
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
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
            className="fixed inset-0 bg-black/70"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-slate-800 bg-[#0E1420]">
            <div className="flex h-14 items-center justify-between border-b border-slate-800 px-5">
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
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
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
            <div className="border-t border-slate-800 p-4">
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
        <header className="sticky top-0 z-20 flex h-14 lg:h-16 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#0B0F17]/95 px-4 backdrop-blur-xs lg:px-8">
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
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-800 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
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
              Drive Upload
            </button>
          </div>
        </header>

        <main
          className={
            activeSection === 'reels'
              ? 'w-full flex-1 p-3 lg:p-5'
              : 'mx-auto w-full max-w-7xl flex-1 p-5 lg:p-8'
          }
        >
          {activeSection === 'overview' && (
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

          {activeSection === 'agent' && (
            <AgentView
              accessToken={activeAccount.accessToken}
              workspaceContext={workspaceContext}
              notesCount={notes.length}
              tasks={agentTasks}
              personas={aiPersonas}
              onSaveTask={handleSaveAgentTask}
              onDeleteTask={handleDeleteAgentTask}
              onSavePersona={handleSaveAiPersona}
              onDeletePersona={handleDeleteAiPersona}
              onAuthExpired={handleAuthExpired}
              requestConfirm={requestConfirm}
            />
          )}

          {activeSection === 'reels' && (
            <ReelsStudioView
              accessToken={activeAccount.accessToken}
              onDriveFileUploaded={(file) => {
                setDriveFiles((prev) => [file, ...prev]);
                getDriveStorageQuota(activeAccount.accessToken)
                  .then((q) => {
                    setQuota(q);
                    setAccountQuotas((prev) => ({ ...prev, [activeAccount.email]: q }));
                  })
                  .catch(() => {});
              }}
              onSendToSocial={(payload) => {
                setPendingReelsHandoff(payload);
                setActiveSection('social');
              }}
              onAuthExpired={handleAuthExpired}
            />
          )}

          {activeSection === 'drive' && (
            <DriveVaultView
              activeAccount={activeAccount}
              accounts={accounts}
              accountQuotas={accountQuotas}
              driveRouting={driveRouting}
              onSaveDriveRouting={handleSaveDriveRouting}
              onSwitchAccount={handleSwitchAccount}
              onAddAccount={handleAddAnotherAccount}
              quota={quota}
              files={driveFiles}
              isLoading={isLoadingDrive}
              error={driveError}
              onRefresh={(cat, q) => fetchDriveData(activeAccount, cat, q)}
              onFileAdded={(file, targetEmail) => {
                if (targetEmail.toLowerCase() === activeAccount.email.toLowerCase()) {
                  setDriveFiles((prev) => [file, ...prev]);
                }
                const targetAcc = accounts.find(
                  (a) => a.email.toLowerCase() === targetEmail.toLowerCase()
                );
                if (targetAcc) {
                  getDriveStorageQuota(targetAcc.accessToken)
                    .then((q) => {
                      setAccountQuotas((prev) => ({ ...prev, [targetAcc.email]: q }));
                      if (targetAcc.email.toLowerCase() === activeAccount.email.toLowerCase()) {
                        setQuota(q);
                      }
                    })
                    .catch(() => {});
                }
              }}
              onFileUpdated={(updated) =>
                setDriveFiles((prev) =>
                  prev.map((f) => (f.id === updated.id ? updated : f))
                )
              }
              onFileDeleted={(fileId) =>
                setDriveFiles((prev) => prev.filter((f) => f.id !== fileId))
              }
              onAuthExpired={handleAuthExpired}
              requestConfirm={requestConfirm}
            />
          )}

          {activeSection === 'gmail' && (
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

          {activeSection === 'notes' && (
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

          {activeSection === 'social' && (
            <SocialStudioView
              accessToken={activeAccount.accessToken}
              driveFiles={driveFiles}
              automations={automations}
              pendingHandoff={pendingReelsHandoff}
              onConsumeHandoff={() => setPendingReelsHandoff(null)}
              onSaveAutomation={handleSaveAutomation}
              onDeleteAutomation={handleDeleteAutomation}
              onAuthExpired={handleAuthExpired}
              requestConfirm={requestConfirm}
            />
          )}

          {activeSection === 'security' && (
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
              onResyncDb={() => loadDbForEmail(AUTHORIZED_OWNER_EMAIL, false)}
              onAuthExpired={handleAuthExpired}
              requestConfirm={requestConfirm}
            />
          )}
        </main>
      </div>

      <ConfirmDialog
        dialog={confirmDialog}
        onClose={() => setConfirmDialog(DEFAULT_CONFIRM)}
      />
    </div>
  );
}
