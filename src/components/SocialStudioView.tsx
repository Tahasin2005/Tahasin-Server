import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  CheckSquare,
  Copy,
  ExternalLink,
  Info,
  Link2,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Youtube,
} from 'lucide-react';
import { generateSocialSeo } from '../services/agentApi';
import { fetchDriveFileBlobUrl, WorkspaceAuthError } from '../services/driveService';
import {
  getMyYouTubeChannel,
  uploadVideoToYouTube,
  type YouTubeChannelInfo,
  type YouTubeUploadResult,
} from '../services/youtubeService';
import type {
  ConfirmDialogState,
  DriveFileItem,
  ReelsHandoffPayload,
  SocialAutomationItem,
  SocialPlatform,
} from '../types';

interface SocialStudioViewProps {
  accessToken: string;
  driveFiles: DriveFileItem[];
  automations: SocialAutomationItem[];
  pendingHandoff: ReelsHandoffPayload | null;
  onConsumeHandoff: () => void;
  onSaveAutomation: (item: SocialAutomationItem) => void;
  onDeleteAutomation: (itemId: string) => void;
  onAuthExpired: () => void;
  requestConfirm: (config: Omit<ConfirmDialogState, 'isOpen'>) => void;
}

const PLATFORMS: SocialPlatform[] = ['YouTube', 'Facebook', 'Instagram', 'TikTok', 'X'];

const PLATFORM_API_GUIDE: Array<{
  platform: SocialPlatform;
  apiName: string;
  portal: string;
  note: string;
}> = [
  {
    platform: 'YouTube',
    apiName: 'YouTube Data API v3 (youtube.upload)',
    portal: 'console.cloud.google.com',
    note: 'Connects via your Gmail Google account to upload Videos & Shorts with scheduled publishAt times.',
  },
  {
    platform: 'Facebook',
    apiName: 'Meta Graph API (pages_manage_posts)',
    portal: 'developers.facebook.com',
    note: 'Supports Facebook Pages (automated posting to personal profiles is blocked by Meta).',
  },
  {
    platform: 'Instagram',
    apiName: 'Instagram Graph API (instagram_content_publish)',
    portal: 'developers.facebook.com',
    note: 'Works with Instagram Business or Creator accounts linked to your Facebook Page.',
  },
  {
    platform: 'TikTok',
    apiName: 'TikTok Content Posting API',
    portal: 'developers.tiktok.com',
    note: 'Uploads vertical 9:16 videos as drafts or direct posts after TikTok app review.',
  },
  {
    platform: 'X',
    apiName: 'X API v2 (OAuth 2.0)',
    portal: 'developer.x.com',
    note: 'Posts text, images, and short video clips via OAuth 2.0 user tokens.',
  },
];

