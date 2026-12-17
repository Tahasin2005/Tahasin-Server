import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Film, RefreshCw, Send, Upload } from 'lucide-react';
import { uploadFileToDrive, WorkspaceAuthError } from '../services/driveService';
import type { DriveFileItem, ReelsHandoffPayload } from '../types';

interface ReelsStudioViewProps {
  accessToken: string;
  onDriveFileUploaded: (file: DriveFileItem) => void;
  onSendToSocial: (payload: ReelsHandoffPayload) => void;
  onAuthExpired: () => void;
}

const STANDALONE_STUDIO_URL = './assets/aistudio/Reels_Maker_Studio_Standalone_c9f3bf5c.html';

export function ReelsStudioView({
  accessToken,
  onDriveFileUploaded,
  onSendToSocial,
  onAuthExpired,
}: ReelsStudioViewProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const accessTokenRef = useRef(accessToken);

  const [studioKey, setStudioKey] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<DriveFileItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);

  const syncStudioBridge = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const origin = window.location.origin;
    try {
      win.postMessage({ type: 'klorix-theme' }, origin);
      win.postMessage({ type: 'klorix-ai-config', managedReady: true }, origin);
    } catch {
      // Ignore cross-frame timing errors before iframe document settles
    }
  }, []);

  useEffect(() => {
    const handleMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data as { type?: string; id?: string } | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'klorix-ai-ready-ack') {
        syncStudioBridge();
        return;
      }

      if (data.type === 'klorix-token-req' && typeof data.id === 'string') {
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: 'klorix-token-res',
            id: data.id,
            token: accessTokenRef.current || '',
          },
          window.location.origin
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [syncStudioBridge]);

  const handleVideoFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsUploading(true);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadFileToDrive(
        accessToken,
        file,
        'video',
        'YouTube Video / Thumbnail',
        false
      );
      setUploadedFile(uploaded);
      onDriveFileUploaded(uploaded);
      setNotice(
        `Saved "${uploaded.name}" directly to Google Drive (Tahasin Server / Videos). Ready to queue in Social Studio.`
      );
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to upload video to Google Drive.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSendToSocialStudio = () => {
    onSendToSocial({
      title: uploadedFile ? uploadedFile.name.replace(/\.[^.]+$/, '') : 'New 9:16 Reel',
      hook: '',
      caption: '',
      hashtags: ['#TahasinServer', '#Reels', '#YouTubeShorts'],
      mediaFile: uploadedFile || undefined,
    });
  };

  return (
    <div className="flex h-full min-h-[calc(100vh-88px)] flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Film className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-base font-bold text-white truncate">
              Reels Maker Studio
            </h1>
            <p className="text-xs text-slate-400 truncate">
              Animation Story, Comparison (তফাৎ) &amp; Tasbih Dhikr Studio · Connected to Tahasin
              Server AI &amp; Voice
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            onChange={handleVideoFileSelected}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5 text-sky-400" />
            {isUploading ? 'Uploading to Drive...' : 'Upload Rendered Video to Drive'}
          </button>

          <button
            type="button"
            onClick={handleSendToSocialStudio}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400"
          >
            <Send className="h-3.5 w-3.5" />
            Queue in Social Studio
          </button>

          <button
            type="button"
            onClick={() => setStudioKey((k) => k + 1)}
            aria-label="Reload Reels Maker Studio"
            title="Reload Studio"
            className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-[#0B0F17] p-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="relative flex-1 overflow-hidden rounded-xl border border-slate-800 bg-[#0B0F17] min-h-[760px]">
        <iframe
          key={studioKey}
          ref={iframeRef}
          src={STANDALONE_STUDIO_URL}
          title="Tahasin Server Reels Maker Studio"
          onLoad={syncStudioBridge}
          allow="microphone; autoplay; clipboard-read; clipboard-write"
          className="h-full min-h-[760px] w-full border-0 bg-[#0B0F17]"
        />
      </div>
    </div>
  );
}
