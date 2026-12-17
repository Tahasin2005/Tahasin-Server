import {
  ArrowRight,
  CalendarClock,
  FolderTree,
  HardDrive,
  Mail,
  Mic,
  Upload,
} from 'lucide-react';
import { formatBytes } from '../services/driveService';
import type {
  ConnectedGoogleAccount,
  DailyAgentTask,
  DriveFileItem,
  DriveStorageQuota,
  GmailMessageSummary,
  NavSection,
  NoteDocument,
  NoteFolder,
  SocialAutomationItem,
} from '../types';

interface OverviewViewProps {
  activeAccount: ConnectedGoogleAccount;
  connectedAccountsCount: number;
  quota: DriveStorageQuota | null;
  driveFiles: DriveFileItem[];
  isLoadingDrive: boolean;
  gmailMessages: GmailMessageSummary[];
  isLoadingGmail: boolean;
  notes: NoteDocument[];
  folders: NoteFolder[];
  automations: SocialAutomationItem[];
  agentTasks: DailyAgentTask[];
  onNavigate: (section: NavSection) => void;
}

export function OverviewView({
  activeAccount,
  connectedAccountsCount,
  quota,
  driveFiles,
  isLoadingDrive,
  gmailMessages,
  isLoadingGmail,
  notes,
  folders,
  automations,
  agentTasks,
  onNavigate,
}: OverviewViewProps) {
  const unreadCount = gmailMessages.filter((m) => m.isUnread).length;
  const usagePercent =
    quota && quota.limitBytes > 0
      ? Math.min(100, (quota.usageBytes / quota.limitBytes) * 100)
      : 0;
  const pinnedNotes = notes.filter((n) => n.pinned).slice(0, 4);
  const recentFiles = driveFiles.slice(0, 5);
  const activeAutomations = automations.filter((a) => a.status === 'Scheduled').length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="hidden h-16 w-16 shrink-0 overflow-hidden rounded-full border border-sky-500/35 bg-[#111827] sm:block">
            <img
              src="./assets/aistudio/Tahasin_Perfect_png_9aa9b730.png"
              alt="Tahasin Ahammed"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-top"
            />
          </div>
          <div>
            <p className="text-xs font-medium text-sky-400">
              Command Center · {activeAccount.email} · {connectedAccountsCount} Connected{' '}
              {connectedAccountsCount === 1 ? 'Account' : 'Accounts'}
            </p>
            <h1 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-white">
              Welcome back, Boss
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              All connected Google Drive storage, Gmail threads, Firebase notes, Reels Studio, and AI
              workflows in one place.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('reels')}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#111827] px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800"
          >
            <Upload className="h-4 w-4 text-sky-400" />
            Reels Studio
          </button>
          <button
            type="button"
            onClick={() => onNavigate('drive')}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#111827] px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800"
          >
            <HardDrive className="h-4 w-4 text-sky-400" />
            Drive Vault
          </button>
          <button
            type="button"
            onClick={() => onNavigate('agent')}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400"
          >
            <Mic className="h-4 w-4" />
            Open AI Agent
          </button>
        </div>
      </div>

      {/* 4-column live metric strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('drive')}
          className="group rounded-xl border border-slate-800 bg-[#111827] p-5 text-left transition-colors hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Google Drive Storage</span>
            <HardDrive className="h-4 w-4 text-sky-400" />
          </div>
          {isLoadingDrive && !quota ? (
            <div className="mt-3 h-7 w-32 animate-pulse rounded bg-slate-800" />
          ) : (
            <p className="mt-3 font-mono-tabular text-2xl font-semibold text-white">
              {quota ? formatBytes(quota.usageBytes) : '0 B'}
            </p>
          )}
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-sky-400 transition-all"
              style={{ width: `${usagePercent}%` }}
            />
          </div>
          <p className="mt-2 font-mono-tabular text-xs text-slate-400">
            {quota && quota.limitBytes > 0
              ? `of ${formatBytes(quota.limitBytes)} (${usagePercent.toFixed(1)}%)`
              : `${driveFiles.length} items indexed`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('gmail')}
          className="group rounded-xl border border-slate-800 bg-[#111827] p-5 text-left transition-colors hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Gmail Inbox</span>
            <Mail className="h-4 w-4 text-sky-400" />
          </div>
          {isLoadingGmail && gmailMessages.length === 0 ? (
            <div className="mt-3 h-7 w-24 animate-pulse rounded bg-slate-800" />
          ) : (
            <p className="mt-3 font-mono-tabular text-2xl font-semibold text-white">
              {unreadCount} Unread
            </p>
          )}
          <p className="mt-3 text-xs text-slate-400">
            {gmailMessages.length} recent messages loaded from active Gmail account
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('notes')}
          className="group rounded-xl border border-slate-800 bg-[#111827] p-5 text-left transition-colors hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Notes & Folders</span>
            <FolderTree className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-3 font-mono-tabular text-2xl font-semibold text-white">
            {notes.length} Notes
          </p>
          <p className="mt-3 text-xs text-slate-400">
            {folders.length} folders · {pinnedNotes.length} pinned to top
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('social')}
          className="group rounded-xl border border-slate-800 bg-[#111827] p-5 text-left transition-colors hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Automation Queue</span>
            <CalendarClock className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-3 font-mono-tabular text-2xl font-semibold text-white">
            {activeAutomations} Scheduled
          </p>
          <p className="mt-3 text-xs text-slate-400">
            {automations.length} total posts · {agentTasks.filter((t) => t.enabled).length} AI
            routines active
          </p>
        </button>
      </div>

      {/* Main 2-column summary panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Recent Google Drive Files
              </h2>
              <p className="text-xs text-slate-400">
                Direct live view from {activeAccount.email}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('drive')}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap shrink-0"
            >
              Manage Vault
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {isLoadingDrive && recentFiles.length === 0 ? (
            <div className="mt-4 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-800/70" />
              ))}
            </div>
          ) : recentFiles.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-400">No files found in this Google Drive yet.</p>
              <button
                type="button"
                onClick={() => onNavigate('drive')}
                className="mt-3 rounded-lg bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Upload First File
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {recentFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-100">{file.name}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {file.appProperties?.tahsinPurpose || file.mimeType.split('/').pop()}{' '}
                      <span aria-hidden="true">·</span>{' '}
                      <span className="font-mono-tabular">
                        {new Date(file.modifiedTime).toLocaleDateString()}
                      </span>
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap shrink-0">
                    {file.sizeBytes > 0 ? formatBytes(file.sizeBytes) : 'Folder / Doc'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-5">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Pinned Notes & Quick Access
              </h2>
              <p className="text-xs text-slate-400">Top-priority notes from your folder tree</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notes')}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap shrink-0"
            >
              Open Notes
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {pinnedNotes.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-400">
                Pin important notes inside Notes Tree to keep them surfaced here.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('notes')}
                className="mt-3 rounded-lg bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Create First Note
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {pinnedNotes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => onNavigate('notes')}
                  className="block w-full py-3 text-left transition-colors hover:text-sky-300"
                >
                  <p className="truncate text-sm font-medium text-slate-100">{note.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">
                    {note.content || 'Empty note'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