export function SocialStudioView({
  accessToken,
  driveFiles,
  automations,
  pendingHandoff,
  onConsumeHandoff,
  onSaveAutomation,
  onDeleteAutomation,
  onAuthExpired,
  requestConfirm,
}: SocialStudioViewProps) {
  const [filterPlatform, setFilterPlatform] = useState<'All' | SocialPlatform>('All');
  const [showApiGuide, setShowApiGuide] = useState(false);

  // Multi-platform selection (cross-posting!)
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>([
    'YouTube',
    'Facebook',
  ]);
  const [accountName, setAccountName] = useState('');
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState<'Bengali' | 'English'>('Bengali');
  const [selectedDriveFileId, setSelectedDriveFileId] = useState('');
  const [title, setTitle] = useState('');
  const [hook, setHook] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [autoSeoEnabled, setAutoSeoEnabled] = useState(true);
  const [seoTips, setSeoTips] = useState<string[]>([]);
  const [recommendedTime, setRecommendedTime] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live YouTube Channel & Direct Upload state
  const [ytChannel, setYtChannel] = useState<YouTubeChannelInfo | null>(null);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytNotice, setYtNotice] = useState<string | null>(null);
  const [ytPrivacy, setYtPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [isUploadingYt, setIsUploadingYt] = useState(false);
  const [ytUploadResult, setYtUploadResult] = useState<YouTubeUploadResult | null>(null);
  const ytLocalFileInputRef = useRef<HTMLInputElement | null>(null);

  const loadYouTubeChannel = useCallback(async () => {
    setYtLoading(true);
    setYtNotice(null);
    try {
      const ch = await getMyYouTubeChannel(accessToken);
      setYtChannel(ch);
      if (!ch) {
        setYtNotice('No YouTube channel found on this Google account.');
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setYtChannel(null);
      setYtNotice(
        err instanceof Error ? err.message : 'Unable to fetch connected YouTube channel.'
      );
    } finally {
      setYtLoading(false);
    }
  }, [accessToken, onAuthExpired]);

  useEffect(() => {
    loadYouTubeChannel();
  }, [loadYouTubeChannel]);

  const executeYouTubeUpload = async (fileBlob: Blob, fileName: string) => {
    setIsUploadingYt(true);
    setError(null);
    setNotice(null);
    setYtUploadResult(null);
    try {
      const tags = hashtagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const fullDescription = [hook.trim(), caption.trim(), hashtagsText.trim()]
        .filter(Boolean)
        .join('\n\n');
      const publishAtIso = scheduledFor ? new Date(scheduledFor).toISOString() : undefined;

      const uploaded = await uploadVideoToYouTube(accessToken, {
        file: fileBlob,
        fileName,
        title: title.trim() || topic.trim() || fileName.replace(/\.[^.]+$/, ''),
        description: fullDescription,
        tags,
        privacyStatus: ytPrivacy,
        publishAtIso,
      });

      setYtUploadResult(uploaded);
      setNotice(`Uploaded "${uploaded.title}" directly to your YouTube channel!`);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'YouTube direct upload failed.');
    } finally {
      setIsUploadingYt(false);
    }
  };

  const handleRequestYouTubeUpload = (localFile?: File) => {
    const driveVideo =
      selectedMedia && selectedMedia.mimeType.startsWith('video/') ? selectedMedia : null;

    if (!localFile && !driveVideo) {
      ytLocalFileInputRef.current?.click();
      return;
    }

    const targetName = localFile ? localFile.name : driveVideo!.name;
    const targetTitle = title.trim() || topic.trim() || targetName.replace(/\.[^.]+$/, '');
    const visibilityLabel = scheduledFor ? `Scheduled (${scheduledFor})` : ytPrivacy;

    requestConfirm({
      title: 'Upload Video Directly to YouTube?',
      description: `Publish "${targetTitle}" (${targetName}) to ${
        ytChannel ? ytChannel.title : 'your YouTube channel'
      } with visibility "${visibilityLabel}"?`,
      confirmLabel: 'Upload to YouTube',
      variant: 'primary',
      onConfirm: async () => {
        if (localFile) {
          await executeYouTubeUpload(localFile, localFile.name);
        } else if (driveVideo) {
          setIsUploadingYt(true);
          try {
            const { url, blob } = await fetchDriveFileBlobUrl(accessToken, driveVideo.id);
            URL.revokeObjectURL(url);
            await executeYouTubeUpload(blob, driveVideo.name);
          } catch (err) {
            setIsUploadingYt(false);
            if (err instanceof WorkspaceAuthError) {
              onAuthExpired();
              return;
            }
            setError(err instanceof Error ? err.message : 'Could not fetch video from Google Drive.');
          }
        }
      },
    });
  };

  useEffect(() => {
    if (!pendingHandoff) return;
    setTitle(pendingHandoff.title);
    setHook(pendingHandoff.hook);
    setCaption(pendingHandoff.caption);
    setHashtagsText(pendingHandoff.hashtags.join(' '));
    setSelectedPlatforms(['YouTube', 'Facebook', 'Instagram', 'TikTok']);
    if (pendingHandoff.mediaFile) {
      setSelectedDriveFileId(pendingHandoff.mediaFile.id);
    }
    setNotice(
      'Loaded your rendered 9:16 Reel from Reels Studio. Pick your target platforms and schedule across all of them in one click.'
    );
    onConsumeHandoff();
  }, [pendingHandoff, onConsumeHandoff]);

  const mediaFiles = driveFiles.filter(
    (f) => f.mimeType.startsWith('image/') || f.mimeType.startsWith('video/')
  );
  const selectedMedia = mediaFiles.find((f) => f.id === selectedDriveFileId);

  const togglePlatform = (p: SocialPlatform) => {
    setSelectedPlatforms((prev) =>
      prev.includes(p)
        ? prev.length > 1
          ? prev.filter((item) => item !== p)
          : prev
        : [...prev, p]
    );
  };

  const handleGenerateSeo = async () => {
    if (!topic.trim()) {
      setError('Enter a post topic or video idea first so AI can generate the SEO package.');
      return;
    }
    setIsGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const seo = await generateSocialSeo(accessToken, {
        platform: selectedPlatforms.join(', '),
        topic: topic.trim(),
        language,
        mediaName: selectedMedia?.name,
        audience: accountName.trim() || 'Multi-platform followers',
      });
      setTitle(seo.title || '');
      setHook(seo.hook || '');
      setCaption(seo.caption || '');
      setHashtagsText((seo.hashtags || []).join(' '));
      setRecommendedTime(seo.bestTime || null);
      setSeoTips(seo.seoTips || []);
      setNotice(`AI SEO package generated for ${selectedPlatforms.join(', ')}.`);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'SEO generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveCrossPost = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !caption.trim()) {
      setError('Add a title or caption (or generate one with AI SEO) before scheduling.');
      return;
    }

    const hashtags = hashtagsText
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`));

    const baseTime =
      scheduledFor || new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 16);
    const createdAt = new Date().toISOString();

    selectedPlatforms.forEach((plat, index) => {
      const item: SocialAutomationItem = {
        id: `soc_${Date.now()}_${index}_${plat.toLowerCase()}`,
        platform: plat,
        accountName: accountName.trim() || `${plat} Channel / Page`,
        title: title.trim() || topic.trim() || 'Untitled Post',
        hook: hook.trim(),
        caption: caption.trim(),
        hashtags,
        scheduledFor: baseTime,
        status: scheduledFor ? 'Scheduled' : 'Ready',
        mediaFileId: selectedMedia?.id,
        mediaFileName: selectedMedia?.name,
        mediaShareLink: selectedMedia?.webViewLink,
        autoSeoEnabled,
        createdAt,
      };
      onSaveAutomation(item);
    });

    setTopic('');
    setTitle('');
    setHook('');
    setCaption('');
    setHashtagsText('');
    setSeoTips([]);
    setRecommendedTime(null);
    setError(null);
    setNotice(
      `Queued across ${selectedPlatforms.length} ${
        selectedPlatforms.length === 1 ? 'platform' : 'platforms'
      }: ${selectedPlatforms.join(', ')}.`
    );
  };

  const handleCopyPack = (item: SocialAutomationItem) => {
    const fullText = [item.title, item.hook, '', item.caption, '', item.hashtags.join(' ')]
      .filter((line) => line !== undefined)
      .join('\n')
      .trim();

    if (navigator.clipboard) {
      navigator.clipboard.writeText(fullText).then(() => {
        setNotice(`Copied ready-to-publish SEO text for "${item.title}".`);
      });
    }
  };

  const visibleItems =
    filterPlatform === 'All'
      ? automations
      : automations.filter((a) => a.platform === filterPlatform);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Multi-Platform Cross-Post &amp; SEO Studio
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Create once and queue across YouTube Shorts, Facebook Pages, Instagram Reels, TikTok,
            and X simultaneously with Google Drive media attached.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowApiGuide((v) => !v)}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#111827] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <Info className="h-4 w-4 text-sky-400" />
          {showApiGuide ? 'Hide Platform API Guide' : 'How Direct Auto-Post APIs Connect'}
        </button>
      </div>

      {showApiGuide && (
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">
            Official API Requirements for Live Background Auto-Posting (Vercel / Cloud Functions)
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {PLATFORM_API_GUIDE.map((entry) => (
              <div
                key={entry.platform}
                className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3.5"
              >
                <p className="text-xs font-semibold text-sky-400">{entry.platform}</p>
                <p className="mt-1 font-mono-tabular text-[11px] text-slate-200">
                  {entry.apiName}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{entry.note}</p>
                <p className="mt-1.5 font-mono-tabular text-[11px] text-slate-500">
                  Portal: {entry.portal}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Connected YouTube Channel Status */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#111827] px-5 py-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {ytChannel?.thumbnailUrl ? (
            <img
              src={ytChannel.thumbnailUrl}
              alt={ytChannel.title}
              referrerPolicy="no-referrer"
              className="h-11 w-11 shrink-0 rounded-full border border-slate-700 object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-red-500/30 bg-red-500/10 text-red-400">
              <Youtube className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            {ytChannel ? (
              <>
                <p className="truncate text-sm font-semibold text-white">
                  {ytChannel.title}{' '}
                  {ytChannel.customUrl && (
                    <span className="font-normal text-slate-400">({ytChannel.customUrl})</span>
                  )}
                </p>
                <p className="mt-0.5 font-mono-tabular text-xs text-slate-400">
                  {Number(ytChannel.subscriberCount).toLocaleString()} Subscribers ·{' '}
                  {Number(ytChannel.videoCount).toLocaleString()} Videos · Auto-Connected via Gmail
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-slate-200">
                  {ytLoading ? 'Detecting connected YouTube channel...' : 'YouTube Channel Auto-Link'}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  {ytNotice ||
                    'Your Gmail account’s YouTube channel connects automatically once YouTube Data API v3 is enabled on Tahasin Server 2 (gen-lang-client-0898913492).'}
                </p>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={loadYouTubeChannel}
          disabled={ytLoading}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${ytLoading ? 'animate-spin' : ''}`} />
          Refresh Channel
        </button>
      </section>

      {ytUploadResult && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <span>
            YouTube upload complete: <strong className="text-white">{ytUploadResult.title}</strong>
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <a
              href={ytUploadResult.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-sky-300 hover:text-sky-200"
            >
              Watch Video
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={ytUploadResult.studioUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-emerald-300 hover:text-emerald-200"
            >
              YouTube Studio
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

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

      {/* Multi-Platform Composer */}
      <form
        onSubmit={handleSaveCrossPost}
        className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Cross-Post Composer ({selectedPlatforms.length} Selected)
            </h2>
            <p className="text-xs text-slate-400">
              Select all destination channels below to schedule one post or Reel across multiple
              platforms at once.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerateSeo}
            disabled={isGenerating}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-300 transition-colors hover:bg-sky-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isGenerating ? 'Generating SEO...' : 'Generate AI SEO Package'}
          </button>
        </div>

        {/* Multi-Platform Selector */}
        <div>
          <label className="block text-xs font-medium text-slate-300">
            Target Platforms (Cross-Post Simultaneously)
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {PLATFORMS.map((p) => {
              const checked = selectedPlatforms.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => togglePlatform(p)}
                  className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
                    checked
                      ? 'border-sky-500 bg-sky-500/15 text-white'
                      : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="h-3.5 w-3.5 text-sky-400" />
                  ) : (
                    <Square className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  {p}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="soc-page" className="block text-xs font-medium text-slate-300">
              Channel / Page Label
            </label>
            <input
              id="soc-page"
              type="text"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="e.g., Tahasin Tech Official"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="soc-lang" className="block text-xs font-medium text-slate-300">
              SEO Language
            </label>
            <select
              id="soc-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'Bengali' | 'English')}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="Bengali">Bengali</option>
              <option value="English">English</option>
            </select>
          </div>

          <div>
            <label htmlFor="soc-schedule" className="block text-xs font-medium text-slate-300">
              Schedule Date &amp; Time
            </label>
            <input
              id="soc-schedule"
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono-tabular text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="soc-topic" className="block text-xs font-medium text-slate-300">
              Topic or Video Idea (for AI SEO)
            </label>
            <input
              id="soc-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Describe what your post or Reel is about..."
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="soc-media" className="block text-xs font-medium text-slate-300">
              Attach Google Drive Media (Video / Image)
            </label>
            <select
              id="soc-media"
              value={selectedDriveFileId}
              onChange={(e) => setSelectedDriveFileId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="">No media attached</option>
              {mediaFiles.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.appProperties?.tahsinPurpose || f.mimeType.split('/')[0]})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="soc-title" className="block text-xs font-medium text-slate-300">
              SEO Title / Headline
            </label>
            <input
              id="soc-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Optimized headline"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="soc-hook" className="block text-xs font-medium text-slate-300">
              Opening 3-Second Hook
            </label>
            <input
              id="soc-hook"
              type="text"
              value={hook}
              onChange={(e) => setHook(e.target.value)}
              placeholder="Attention-grabbing first line"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="soc-caption" className="block text-xs font-medium text-slate-300">
            Caption / Video Description
          </label>
          <textarea
            id="soc-caption"
            rows={4}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Write or generate full post caption..."
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-end">
          <div className="lg:col-span-7">
            <label htmlFor="soc-tags" className="block text-xs font-medium text-slate-300">
              SEO Hashtags
            </label>
            <input
              id="soc-tags"
              type="text"
              value={hashtagsText}
              onChange={(e) => setHashtagsText(e.target.value)}
              placeholder="#TahasinServer #YouTubeShorts #Reels"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-5 flex flex-wrap items-center justify-end gap-2.5">
            <input
              ref={ytLocalFileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) handleRequestYouTubeUpload(file);
              }}
            />
            <select
              aria-label="YouTube privacy"
              value={ytPrivacy}
              onChange={(e) =>
                setYtPrivacy(e.target.value as 'private' | 'unlisted' | 'public')
              }
              className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="private">YT: Private</option>
              <option value="unlisted">YT: Unlisted</option>
              <option value="public">YT: Public</option>
            </select>
            <button
              type="button"
              onClick={() => handleRequestYouTubeUpload()}
              disabled={isUploadingYt}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/25 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {isUploadingYt ? 'Uploading to YouTube...' : 'Upload to YouTube'}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              <Plus className="h-4 w-4" />
              Queue ({selectedPlatforms.length})
            </button>
          </div>
        </div>

        {(recommendedTime || seoTips.length > 0) && (
          <div className="border-t border-slate-800 pt-4 text-xs text-slate-300 space-y-1.5">
            {recommendedTime && (
              <p>
                <span className="font-semibold text-sky-400">Best Posting Window:</span>{' '}
                {recommendedTime}
              </p>
            )}
            {seoTips.length > 0 && (
              <ul className="list-disc pl-4 space-y-1 text-slate-400">
                {seoTips.map((tip, idx) => (
                  <li key={idx}>{tip}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>

      {/* Queue Filter & List */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
            {(['All', ...PLATFORMS] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setFilterPlatform(p)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  filterPlatform === p
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <span className="font-mono-tabular text-xs text-slate-400">
            {visibleItems.length} {visibleItems.length === 1 ? 'post' : 'posts'} in queue
          </span>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#111827]">
          {visibleItems.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <CalendarClock className="mx-auto h-7 w-7 text-slate-600" />
              <p className="mt-3 text-sm font-medium text-slate-300">No scheduled posts yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Render a video in Reels Studio or draft a post above to queue across multiple
                platforms simultaneously.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {visibleItems.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-400">
                      <span className="font-semibold text-sky-400">{item.platform}</span>{' '}
                      <span aria-hidden="true">·</span> {item.accountName}{' '}
                      <span aria-hidden="true">·</span>{' '}
                      <span className="font-mono-tabular">{item.scheduledFor}</span>
                    </p>
                    <h3 className="mt-1.5 font-display text-base font-semibold text-white">
                      {item.title}
                    </h3>
                    {item.hook && (
                      <p className="mt-1 text-xs font-medium text-slate-300">{item.hook}</p>
                    )}
                    <p className="mt-1.5 line-clamp-2 text-sm text-slate-400">{item.caption}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      {item.mediaFileName && (
                        <span className="inline-flex items-center gap-1 text-slate-300">
                          <Link2 className="h-3.5 w-3.5 text-sky-400" />
                          Drive Media: {item.mediaFileName}
                        </span>
                      )}
                      {item.hashtags.length > 0 && (
                        <span className="truncate">{item.hashtags.join(' ')}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label="Post status"
                      value={item.status}
                      onChange={(e) =>
                        onSaveAutomation({
                          ...item,
                          status: e.target.value as SocialAutomationItem['status'],
                        })
                      }
                      className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="Draft">Draft</option>
                      <option value="Ready">Ready</option>
                      <option value="Scheduled">Scheduled</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => handleCopyPack(item)}
                      title="Copy SEO caption & hashtags"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        requestConfirm({
                          title: 'Delete Scheduled Post?',
                          description: `Remove "${item.title}" from your ${item.platform} queue?`,
                          confirmLabel: 'Delete',
                          variant: 'danger',
                          onConfirm: () => onDeleteAutomation(item.id),
                        })
                      }
                      aria-label="Delete post"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
