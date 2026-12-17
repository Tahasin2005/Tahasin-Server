import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  ChevronRight,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Folder,
  FolderInput,
  FolderPlus,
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
  createDriveFolder,
  deleteDriveFile,
  fetchDriveFileBlobUrl,
  formatBytes,
  isFilePubliclyShared,
  listDriveFiles,
  moveDriveFileToFolder,
  setDrivePublicSharing,
  uploadFileIntoDriveFolder,
  uploadTextFileToDrive,
  WorkspaceAuthError,
} from '../services/driveService';
import type {
  ConfirmDialogState,
  ConnectedGoogleAccount,
  DriveFileItem,
  DriveStorageQuota,
  MediaCategory,
  MediaPurpose,
  StorageSection,
  WorkspaceFile,
} from '../types';

interface DriveVaultViewProps {
  activeAccount: ConnectedGoogleAccount;
  accounts: ConnectedGoogleAccount[];
  accountQuotas: Record<string, DriveStorageQuota>;
  storageSections: StorageSection[];
  workspaceFiles: WorkspaceFile[];
  onSaveSection: (section: StorageSection) => Promise<void> | void;
  onDeleteSection: (sectionId: string) => Promise<void> | void;
  onSaveWorkspaceFile: (file: WorkspaceFile) => Promise<void> | void;
  onDeleteWorkspaceFile: (fileId: string) => Promise<void> | void;
  onSwitchAccount: (email: string) => void;
  onAddAccount: () => void;
  quota: DriveStorageQuota | null;
  onRefreshQuota: (account: ConnectedGoogleAccount) => void;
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

const DEFAULT_SECTION_IDS = new Set(['sec_images', 'sec_videos', 'sec_documents', 'sec_audio']);

export function DriveVaultView({
  activeAccount,
  accounts,
  accountQuotas,
  storageSections,
  workspaceFiles,
  onSaveSection,
  onDeleteSection,
  onSaveWorkspaceFile,
  onDeleteWorkspaceFile,
  onSwitchAccount,
  onAddAccount,
  onRefreshQuota,
  onAuthExpired,
  requestConfirm,
}: DriveVaultViewProps) {
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    storageSections[0]?.id || 'sec_images'
  );
  const [isStagingView, setIsStagingView] = useState(false);

  // Create custom section modal/inline
  const [showNewSection, setShowNewSection] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [newSectionKind, setNewSectionKind] = useState<StorageSection['mediaKind']>('custom');

