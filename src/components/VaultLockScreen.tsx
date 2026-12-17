import { useState, type FormEvent } from 'react';
import { Lock, LogOut } from 'lucide-react';
import { verifyVaultPassword } from '../services/agentApi';

interface VaultLockScreenProps {
  userEmail: string;
  accessToken: string;
  passwordHash: string;
  onUnlock: () => void;
  onSignOut: () => void;
}

export function VaultLockScreen({
  userEmail,
  accessToken,
  passwordHash,
  onUnlock,
  onSignOut,
}: VaultLockScreenProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Enter your vault password to continue.');
      return;
    }

    setIsVerifying(true);
    setError(null);
    try {
      const res = await verifyVaultPassword(accessToken, password, passwordHash);
      if (res.valid) {
        onUnlock();
      } else {
        setError('Incorrect vault password. Please try again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify password.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B0F17] p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-8">
        <div className="flex items-center gap-4">
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full border border-sky-500/40 bg-[#0B0F17]">
            <img
              src="./assets/aistudio/Tahasin_Perfect_png_9aa9b730.png"
              alt="Tahasin Ahammed"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-top"
            />
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Lock className="h-4 w-4" />
          </div>
        </div>

        <h1 className="mt-5 font-display text-2xl font-bold text-white">
          Tahasin Server Locked
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Signed in as <span className="text-slate-200">{userEmail}</span>. Enter your secondary
          vault password to open the workspace.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="vault-passcode"
              className="block text-xs font-medium text-slate-300"
            >
              Vault Password
            </label>
            <input
              id="vault-passcode"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              autoFocus
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isVerifying}
            className="w-full rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-60"
          >
            {isVerifying ? 'Verifying...' : 'Unlock Workspace'}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-800 pt-4 flex items-center justify-between">
          <span className="text-xs text-slate-500">Secondary protection active</span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
