import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Folder,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Lock,
  Music,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteDriveFile,
  fetchDriveFileBlobUrl,
  formatBytes,
  isFilePubliclyShared,
  setDrivePublicSharing,
  uploadFileToDrive,
  WorkspaceAuthError,
} from '../services/driveService';
import type {
  ConfirmDialogState,
  ConnectedGoogleAccount,
  DriveFileItem,
  DriveRoutingConfig,
  DriveStorageQuota,
  MediaCategory,
  MediaPurpose,
} from '../types';

interface DriveVaultViewProps {
  activeAccount: ConnectedGoogleAccount;
  accounts: ConnectedGoogleAccount[];
  accountQuotas: Record<string, DriveStorageQuota>;
  driveRouting: DriveRoutingConfig;
  onSaveDriveRouting: (next: DriveRoutingConfig) => Promise<void> | void;
  onSwitchAccount: (email: string) => void;
  onAddAccount: () => void;
  quota: DriveStorageQuota | null;
  files: DriveFileItem[];
  isLoading: boolean;
  error: string | null;
  onRefresh: (
    category?: 'all' | 'image' | 'video' | 'document' | 'audio' | 'folder',
    query?: string
  ) => void;
  onFileAdded: (file: DriveFileItem, targetEmail: string) => void;
  onFileUpdated: (file: DriveFileItem) => void;
  onFileDeleted: (fileId: string) => void;
  onAuthExpired: () => void;
  requestConfirm: (config: Omit<ConfirmDialogState, 'isOpen'>) => void;
}

const PURPOSES: MediaPurpose[] = [
  'Facebook Post',
  'YouTube Video / Thumbnail',
  'Instagram / Reel',
  'TikTok Clip',
  'X Media',
  'Personal Vault',
];

const ROUTING_CATEGORIES: Array<{
  key: 'imageAccount' | 'videoAccount' | 'documentAccount' | 'audioAccount';
  category: MediaCategory;
  label: string;
  folderName: string;
}> = [
  { key: 'imageAccount', category: 'image', label: 'Images Gmail', folderName: 'Images' },
  { key: 'videoAccount', category: 'video', label: 'Videos Gmail', folderName: 'Videos' },
  {
    key: 'documentAccount',
    category: 'document',
    label: 'Documents Gmail',
    folderName: 'Documents',
  },
  { key: 'audioAccount', category: 'audio', label: 'Audio Gmail', folderName: 'Audio' },
];