  // Folder & file browsing state inside selected section
  const [sectionFolders, setSectionFolders] = useState<DriveFileItem[]>([]);
  const [sectionFiles, setSectionFiles] = useState<DriveFileItem[]>([]);
  const [activeFolder, setActiveFolder] = useState<{
    id: string;
    name: string;
    accountEmail: string;
  } | null>(null);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Create Google Drive folder
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);

  // Upload & drag-and-drop state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadPurpose, setUploadPurpose] = useState<MediaPurpose>('Personal Vault');
  const [uploadPublic, setUploadPublic] = useState(false);
  const [uploadTargetEmail, setUploadTargetEmail] = useState<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOverUpload, setIsDragOverUpload] = useState(false);
  const [draggingFile, setDraggingFile] = useState<DriveFileItem | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  // Mobile/Desktop Move modal
  const [moveModalFile, setMoveModalFile] = useState<DriveFileItem | null>(null);
  const [moveTargetFolderId, setMoveTargetFolderId] = useState<string>('');
  const [isMovingFile, setIsMovingFile] = useState(false);

  // Staging -> Drive move
  const [movingStagingId, setMovingStagingId] = useState<string | null>(null);

  // Preview & download
  const [previewFile, setPreviewFile] = useState<DriveFileItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeSection = useMemo(
    () => storageSections.find((s) => s.id === selectedSectionId) || storageSections[0],
    [storageSections, selectedSectionId]
  );

  // Which connected Gmail accounts belong to the currently selected section
  const sectionAccounts = useMemo(() => {
    if (!activeSection) return [activeAccount];
    if (activeSection.assignedEmails.length === 0) return [activeAccount];
    const matched = accounts.filter((acc) =>
      activeSection.assignedEmails.some((e) => e.toLowerCase() === acc.email.toLowerCase())
    );
    return matched.length > 0 ? matched : [activeAccount];
  }, [activeSection, accounts, activeAccount]);

  const effectiveUploadAccount = useMemo(() => {
    if (uploadTargetEmail) {
      const found = sectionAccounts.find(
        (a) => a.email.toLowerCase() === uploadTargetEmail.toLowerCase()
      );
      if (found) return found;
    }
    return sectionAccounts[0] || activeAccount;
  }, [uploadTargetEmail, sectionAccounts, activeAccount]);

  const combinedQuota = useMemo(() => {
    return accounts.reduce(
      (acc, account) => {
        const q = accountQuotas[account.email];
        if (q) {
          acc.usageBytes += q.usageBytes;
          acc.limitBytes += q.limitBytes;
        }
        return acc;
      },
      { usageBytes: 0, limitBytes: 0 }
    );
  }, [accounts, accountQuotas]);

  const loadSectionData = async () => {
    if (isStagingView || !activeSection) return;
    setIsLoadingItems(true);
    setError(null);
    try {
      const categoryFilter: 'all' | 'image' | 'video' | 'document' | 'audio' =
        activeSection.mediaKind === 'custom' ? 'all' : activeSection.mediaKind;

      if (activeFolder) {
        const folderAcc =
          accounts.find(
            (a) => a.email.toLowerCase() === activeFolder.accountEmail.toLowerCase()
          ) || activeAccount;
        const [subFolders, insideFiles] = await Promise.all([
          listDriveFiles(folderAcc.accessToken, {
            category: 'folder',
            parentId: activeFolder.id,
            accountEmail: folderAcc.email,
          }),
          listDriveFiles(folderAcc.accessToken, {
            category: 'all',
            parentId: activeFolder.id,
            query: searchQuery,
            accountEmail: folderAcc.email,
          }),
        ]);
        setSectionFolders(subFolders);
        setSectionFiles(
          insideFiles.filter((f) => f.mimeType !== 'application/vnd.google-apps.folder')
        );
      } else {
        // Load folders AND matching files across ALL Gmail Drives assigned to this section
        const results = await Promise.all(
          sectionAccounts.map(async (acc) => {
            const [flds, fls] = await Promise.all([
              listDriveFiles(acc.accessToken, {
                category: 'folder',
                accountEmail: acc.email,
              }),
              listDriveFiles(acc.accessToken, {
                category: categoryFilter,
                query: searchQuery,
                accountEmail: acc.email,
              }),
            ]);
            return { flds, fls };
          })
        );
        const mergedFolders = results
          .flatMap((r) => r.flds)
          .sort((a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime());
        const mergedFiles = results
          .flatMap((r) => r.fls)
          .filter((f) => f.mimeType !== 'application/vnd.google-apps.folder')
          .sort((a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime());

        setSectionFolders(mergedFolders);
        setSectionFiles(mergedFiles);
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load Drive folders and files.');
    } finally {
      setIsLoadingItems(false);
    }
  };

  useEffect(() => {
    void loadSectionData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSectionId, isStagingView, activeFolder?.id, sectionAccounts.map((a) => a.email).join(',')]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const getTokenForFile = (file: DriveFileItem): string => {
    if (file.accountEmail) {
      const acc = accounts.find(
        (a) => a.email.toLowerCase() === file.accountEmail?.toLowerCase()
      );
      if (acc) return acc.accessToken;
    }
    return activeAccount.accessToken;
  };

  const handleToggleAccountForSection = async (email: string) => {
    if (!activeSection) return;
    const exists = activeSection.assignedEmails.some(
      (e) => e.toLowerCase() === email.toLowerCase()
    );
    const nextEmails = exists
      ? activeSection.assignedEmails.filter((e) => e.toLowerCase() !== email.toLowerCase())
      : [...activeSection.assignedEmails, email];

    await onSaveSection({
      ...activeSection,
      assignedEmails: nextEmails,
      updatedAt: new Date().toISOString(),
    });
    setNotice(
      exists
        ? `Removed ${email} from "${activeSection.name}".`
        : `Assigned ${email} Drive to "${activeSection.name}" section.`
    );
  };

  const handleCreateSection = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSectionName.trim()) return;
    const now = new Date().toISOString();
    const created: StorageSection = {
      id: `sec_${Date.now()}`,
      name: newSectionName.trim(),
      mediaKind: newSectionKind,
      assignedEmails: [activeAccount.email],
      createdAt: now,
      updatedAt: now,
    };
    await onSaveSection(created);
    setSelectedSectionId(created.id);
    setIsStagingView(false);
    setActiveFolder(null);
    setNewSectionName('');
    setShowNewSection(false);
    setNotice(`Created storage section "${created.name}".`);
  };

  const handleCreateDriveFolder = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setIsCreatingFolder(true);
    setError(null);
    try {
      const targetAcc = activeFolder
        ? accounts.find(
            (a) => a.email.toLowerCase() === activeFolder.accountEmail.toLowerCase()
          ) || effectiveUploadAccount
        : effectiveUploadAccount;
      const created = await createDriveFolder(
        targetAcc.accessToken,
        newFolderName.trim(),
        activeFolder?.id || null,
        targetAcc.email
      );
      setSectionFolders((prev) => [created, ...prev]);
      setNewFolderName('');
      setShowNewFolder(false);
      setNotice(`Created Drive folder "${created.name}" in ${targetAcc.email}.`);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not create Drive folder.');
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const uploadSingleFile = async (file: File) => {
    setIsUploading(true);
    setError(null);
    setNotice(null);
    try {
      const targetAcc = activeFolder
        ? accounts.find(
            (a) => a.email.toLowerCase() === activeFolder.accountEmail.toLowerCase()
          ) || effectiveUploadAccount
        : effectiveUploadAccount;

      const mediaCat: MediaCategory = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : activeSection?.mediaKind && activeSection.mediaKind !== 'custom'
              ? activeSection.mediaKind
              : 'document';

      const uploaded = await uploadFileIntoDriveFolder(
        targetAcc.accessToken,
        file,
        activeFolder?.id || null,
        mediaCat,
        uploadPurpose,
        uploadPublic,
        activeSection?.name
      );
      const tagged: DriveFileItem = { ...uploaded, accountEmail: targetAcc.email };
      setSectionFiles((prev) => [tagged, ...prev]);
      onRefreshQuota(targetAcc);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice(
        `Uploaded "${uploaded.name}" to ${targetAcc.email}${
          activeFolder ? ` / ${activeFolder.name}` : ` / ${activeSection?.name || 'Vault'}`
        }.`
      );
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
  };

  const handleDropUpload = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOverUpload(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void uploadSingleFile(file);
    }
  };

  const executeMoveFile = async (file: DriveFileItem, targetFolder: DriveFileItem) => {
    if (
      file.accountEmail &&
      targetFolder.accountEmail &&
      file.accountEmail.toLowerCase() !== targetFolder.accountEmail.toLowerCase()
    ) {
      setError(
        `Direct folder move works within the same Gmail Drive (${file.accountEmail}). Select a folder belonging to ${file.accountEmail}.`
      );
      return;
    }

    setIsMovingFile(true);
    setError(null);
    try {
      const token = getTokenForFile(file);
      const result = await moveDriveFileToFolder(
        token,
        file.id,
        targetFolder.id,
        file.parents || []
      );
      setSectionFiles((prev) =>
        activeFolder && activeFolder.id !== targetFolder.id
          ? prev.filter((f) => f.id !== file.id)
          : prev.map((f) => (f.id === file.id ? { ...f, parents: result.parents } : f))
      );
      setMoveModalFile(null);
      setNotice(`Moved "${file.name}" into folder "${targetFolder.name}".`);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not move file.');
    } finally {
      setIsMovingFile(false);
      setDraggingFile(null);
      setDragOverFolderId(null);
    }
  };

  const handleMoveStagingFileToDrive = async (wsFile: WorkspaceFile) => {
    setMovingStagingId(wsFile.id);
    setError(null);
    try {
      const uploaded = await uploadTextFileToDrive(
        activeAccount.accessToken,
        wsFile.fileName,
        wsFile.content,
        wsFile.mimeType,
        wsFile.folderName
      );
      await onSaveWorkspaceFile({
        ...wsFile,
        movedToDrive: true,
        driveFileId: uploaded.id,
        updatedAt: new Date().toISOString(),
      });
      onRefreshQuota(activeAccount);
      setNotice(
        `Moved "${wsFile.fileName}" to Google Drive (${activeAccount.email} → Tahasin Server / AI Projects / ${wsFile.folderName}).`
      );
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not move file to Google Drive.');
    } finally {
      setMovingStagingId(null);
    }
  };

  const handleOpenPreview = async (file: DriveFileItem) => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setPreviewFile(file);
    if (file.mimeType.startsWith('application/vnd.google-apps.')) return;
    setIsLoadingPreview(true);
    setError(null);
    try {
      const { url } = await fetchDriveFileBlobUrl(getTokenForFile(file), file.id);
      setPreviewUrl(url);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not load preview.');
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
    try {
      const { url } = await fetchDriveFileBlobUrl(getTokenForFile(file), file.id);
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
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleToggleShare = (file: DriveFileItem) => {
    const currentlyPublic = isFilePubliclyShared(file);
    requestConfirm({
      title: currentlyPublic ? 'Make File Private?' : 'Enable Public Share Link?',
      description: currentlyPublic
        ? `Restrict "${file.name}" so nobody else can view it with the public link.`
        : `Allow anyone with the Google Drive link to view "${file.name}".`,
      confirmLabel: currentlyPublic ? 'Make Private' : 'Enable Public Link',
      variant: 'primary',
      onConfirm: async () => {
        try {
          const result = await setDrivePublicSharing(
            getTokenForFile(file),
            file.id,
            !currentlyPublic,
            file.permissions || []
          );
          const updated: DriveFileItem = {
            ...file,
            shared: result.isPublic,
            permissions: result.permissions,
          };
          setSectionFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
          if (result.isPublic && updated.webViewLink && navigator.clipboard) {
            navigator.clipboard.writeText(updated.webViewLink).catch(() => {});
            setNotice(`Public link enabled & copied for "${file.name}".`);
          } else {
            setNotice(`"${file.name}" is now private.`);
          }
        } catch (err) {
          if (err instanceof WorkspaceAuthError) {
            onAuthExpired();
            return;
          }
          setError(err instanceof Error ? err.message : 'Could not update sharing.');
        }
      },
    });
  };

  const handleDelete = (file: DriveFileItem, isFolderItem = false) => {
    requestConfirm({
      title: isFolderItem ? 'Delete Google Drive Folder?' : 'Delete File from Google Drive?',
      description: `Permanently delete "${file.name}" from ${file.accountEmail || activeAccount.email}. This cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteDriveFile(getTokenForFile(file), file.id);
          if (isFolderItem) {
            setSectionFolders((prev) => prev.filter((f) => f.id !== file.id));
          } else {
            setSectionFiles((prev) => prev.filter((f) => f.id !== file.id));
          }
          setNotice(`Removed "${file.name}".`);
        } catch (err) {
          if (err instanceof WorkspaceAuthError) {
            onAuthExpired();
            return;
          }
          setError(err instanceof Error ? err.message : 'Delete failed.');
        }
      },
    });
  };

  const renderSectionIcon = (kind: StorageSection['mediaKind']) => {
    if (kind === 'image') return <ImageIcon className="h-4 w-4 text-sky-400" />;
    if (kind === 'video') return <Film className="h-4 w-4 text-sky-400" />;
    if (kind === 'audio') return <Music className="h-4 w-4 text-emerald-400" />;
    if (kind === 'document') return <FileText className="h-4 w-4 text-amber-400" />;
    return <Folder className="h-4 w-4 text-sky-300" />;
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
      {/* Header & Connected Gmail Pool */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Storage Vault</h1>
          <p className="mt-1 text-sm text-slate-400">
            Organize multiple Gmail Drives into custom sections, browse folders, drag-and-drop
            files, or move Firebase staged files straight into Drive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-slate-400">
            Combined Pool:{' '}
            <span className="font-mono-tabular font-semibold text-sky-300">
              {combinedQuota.limitBytes > 0
                ? `${formatBytes(combinedQuota.usageBytes)} / ${formatBytes(combinedQuota.limitBytes)}`
                : `${accounts.length} Gmail connected`}
            </span>
          </div>
          <button
            type="button"
            onClick={onAddAccount}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400"
          >
            <Plus className="h-4 w-4" />
            Connect Gmail Drive
          </button>
        </div>
      </div>

      {/* Connected Gmail Drives Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {accounts.map((acc) => {
          const q = accountQuotas[acc.email];
          const pct = q && q.limitBytes > 0 ? Math.min(100, (q.usageBytes / q.limitBytes) * 100) : 0;
          const isCurrent = acc.email === activeAccount.email;
          return (
            <button
              key={acc.email}
              type="button"
              onClick={() => onSwitchAccount(acc.email)}
              className={`glass-panel rounded-xl p-3.5 text-left transition-colors ${
                isCurrent ? 'border-sky-400/50' : 'hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-white">{acc.email}</span>
                <HardDrive className={`h-3.5 w-3.5 shrink-0 ${isCurrent ? 'text-sky-400' : 'text-slate-500'}`} />
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                <div className="h-full rounded-full bg-sky-400" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1.5 font-mono-tabular text-[11px] text-slate-400">
                {q && q.limitBytes > 0
                  ? `${formatBytes(q.usageBytes)} / ${formatBytes(q.limitBytes)}`
                  : 'Connected Drive'}
              </p>
            </button>
          );
        })}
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

      {/* Main Split: Sections Sidebar + Active Section Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Custom Storage Sections */}
        <aside className="glass-panel rounded-xl p-4 lg:col-span-3 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">Storage Sections</h2>
            <button
              type="button"
              onClick={() => setShowNewSection((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-sky-400 hover:bg-white/[0.06]"
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
          </div>

          {showNewSection && (
            <form
              onSubmit={handleCreateSection}
              className="space-y-2 border-y border-white/[0.08] py-3"
            >
              <input
                type="text"
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                placeholder="Section name (e.g., Reels Footage)"
                required
                className="w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <select
                value={newSectionKind}
                onChange={(e) =>
                  setNewSectionKind(e.target.value as StorageSection['mediaKind'])
                }
                className="w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="custom">All File Types (Custom)</option>
                <option value="image">Images Only</option>
                <option value="video">Videos Only</option>
                <option value="audio">Audio Only</option>
                <option value="document">Documents Only</option>
              </select>
              <button
                type="submit"
                className="w-full rounded-lg bg-sky-500 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Create Section
              </button>
            </form>
          )}

          <div className="space-y-1">
            {storageSections.map((sec) => {
              const isSelected = !isStagingView && activeSection?.id === sec.id;
              const isCustom = !DEFAULT_SECTION_IDS.has(sec.id);
              return (
                <div
                  key={sec.id}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'bg-sky-500/15 text-white'
                      : 'text-slate-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setIsStagingView(false);
                      setSelectedSectionId(sec.id);
                      setActiveFolder(null);
                    }}
                    className="flex flex-1 items-center gap-2.5 text-left min-w-0"
                  >
                    {renderSectionIcon(sec.mediaKind)}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{sec.name}</p>
                      <p className="truncate text-[11px] text-slate-400">
                        {sec.assignedEmails.length > 0
                          ? `${sec.assignedEmails.length} Drive assigned`
                          : 'Active Drive'}
                      </p>
                    </div>
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() =>
                        requestConfirm({
                          title: 'Delete Storage Section?',
                          description: `Remove section "${sec.name}"? Your actual Google Drive files remain completely safe.`,
                          confirmLabel: 'Delete Section',
                          variant: 'danger',
                          onConfirm: async () => {
                            await onDeleteSection(sec.id);
                            if (selectedSectionId === sec.id) {
                              setSelectedSectionId('sec_images');
                            }
                          },
                        })
                      }
                      aria-label={`Delete ${sec.name}`}
                      className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="border-t border-white/[0.08] pt-3">
            <button
              type="button"
              onClick={() => setIsStagingView(true)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                isStagingView
                  ? 'bg-sky-500/15 text-white'
                  : 'text-slate-300 hover:bg-white/[0.05]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Database className="h-4 w-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">Firebase Staging</p>
                  <p className="truncate text-[11px] text-slate-400">
                    {workspaceFiles.length} staged files
                  </p>
                </div>
              </div>
            </button>
          </div>
        </aside>

        {/* Right: Active Section Content OR Firebase Staging */}
        <section className="lg:col-span-9 space-y-5">
          {isStagingView ? (
            <div className="glass-panel rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    Firebase Basic Staging &amp; AI Project Files
                  </h2>
                  <p className="text-xs text-slate-400">
                    Files generated by AI Project Builder or stored temporarily in Firebase. Move
                    any file straight into Google Drive ({activeAccount.email}) with one tap.
                  </p>
                </div>
              </div>

              {workspaceFiles.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-medium text-slate-200">No staged files in Firebase</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Use AI Agent → Project Builder to generate website folders &amp; files, then
                    move them to Google Drive from here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {workspaceFiles.map((wf) => (
                    <div
                      key={wf.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-white">
                          {wf.folderName} / {wf.fileName}
                        </p>
                        <p className="text-xs text-slate-400 font-mono-tabular">
                          {formatBytes(wf.sizeBytes)} · {wf.mimeType} ·{' '}
                          {wf.movedToDrive ? 'Copied to Google Drive' : 'Stored in Firebase'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMoveStagingFileToDrive(wf)}
                          disabled={movingStagingId === wf.id}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                          {movingStagingId === wf.id ? 'Moving...' : 'Move to Drive'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            requestConfirm({
                              title: 'Delete Staged File?',
                              description: `Remove "${wf.fileName}" from Firebase Staging?`,
                              confirmLabel: 'Delete',
                              variant: 'danger',
                              onConfirm: () => onDeleteWorkspaceFile(wf.id),
                            })
                          }
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Top of Section: Assigned Gmail Drives + Upload Dropzone */}
              <div className="glass-panel rounded-xl p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                  <div className="flex items-center gap-2 text-sm min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveFolder(null)}
                      className="font-display text-lg font-semibold text-white hover:text-sky-300"
                    >
                      {activeSection?.name}
                    </button>
                    {activeFolder && (
                      <>
                        <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                        <span className="truncate font-medium text-sky-300">
                          {activeFolder.name}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewFolder((v) => !v)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                    >
                      <FolderPlus className="h-3.5 w-3.5 text-sky-400" />
                      New Folder
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadSectionData()}
                      disabled={isLoadingItems}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isLoadingItems ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>
                </div>

                {/* Assign Multiple Gmail Drives to THIS Section */}
                <div>
                  <p className="text-xs font-medium text-slate-300">
                    Gmail Drives Assigned to {activeSection?.name}:
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {accounts.map((acc) => {
                      const assigned =
                        activeSection?.assignedEmails.some(
                          (e) => e.toLowerCase() === acc.email.toLowerCase()
                        ) ?? false;
                      return (
                        <button
                          key={acc.email}
                          type="button"
                          onClick={() => handleToggleAccountForSection(acc.email)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            assigned
                              ? 'border-sky-400/60 bg-sky-500/15 text-sky-200'
                              : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {assigned ? 'Assigned: ' : 'Assign: '}
                          {acc.email}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {showNewFolder && (
                  <form
                    onSubmit={handleCreateDriveFolder}
                    className="flex flex-col gap-2 sm:flex-row sm:items-center rounded-lg border border-white/10 bg-[#070B14]/70 p-3"
                  >
                    <input
                      type="text"
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder="New Google Drive folder name..."
                      required
                      className="flex-1 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isCreatingFolder}
                      className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                    >
                      {isCreatingFolder ? 'Creating...' : 'Create Folder'}
                    </button>
                  </form>
                )}

                {/* Desktop Drag & Drop + Mobile File Upload */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOverUpload(true);
                  }}
                  onDragLeave={() => setIsDragOverUpload(false)}
                  onDrop={handleDropUpload}
                  className={`rounded-xl border border-dashed p-4 transition-colors ${
                    isDragOverUpload
                      ? 'border-sky-400 bg-sky-500/10'
                      : 'border-white/15 bg-[#070B14]/50'
                  }`}
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <select
                      aria-label="Target Gmail Drive for upload"
                      value={effectiveUploadAccount.email}
                      onChange={(e) => setUploadTargetEmail(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                    >
                      {sectionAccounts.map((acc) => (
                        <option key={acc.email} value={acc.email}>
                          Upload to: {acc.email}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Usage purpose"
                      value={uploadPurpose}
                      onChange={(e) => setUploadPurpose(e.target.value as MediaPurpose)}
                      className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                    >
                      {PURPOSES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>

                    <div className="flex rounded-lg border border-slate-800 bg-[#0B0F17] p-0.5">
                      <button
                        type="button"
                        onClick={() => setUploadPublic(false)}
                        className={`flex-1 rounded-md text-xs font-medium py-1.5 ${
                          !uploadPublic ? 'bg-slate-800 text-white' : 'text-slate-400'
                        }`}
                      >
                        Private
                      </button>
                      <button
                        type="button"
                        onClick={() => setUploadPublic(true)}
                        className={`flex-1 rounded-md text-xs font-medium py-1.5 ${
                          uploadPublic ? 'bg-slate-800 text-white' : 'text-slate-400'
                        }`}
                      >
                        Public Link
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.zip"
                      onChange={handleFilePicked}
                      className="block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3.5 py-1.5 file:text-xs file:font-semibold file:text-slate-100 hover:file:bg-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => selectedFile && void uploadSingleFile(selectedFile)}
                      disabled={!selectedFile || isUploading}
                      className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {isUploading ? 'Uploading...' : 'Upload File'}
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">
                    Tip: Drag &amp; drop files here to upload, or drag any file below onto a folder
                    to move it. On mobile, tap the Move icon on any file.
                  </p>
                </div>
              </div>

              {/* Folders Inside Assigned Drives */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-200">
                    Folders in Assigned Drives ({sectionFolders.length})
                  </h3>
                  {activeFolder && (
                    <button
                      type="button"
                      onClick={() => setActiveFolder(null)}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300"
                    >
                      Back to All {activeSection?.name}
                    </button>
                  )}
                </div>

                {sectionFolders.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No folders found yet. Click &quot;New Folder&quot; to organize this section.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {sectionFolders.slice(0, 12).map((folder) => (
                      <div
                        key={`${folder.accountEmail}-${folder.id}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverFolderId(folder.id);
                        }}
                        onDragLeave={() => setDragOverFolderId(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverFolderId(null);
                          if (draggingFile) {
                            void executeMoveFile(draggingFile, folder);
                          }
                        }}
                        className={`glass-panel flex items-center justify-between gap-2 rounded-xl px-4 py-3 transition-colors ${
                          dragOverFolderId === folder.id
                            ? 'border-sky-400 bg-sky-500/15'
                            : 'hover:border-white/20'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setActiveFolder({
                              id: folder.id,
                              name: folder.name,
                              accountEmail: folder.accountEmail || activeAccount.email,
                            })
                          }
                          className="flex flex-1 items-center gap-3 text-left min-w-0"
                        >
                          <Folder className="h-4 w-4 text-amber-400 shrink-0" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-white">
                              {folder.name}
                            </p>
                            <p className="truncate text-[11px] text-slate-400">
                              {folder.accountEmail || activeAccount.email}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(folder, true)}
                          title="Delete folder"
                          className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-400 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Search & Files Table */}
              <div className="space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadSectionData();
                  }}
                  className="relative sm:max-w-xs"
                >
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search inside ${activeFolder?.name || activeSection?.name}...`}
                    className="w-full rounded-lg border border-white/10 bg-[#0D1424]/80 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </form>

                <div className="glass-panel overflow-x-auto rounded-xl">
                  {isLoadingItems && sectionFiles.length === 0 ? (
                    <div className="space-y-2 p-5">
                      {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="h-10 animate-pulse rounded-lg bg-white/[0.05]" />
                      ))}
                    </div>
                  ) : sectionFiles.length === 0 ? (
                    <div className="px-6 py-12 text-center">
                      <p className="text-sm font-medium text-slate-200">No files found here yet</p>
                      <p className="mt-1 text-xs text-slate-400">
                        Upload or drag files above to store them in your assigned Gmail Drive.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/[0.08] text-xs font-medium text-slate-400">
                          <th className="px-4 py-3">File</th>
                          <th className="px-3 py-3 hidden md:table-cell">Drive</th>
                          <th className="px-3 py-3">Access</th>
                          <th className="px-3 py-3 text-right">Size</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-sm">
                        {sectionFiles.map((file) => {
                          const isPublic = isFilePubliclyShared(file);
                          return (
                            <tr
                              key={`${file.accountEmail}-${file.id}`}
                              draggable
                              onDragStart={() => setDraggingFile(file)}
                              onDragEnd={() => {
                                setDraggingFile(null);
                                setDragOverFolderId(null);
                              }}
                              className="cursor-grab transition-colors hover:bg-white/[0.04] active:cursor-grabbing"
                            >
                              <td className="px-4 py-3 max-w-[240px]">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="shrink-0">{renderFileIcon(file.mimeType)}</span>
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-medium text-slate-100">
                                      {file.name}
                                    </p>
                                    <p className="truncate text-[11px] text-slate-400">
                                      {file.appProperties?.tahsinPurpose ||
                                        new Date(file.modifiedTime).toLocaleDateString()}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-3 hidden md:table-cell text-xs text-slate-400 max-w-[160px] truncate">
                                {file.accountEmail || activeAccount.email}
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap text-xs">
                                {isPublic ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-400">
                                    <Globe className="h-3.5 w-3.5" />
                                    Public
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-slate-400">
                                    <Lock className="h-3.5 w-3.5" />
                                    Private
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-3 text-right font-mono-tabular text-xs text-slate-300 whitespace-nowrap">
                                {file.sizeBytes > 0 ? formatBytes(file.sizeBytes) : '—'}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPreview(file)}
                                    title="Preview"
                                    className="rounded-md p-1.5 text-slate-300 hover:bg-white/[0.08] hover:text-white"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMoveModalFile(file);
                                      setMoveTargetFolderId(sectionFolders[0]?.id || '');
                                    }}
                                    title="Move to folder"
                                    className="rounded-md p-1.5 text-sky-300 hover:bg-sky-500/15"
                                  >
                                    <FolderInput className="h-3.5 w-3.5" />
                                  </button>
                                  {!file.mimeType.startsWith('application/vnd.google-apps.') && (
                                    <button
                                      type="button"
                                      onClick={() => handleDownload(file)}
                                      disabled={downloadingId === file.id}
                                      title="Download"
                                      className="rounded-md p-1.5 text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleToggleShare(file)}
                                    className="rounded-md px-2 py-1 text-xs font-medium text-sky-400 hover:bg-white/[0.08]"
                                  >
                                    {isPublic ? 'Lock' : 'Share'}
                                  </button>
                                  {isPublic && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const link =
                                          file.webViewLink ||
                                          `https://drive.google.com/file/d/${file.id}/view`;
                                        navigator.clipboard?.writeText(link).then(() => {
                                          setNotice(`Copied link for "${file.name}".`);
                                        });
                                      }}
                                      title="Copy link"
                                      className="rounded-md p-1.5 text-slate-300 hover:bg-white/[0.08]"
                                    >
                                      <Copy className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(file, false)}
                                    title="Delete"
                                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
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
              </div>
            </>
          )}
        </section>
      </div>

      {/* Mobile & Desktop Move File Modal */}
      {moveModalFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="glass-panel w-full max-w-md rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-white">
                Move File to Folder
              </h3>
              <button
                type="button"
                onClick={() => setMoveModalFile(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300">
              Select destination folder for{' '}
              <span className="font-semibold text-white">{moveModalFile.name}</span>:
            </p>
            {sectionFolders.filter(
              (f) =>
                !moveModalFile.accountEmail ||
                !f.accountEmail ||
                f.accountEmail.toLowerCase() === moveModalFile.accountEmail.toLowerCase()
            ).length === 0 ? (
              <p className="text-xs text-amber-300">
                Create a folder first in {moveModalFile.accountEmail || activeAccount.email} to move
                this file into it.
              </p>
            ) : (
              <select
                value={moveTargetFolderId}
                onChange={(e) => setMoveTargetFolderId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {sectionFolders
                  .filter(
                    (f) =>
                      !moveModalFile.accountEmail ||
                      !f.accountEmail ||
                      f.accountEmail.toLowerCase() === moveModalFile.accountEmail.toLowerCase()
                  )
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMoveModalFile(null)}
                className="rounded-lg border border-white/10 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!moveTargetFolderId || isMovingFile}
                onClick={() => {
                  const target = sectionFolders.find((f) => f.id === moveTargetFolderId);
                  if (target) void executeMoveFile(moveModalFile, target);
                }}
                className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                {isMovingFile ? 'Moving...' : 'Move Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Media Preview Modal */}
      {previewFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="glass-panel flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate font-display text-base font-semibold text-white">
                  {previewFile.name}
                </h3>
                <p className="text-xs text-slate-400">
                  {previewFile.accountEmail || activeAccount.email} ·{' '}
                  <span className="font-mono-tabular">
                    {previewFile.sizeBytes > 0 ? formatBytes(previewFile.sizeBytes) : 'Google Doc'}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewFile.webViewLink && (
                  <a
                    href={previewFile.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in Drive
                  </a>
                )}
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-[#070B14]/85 p-6 min-h-[280px]">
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
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
