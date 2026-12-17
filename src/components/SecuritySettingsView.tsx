import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Database,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Unlock,
} from 'lucide-react';
import { hashVaultPassword } from '../services/agentApi';
import { WorkspaceAuthError } from '../services/driveService';
import { TAHSIN_PROJECT_ID, type SyncStatus } from '../services/tahsinDb';
import type {
  ConfirmDialogState,
  ConnectedGoogleAccount,
  SecuritySettings,
} from '../types';

interface SecuritySettingsViewProps {
  activeAccount: ConnectedGoogleAccount;
  accounts: ConnectedGoogleAccount[];
  onSwitchAccount: (email: string) => void;
  onAddAccount: () => void;
  onRemoveAccount: (email: string) => void;
  security: SecuritySettings;
  onUpdateSecurity: (next: SecuritySettings) => Promise<void>;
  onLockNow: () => void;
  syncStatus: SyncStatus;
  syncError?: string;
  onResyncDb: () => void;
  onAuthExpired: () => void;
  requestConfirm: (config: Omit<ConfirmDialogState, 'isOpen'>) => void;
}

const FIRESTORE_RULE_SNIPPET = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /tahsin_users/{userId}/{document=**} {
      allow read, write: if true;
    }
  }
}`;

export function SecuritySettingsView({
  activeAccount,
  accounts,
  onSwitchAccount,
  onAddAccount,
  onRemoveAccount,
  security,
  onUpdateSecurity,
  onLockNow,
  syncStatus,
  syncError,
  onResyncDb,
  onAuthExpired,
  requestConfirm,
}: SecuritySettingsViewProps) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedRule, setCopiedRule] = useState(false);

  const handleSetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword.length < 4) {
      setError('Password must be at least 4 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSavingPassword(true);
    try {
      const { hash } = await hashVaultPassword(activeAccount.accessToken, newPassword);
      await onUpdateSecurity({
        lockEnabled: true,
        passwordHash: hash,
        updatedAt: new Date().toISOString(),
      });
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Vault password saved and secondary lock protection is now enabled.');
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to save vault password.');
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleToggleLock = async () => {
    setError(null);
    setNotice(null);

    if (!security.lockEnabled && !security.passwordHash) {
      setError('Set a vault password below before turning on secondary password protection.');
      return;
    }

    await onUpdateSecurity({
      ...security,
      lockEnabled: !security.lockEnabled,
      updatedAt: new Date().toISOString(),
    });
    setNotice(
      !security.lockEnabled
        ? 'Secondary vault password lock enabled.'
        : 'Secondary vault password lock turned off. Google Sign-In will open the console directly.'
    );
  };

  const handleCopyRules = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(FIRESTORE_RULE_SNIPPET).then(() => {
        setCopiedRule(true);
        setTimeout(() => setCopiedRule(false), 2000);
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">
          Accounts, Vault Lock &amp; Firebase Sync
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage multiple connected Gmail accounts, optional secondary password lock, and your
          Firebase cloud sync status.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Multi-Account Google Workspace Manager */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Connected Google Accounts ({accounts.length})
            </h2>
            <p className="text-xs text-slate-400">
              Add as many Gmail accounts as you want during this session to access each account&apos;s
              Drive storage and Gmail inbox.
            </p>
          </div>
          <button
            type="button"
            onClick={onAddAccount}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            <Plus className="h-4 w-4" />
            Connect Another Gmail
          </button>
        </div>

        <div className="mt-4 divide-y divide-slate-800/80">
          {accounts.map((acc) => {
            const isActive = acc.email === activeAccount.email;
            return (
              <div
                key={acc.email}
                className="flex flex-wrap items-center justify-between gap-4 py-3.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {acc.photoURL ? (
                    <img
                      src={acc.photoURL}
                      alt={acc.displayName}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-sky-400">
                      {acc.displayName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{acc.displayName}</p>
                    <p className="truncate text-xs text-slate-400">
                      {acc.email}{' '}
                      <span aria-hidden="true">·</span>{' '}
                      <span className={isActive ? 'text-sky-400 font-medium' : 'text-slate-500'}>
                        {isActive ? 'Active Workspace' : 'Connected'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => onSwitchAccount(acc.email)}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      Switch Active
                    </button>
                  )}
                  {accounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        requestConfirm({
                          title: 'Disconnect Google Account?',
                          description: `Remove ${acc.email} from this active Tahasin Server session?`,
                          confirmLabel: 'Disconnect',
                          variant: 'danger',
                          onConfirm: () => onRemoveAccount(acc.email),
                        })
                      }
                      aria-label={`Disconnect ${acc.email}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Secondary Vault Password Protection */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              <Shield className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Optional Secondary Vault Password
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  By default, signing in with Gmail opens Tahasin Server directly. Turn this on to
                  require an additional hashed password lock.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
            <div>
              <p className="text-sm font-medium text-slate-100">
                Password Lock: {security.lockEnabled ? 'Enabled' : 'Disabled'}
              </p>
              <p className="text-xs text-slate-400">
                {security.passwordHash
                  ? 'Hashed vault password configured'
                  : 'No secondary password set yet'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {security.lockEnabled && security.passwordHash && (
                <button
                  type="button"
                  onClick={onLockNow}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  <Lock className="h-3.5 w-3.5 text-sky-400" />
                  Lock Now
                </button>
              )}
              <button
                type="button"
                onClick={handleToggleLock}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
              >
                {security.lockEnabled ? (
                  <>
                    <Unlock className="h-3.5 w-3.5 text-amber-400" />
                    Disable Lock
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 text-sky-400" />
                    Enable Lock
                  </>
                )}
              </button>
            </div>
          </div>

          <form onSubmit={handleSetPassword} className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="new-vault-pw" className="block text-xs font-medium text-slate-300">
                {security.passwordHash ? 'Change Vault Password' : 'Set New Vault Password'}
              </label>
              <input
                id="new-vault-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 4 characters"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="confirm-vault-pw" className="block text-xs font-medium text-slate-300">
                Confirm Password
              </label>
              <input
                id="confirm-vault-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={isSavingPassword}
              className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {isSavingPassword ? 'Hashing & Saving...' : 'Save & Enable Vault Lock'}
            </button>
          </form>
        </section>

        {/* Firebase tahsin-server Sync Status */}
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              <Database className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Firebase Cloud Database ({TAHSIN_PROJECT_ID})
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Stores your nested notes, folders, social queue, daily AI routines, and hashed
                  lock settings across devices.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onResyncDb}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Re-sync
            </button>
          </div>

          <div className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
              <span className="text-slate-400">Firebase Project</span>
              <span className="font-mono-tabular text-slate-100">{TAHSIN_PROJECT_ID}</span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
              <span className="text-slate-400">GitHub Pages URL</span>
              <a
                href="https://tahasin2005.github.io/Tahsin-Server/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono-tabular text-xs text-sky-400 hover:text-sky-300 truncate max-w-[230px]"
              >
                tahasin2005.github.io/Tahsin-Server
              </a>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
              <span className="text-slate-400">Firestore Rules File</span>
              <span className="font-mono-tabular text-xs text-slate-200">/firestore.rules</span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
              <span className="text-slate-400">Sync State</span>
              <span
                className={
                  syncStatus === 'synced'
                    ? 'font-medium text-emerald-400'
                    : 'font-medium text-amber-400'
                }
              >
                {syncStatus === 'synced' ? 'Cloud Synced' : 'Local Cache Fallback'}
              </span>
            </div>
          </div>

          {syncStatus === 'local-fallback' && (
            <div className="mt-4 rounded-lg border border-amber-500/30 bg-[#0B0F17] p-4 space-y-2.5">
              <p className="text-xs font-semibold text-amber-300">
                Enable Firestore Cloud Sync on {TAHSIN_PROJECT_ID}
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                Your data is safely saved on this browser right now. To sync across phone and PC via
                your <span className="text-slate-200">{TAHSIN_PROJECT_ID}</span> Firebase project,
                create a Firestore database in Firebase Console and apply rules for{' '}
                <code className="text-sky-300">tahsin_users</code>:
              </p>
              {syncError && (
                <p className="font-mono-tabular text-[11px] text-slate-500 truncate">{syncError}</p>
              )}
              <pre className="overflow-x-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono-tabular text-[11px] text-slate-300">
                {FIRESTORE_RULE_SNIPPET}
              </pre>
              <button
                type="button"
                onClick={handleCopyRules}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                {copiedRule ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied Rules
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Firestore Rules
                  </>
                )}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