export function DriveVaultView({
  activeAccount,
  accounts,
  accountQuotas,
  driveRouting,
  onSaveDriveRouting,
  onSwitchAccount,
  onAddAccount,
  quota,
  files,
  isLoading,
  error,
  onRefresh,
  onFileAdded,
  onFileUpdated,
  onFileDeleted,
  onAuthExpired,
  requestConfirm,
}: DriveVaultViewProps) {
  const [filterCategory, setFilterCategory] = useState<
    'all' | 'image' | 'video' | 'document' | 'audio' | 'folder'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadCategory, setUploadCategory] = useState<MediaCategory>('image');
  const [uploadPurpose, setUploadPurpose] = useState<MediaPurpose>('Facebook Post');
  const [uploadPublic, setUploadPublic] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Preview modal state
  const [previewFile, setPreviewFile] = useState<DriveFileItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const usagePercent =
    quota && quota.limitBytes > 0
      ? Math.min(100, (quota.usageBytes / quota.limitBytes) * 100)
      : 0;

  // Combined capacity across all connected Gmail Drives
  const combinedQuota = accounts.reduce(
    (acc, account) => {
      const q = accountQuotas[account.email];
      if (q) {
        acc.usageBytes += q.usageBytes;
        acc.limitBytes += q.limitBytes;
        acc.loadedCount += 1;
      }
      return acc;
    },
    { usageBytes: 0, limitBytes: 0, loadedCount: 0 }
  );

  // Determine which Gmail account receives uploads for the selected uploadCategory
  const assignedEmailForUpload =
    uploadCategory === 'image'
      ? driveRouting.imageAccount
      : uploadCategory === 'video'
        ? driveRouting.videoAccount
        : uploadCategory === 'audio'
          ? driveRouting.audioAccount
          : driveRouting.documentAccount;

  const routedAccount =
    (assignedEmailForUpload &&
      accounts.find((a) => a.email.toLowerCase() === assignedEmailForUpload.toLowerCase())) ||
    activeAccount;

  const isAssignedMissingInSession = Boolean(
    assignedEmailForUpload &&
      !accounts.some((a) => a.email.toLowerCase() === assignedEmailForUpload.toLowerCase())
  );

  const handleRoutingChange = async (
    key: 'imageAccount' | 'videoAccount' | 'documentAccount' | 'audioAccount',
    value: string
  ) => {
    const next: DriveRoutingConfig = {
      ...driveRouting,
      [key]: value || null,
      updatedAt: new Date().toISOString(),
    };
    await onSaveDriveRouting(next);
    setActionNotice(
      value
        ? `Dedicated Drive storage updated: ${key.replace('Account', '')} files will upload to ${value}.`
        : `Reset ${key.replace('Account', '')} routing to follow the active Gmail account.`
    );
  };

  const handleFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    if (file.type.startsWith('image/')) {
      setUploadCategory('image');
    } else if (file.type.startsWith('video/')) {
      setUploadCategory('video');
    } else if (file.type.startsWith('audio/')) {
      setUploadCategory('audio');
    } else {
      setUploadCategory('document');
    }
    setActionError(null);
    setActionNotice(null);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setIsUploading(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const uploaded = await uploadFileToDrive(
        routedAccount.accessToken,
        selectedFile,
        uploadCategory,
        uploadPurpose,
        uploadPublic
      );
      onFileAdded(uploaded, routedAccount.email);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setActionNotice(
        `Uploaded "${uploaded.name}" to ${routedAccount.email} (${uploadCategory} · ${uploadPurpose}, ${
          uploadPublic ? 'Public Link Enabled' : 'Private'
        }).`
      );
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setActionError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleOpenPreview = async (file: DriveFileItem) => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setPreviewFile(file);
    if (file.mimeType.startsWith('application/vnd.google-apps.')) {
      return;
    }
    setIsLoadingPreview(true);
    setActionError(null);
    try {
      const { url } = await fetchDriveFileBlobUrl(activeAccount.accessToken, file.id);
      setPreviewUrl(url);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setActionError(err instanceof Error ? err.message : 'Could not load preview.');
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewFile(null);
  };

  const handleDownload = async (file: DriveFileItem) => {
    setDownloadingId(file.id);
    setActionError(null);
    try {
      const { url } = await fetchDriveFileBlobUrl(activeAccount.accessToken, file.id);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setActionError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleToggleShare = (file: DriveFileItem) => {
    const currentlyPublic = isFilePubliclyShared(file);
    requestConfirm({
      title: currentlyPublic ? 'Make File Private?' : 'Enable Public Share Link?',
      description: currentlyPublic
        ? `Restrict "${file.name}" in Google Drive so nobody else can view it with the public link.`
        : `Allow anyone with the Google Drive link to view "${file.name}". You can disable sharing anytime.`,
      confirmLabel: currentlyPublic ? 'Make Private' : 'Enable Public Link',
      variant: 'primary',
      onConfirm: async () => {
        try {
          const result = await setDrivePublicSharing(
            activeAccount.accessToken,
            file.id,
            !currentlyPublic,
            file.permissions || []
          );
          const updated: DriveFileItem = {
            ...file,
            shared: result.isPublic,
            permissions: result.permissions,
          };
          onFileUpdated(updated);
          if (result.isPublic && updated.webViewLink && navigator.clipboard) {
            navigator.clipboard.writeText(updated.webViewLink).catch(() => {});
            setActionNotice(`Public sharing enabled for "${file.name}" and link copied.`);
          } else {
            setActionNotice(`"${file.name}" is now private.`);
          }
        } catch (err) {
          if (err instanceof WorkspaceAuthError) {
            onAuthExpired();
            return;
          }
          setActionError(err instanceof Error ? err.message : 'Could not update sharing.');
        }
      },
    });
  };

  const handleDelete = (file: DriveFileItem) => {
    requestConfirm({
      title: 'Delete File from Google Drive?',
      description: `Permanently delete "${file.name}" from ${activeAccount.email}'s Google Drive. This cannot be undone.`,
      confirmLabel: 'Delete File',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteDriveFile(activeAccount.accessToken, file.id);
          onFileDeleted(file.id);
          setActionNotice(`Deleted "${file.name}" from Google Drive.`);
        } catch (err) {
          if (err instanceof WorkspaceAuthError) {
            onAuthExpired();
            return;
          }
          setActionError(err instanceof Error ? err.message : 'Delete failed.');
        }
      },
    });
  };

  const copyShareLink = (file: DriveFileItem) => {
    const link = file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(link).then(() => {
        setActionNotice(`Copied Drive link for "${file.name}".`);
      });
    }
  };

  const applyCategory = (cat: 'all' | 'image' | 'video' | 'document' | 'audio' | 'folder') => {
    setFilterCategory(cat);
    onRefresh(cat, searchQuery);
  };

  const renderFileIcon = (mimeType: string) => {
    if (mimeType.startsWith('image/')) return <ImageIcon className="h-4 w-4 text-sky-400" />;
    if (mimeType.startsWith('video/')) return <Film className="h-4 w-4 text-sky-400" />;
    if (mimeType.startsWith('audio/')) return <Music className="h-4 w-4 text-emerald-400" />;
    if (mimeType === 'application/vnd.google-apps.folder') {
      return <Folder className="h-4 w-4 text-amber-400" />;
    }
    return <FileText className="h-4 w-4 text-slate-400" />;
  };

  return (
    <div className="space-y-6">
      {/* Header & Account Switcher */}
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Google Drive Cloud Vault</h1>
          <p className="mt-1 text-sm text-slate-400">
            Connect multiple Gmail Drives, assign dedicated accounts for Images, Videos, Documents,
            and Audio, and manage public or private links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select connected Google Drive account"
            value={activeAccount.email}
            onChange={(e) => onSwitchAccount(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            {accounts.map((acc) => (
              <option key={acc.email} value={acc.email}>
                {acc.email}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onAddAccount}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#111827] px-3.5 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800"
          >
            <Plus className="h-4 w-4 text-sky-400" />
            Add Gmail Account
          </button>
        </div>
      </div>

      {/* Live Storage Quota + Upload Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Quota Box */}
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">Active Drive Capacity</span>
              <HardDrive className="h-4 w-4 text-sky-400" />
            </div>
            <p className="mt-3 font-mono-tabular text-3xl font-bold text-white">
              {quota ? formatBytes(quota.usageBytes) : '—'}
            </p>
            <p className="mt-1 font-mono-tabular text-xs text-slate-400">
              {quota && quota.limitBytes > 0
                ? `Used of ${formatBytes(quota.limitBytes)} total (${usagePercent.toFixed(1)}%)`
                : 'Loading live storage quota'}
            </p>
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-400 transition-all"
                style={{ width: `${usagePercent}%` }}
              />
            </div>
          </div>

          <div className="mt-6 space-y-2 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
            <div className="flex justify-between">
              <span>Drive Files</span>
              <span className="font-mono-tabular text-slate-200">
                {quota ? formatBytes(quota.usageInDriveBytes) : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Trash</span>
              <span className="font-mono-tabular text-slate-200">
                {quota ? formatBytes(quota.usageInTrashBytes) : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Combined Pool ({accounts.length} Gmail)</span>
              <span className="font-mono-tabular text-sky-300">
                {combinedQuota.limitBytes > 0
                  ? `${formatBytes(combinedQuota.usageBytes)} / ${formatBytes(combinedQuota.limitBytes)}`
                  : `${accounts.length} connected`}
              </span>
            </div>
          </div>
        </div>

        {/* Direct Categorized Upload Box */}
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Upload Media to Google Drive
              </h2>
              <p className="text-xs text-slate-400">
                Auto-routed to your assigned Gmail Drive &amp; organized in Tahasin Server folders.
              </p>
            </div>
            <p className="text-xs text-slate-400">
              Target Drive:{' '}
              <span className="font-mono-tabular font-medium text-sky-300">
                {routedAccount.email}
              </span>
            </p>
          </div>

          {isAssignedMissingInSession && (
            <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              Your assigned {uploadCategory} Gmail ({assignedEmailForUpload}) is not connected in
              this browser session yet. Click &quot;Add Gmail Account&quot; to connect it, or upload
              will go to {activeAccount.email}.
            </p>
          )}

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-300">Media Type</label>
              <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-[#0B0F17] p-1 border border-slate-800">
                {(['image', 'video', 'document', 'audio'] as MediaCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setUploadCategory(cat)}
                    className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium capitalize transition-colors ${
                      uploadCategory === cat
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="upload-purpose"
                className="block text-xs font-medium text-slate-300"
              >
                Usage Purpose
              </label>
              <select
                id="upload-purpose"
                value={uploadPurpose}
                onChange={(e) => setUploadPurpose(e.target.value as MediaPurpose)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {PURPOSES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">Initial Visibility</label>
              <div className="mt-1.5 flex rounded-lg bg-[#0B0F17] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setUploadPublic(false)}
                  className={`flex-1 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                    !uploadPublic ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Private
                </button>
                <button
                  type="button"
                  onClick={() => setUploadPublic(true)}
                  className={`flex-1 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                    uploadPublic ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Public Link
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.zip"
              onChange={handleFilePicked}
              className="block w-full text-sm text-slate-300 file:mr-4 file:rounded-lg file:border-0 file:bg-slate-800 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-slate-100 hover:file:bg-slate-700"
            />
            <button
              type="button"
              onClick={handleUpload}
              disabled={!selectedFile || isUploading}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {isUploading ? 'Uploading...' : 'Upload to Drive'}
            </button>
          </div>

          {selectedFile && (
            <p className="mt-2.5 text-xs text-slate-400">
              Ready: <span className="text-slate-200">{selectedFile.name}</span>{' '}
              <span aria-hidden="true">·</span>{' '}
              <span className="font-mono-tabular">{formatBytes(selectedFile.size)}</span>
            </p>
          )}
        </div>
      </div>

      {/* Dedicated Per-Category Gmail Storage Routing */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">
              Dedicated Gmail Storage Routing
            </h2>
            <p className="text-xs text-slate-400">
              Assign separate Gmail Drives for Images, Videos, Documents, and Audio — saved in your
              unified cloud database.
            </p>
          </div>
          <span className="text-xs text-slate-500">
            15 GB free storage per connected Gmail account
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ROUTING_CATEGORIES.map((item) => {
            const currentVal = driveRouting[item.key] || '';
            const hasSavedNotConnected =
              Boolean(currentVal) &&
              !accounts.some((acc) => acc.email.toLowerCase() === currentVal.toLowerCase());
            return (
              <div
                key={item.key}
                className="rounded-lg border border-slate-800/90 bg-[#0B0F17] p-3"
              >
                <label
                  htmlFor={`route-${item.key}`}
                  className="block text-xs font-medium text-slate-300"
                >
                  {item.label}
                </label>
                <select
                  id={`route-${item.key}`}
                  value={currentVal}
                  onChange={(e) => handleRoutingChange(item.key, e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="">Follow Active Account</option>
                  {hasSavedNotConnected && (
                    <option value={currentVal}>{currentVal} (Reconnect needed)</option>
                  )}
                  {accounts.map((acc) => (
                    <option key={acc.email} value={acc.email}>
                      {acc.email}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </section>

      {actionNotice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {actionNotice}
        </div>
      )}
      {(actionError || error) && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {actionError || error}
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
          {(
            [
              { id: 'all', label: 'All Files' },
              { id: 'image', label: 'Images' },
              { id: 'video', label: 'Videos' },
              { id: 'audio', label: 'Audio' },
              { id: 'document', label: 'Documents' },
              { id: 'folder', label: 'Folders' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => applyCategory(tab.id)}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filterCategory === tab.id
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRefresh(filterCategory, searchQuery);
            }}
            className="relative flex-1 sm:w-64"
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Drive files..."
              className="w-full rounded-lg border border-slate-800 bg-[#111827] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </form>
          <button
            type="button"
            onClick={() => onRefresh(filterCategory, searchQuery)}
            disabled={isLoading}
            aria-label="Refresh Drive files"
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-800 bg-[#111827] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* High-density Drive File Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#111827]">
        {isLoading && files.length === 0 ? (
          <div className="space-y-2 p-6">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-11 animate-pulse rounded-lg bg-slate-800/70" />
            ))}
          </div>
        ) : files.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-200">No files match this filter</p>
            <p className="mt-1 text-xs text-slate-400">
              Upload an image, video, audio, or document above to store it in {activeAccount.email}
              &apos;s Google Drive.
            </p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                <th className="px-5 py-3">File Name &amp; Purpose</th>
                <th className="px-4 py-3">Access</th>
                <th className="px-4 py-3 text-right">Size</th>
                <th className="px-4 py-3 text-right">Modified</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {files.map((file) => {
                const isPublic = isFilePubliclyShared(file);
                const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                return (
                  <tr
                    key={file.id}
                    className="transition-colors hover:bg-slate-800/35"
                  >
                    <td className="px-5 py-3.5 max-w-xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="shrink-0">{renderFileIcon(file.mimeType)}</span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-100">{file.name}</p>
                          <p className="truncate text-xs text-slate-400">
                            {file.appProperties?.tahsinPurpose ||
                              file.mimeType.replace('application/vnd.google-apps.', 'Google ')}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-xs">
                      {isPublic ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-400">
                          <Globe className="h-3.5 w-3.5" />
                          Public Link
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-400">
                          <Lock className="h-3.5 w-3.5" />
                          Private
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular text-xs text-slate-300 whitespace-nowrap">
                      {file.sizeBytes > 0 ? formatBytes(file.sizeBytes) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular text-xs text-slate-400 whitespace-nowrap">
                      {new Date(file.modifiedTime).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!isFolder && (
                          <button
                            type="button"
                            onClick={() => handleOpenPreview(file)}
                            title="Preview file"
                            className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        )}
                        {!isFolder && !file.mimeType.startsWith('application/vnd.google-apps.') && (
                          <button
                            type="button"
                            onClick={() => handleDownload(file)}
                            disabled={downloadingId === file.id}
                            title="Download to device"
                            className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-40"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleShare(file)}
                          title={isPublic ? 'Make Private' : 'Enable Public Share Link'}
                          className="rounded-md px-2 py-1 text-xs font-medium text-sky-400 transition-colors hover:bg-slate-800 hover:text-sky-300"
                        >
                          {isPublic ? 'Lock' : 'Share'}
                        </button>
                        {isPublic && (
                          <button
                            type="button"
                            onClick={() => copyShareLink(file)}
                            title="Copy public link"
                            className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(file)}
                          title="Delete file"
                          className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Inline Media Preview Modal */}
      {previewFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#111827]">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate font-display text-base font-semibold text-white">
                  {previewFile.name}
                </h3>
                <p className="text-xs text-slate-400">
                  {previewFile.appProperties?.tahsinPurpose || previewFile.mimeType}{' '}
                  <span aria-hidden="true">·</span>{' '}
                  <span className="font-mono-tabular">
                    {previewFile.sizeBytes > 0 ? formatBytes(previewFile.sizeBytes) : 'Google Doc'}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!previewFile.mimeType.startsWith('application/vnd.google-apps.') && (
                  <button
                    type="button"
                    onClick={() => handleDownload(previewFile)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </button>
                )}
                {previewFile.webViewLink && (
                  <a
                    href={previewFile.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in Drive
                  </a>
                )}
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-[#0B0F17] p-6 min-h-[300px]">
              {isLoadingPreview ? (
                <p className="text-sm text-slate-400">Loading preview from Google Drive...</p>
              ) : previewUrl && previewFile.mimeType.startsWith('image/') ? (
                <img
                  src={previewUrl}
                  alt={previewFile.name}
                  referrerPolicy="no-referrer"
                  className="max-h-[65vh] max-w-full rounded-lg object-contain"
                />
              ) : previewUrl && previewFile.mimeType.startsWith('video/') ? (
                <video
                  src={previewUrl}
                  controls
                  className="max-h-[65vh] max-w-full rounded-lg"
                />
              ) : previewUrl && previewFile.mimeType.startsWith('audio/') ? (
                <div className="w-full max-w-md space-y-3 text-center">
                  <Music className="mx-auto h-10 w-10 text-emerald-400" />
                  <p className="text-sm font-medium text-slate-200">{previewFile.name}</p>
                  <audio src={previewUrl} controls className="w-full" />
                </div>
              ) : previewUrl && previewFile.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewUrl}
                  title={previewFile.name}
                  className="h-[65vh] w-full rounded-lg border border-slate-800"
                />
              ) : (
                <div className="text-center">
                  <p className="text-sm text-slate-300">
                    Direct inline preview is available for images, videos, audio, and PDFs.
                  </p>
                  {previewFile.webViewLink && (
                    <a
                      href={previewFile.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-sky-400 hover:text-sky-300"
                    >
                      View in Google Drive
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
