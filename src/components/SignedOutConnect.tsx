import { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';

interface SignedOutConnectProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  authorizedEmail: string;
}

const OWNER_PORTRAIT_URL = './assets/aistudio/Tahasin_Perfect_png_9aa9b730.png';

export function SignedOutConnect({
  onSignIn,
  isSigningIn,
  notice,
  authorizedEmail,
}: SignedOutConnectProps) {
  const [portraitError, setPortraitError] = useState(false);

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#0B0F17] px-4 py-8 text-slate-100 sm:px-6">
      {/* Subtle architectural grid & ambient rim glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(56,189,248,0.12),_transparent_58%)]"
      />

      <main className="relative z-10 w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0F1522] shadow-2xl">
        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Left Portrait Stage — Tahasin's Official Owner Presence */}
          <div className="relative flex flex-col justify-end overflow-hidden border-b border-slate-800/80 bg-gradient-to-b from-[#131C2E] via-[#0E1525] to-[#090D16] md:col-span-5 md:border-b-0 md:border-r min-h-[300px] sm:min-h-[360px] md:min-h-[500px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-10 mx-auto h-64 w-64 rounded-full bg-sky-500/15 blur-3xl"
            />

            {!portraitError ? (
              <div className="relative flex h-full w-full items-end justify-center px-4 pt-8">
                <img
                  src={OWNER_PORTRAIT_URL}
                  alt="Tahasin Ahammed — Authorized Owner of Tahasin Server"
                  referrerPolicy="no-referrer"
                  onError={() => setPortraitError(true)}
                  className="max-h-[340px] w-auto object-contain object-bottom drop-shadow-[0_18px_36px_rgba(0,0,0,0.75)] md:max-h-[450px]"
                />
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <ShieldCheck className="h-12 w-12 text-sky-400" />
                <p className="mt-4 font-display text-lg font-semibold text-white">
                  Tahasin Ahammed
                </p>
              </div>
            )}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#090D16] via-[#090D16]/70 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 px-6 pb-5 pt-2">
              <p className="font-display text-base font-bold tracking-tight text-white">
                Tahasin Ahammed
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                System Owner &amp; Master Administrator
              </p>
            </div>
          </div>

          {/* Right Private Console Authentication Gate */}
          <div className="flex flex-col justify-between p-6 sm:p-10 md:col-span-7">
            <div>
              <div className="flex items-center gap-2.5 text-sky-400">
                <Lock className="h-4 w-4 shrink-0" />
                <span className="text-xs font-semibold uppercase tracking-[0.16em]">
                  Private Command System
                </span>
              </div>

              <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Tahasin Server
              </h1>

              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Authorized Owner Access Only. This personal console is strictly private and reserved
                for <span className="font-medium text-white">Tahasin Ahammed</span>.
              </p>

              <p className="mt-3 text-xs leading-relaxed text-slate-400">
                Sign in with your authorized Google account to unlock Google Drive Vault,
                multi-account Gmail, Firebase Notes Tree, 9:16 Reels Maker Studio, Social
                Automation, and your personal Voice AI Chief-of-Staff.
              </p>

              <div className="mt-8 space-y-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block' }}
                        aria-hidden="true"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Verifying Owner Identity...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>

                {notice && (
                  <p
                    role="alert"
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200"
                  >
                    {notice}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-10 border-t border-slate-800/80 pt-5 space-y-1.5">
              <p className="font-mono-tabular text-[11px] text-slate-400">
                Authorized Primary ID: <span className="text-slate-200">{authorizedEmail}</span>
              </p>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Unauthorized accounts are automatically blocked. OAuth tokens remain strictly in
                active memory; additional Gmail accounts can be linked after owner verification.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
