export type NavSection =
  | 'overview'
  | 'agent'
  | 'reels'
  | 'drive'
  | 'gmail'
  | 'notes'
  | 'social'
  | 'security';

export interface ReelsSlide {
  id: string;
  heading: string;
  subtitle: string;
  badge: string;
  durationSec: number;
}

export interface GeneratedReelsScript {
  title: string;
  hook: string;
  caption: string;
  hashtags: string[];
  slides: Array<{
    heading: string;
    subtitle: string;
    badge: string;
    durationSec: number;
  }>;
}

export interface ReelsHandoffPayload {
  title: string;
  hook: string;
  caption: string;
  hashtags: string[];
  mediaFile?: DriveFileItem;
}

export interface ConnectedGoogleAccount {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  accessToken: string;
  connectedAt: string;
}

export interface DriveStorageQuota {
  limitBytes: number;
  usageBytes: number;
  usageInDriveBytes: number;
  usageInTrashBytes: number;
}

export interface DrivePermission {
  id: string;
  type: string;
  role: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string;
  webViewLink?: string;
  thumbnailLink?: string;
  description?: string;
  shared?: boolean;
  parents?: string[];
  accountEmail?: string;
  permissions?: DrivePermission[];
  appProperties?: {
    tahsinPurpose?: string;
    tahsinCategory?: string;
  };
}

export type MediaCategory = 'image' | 'video' | 'document' | 'audio';

export interface StorageSection {
  id: string;
  name: string;
  mediaKind: 'image' | 'video' | 'document' | 'audio' | 'custom';
  assignedEmails: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceFile {
  id: string;
  folderName: string;
  fileName: string;
  content: string;
  mimeType: string;
  sizeBytes: number;
  movedToDrive: boolean;
  driveFileId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationWorkflow {
  id: string;
  name: string;
  description: string;
  platform: 'YouTube' | 'Facebook' | 'Instagram' | 'TikTok' | 'X' | 'Multi-Platform';
  triggerSchedule: string;
  steps: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ParallelAgentLane {
  id: string;
  name: string;
  model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  instruction: string;
}

export interface ParallelAgentResult {
  laneId: string;
  name: string;
  model: string;
  reply: string;
  error?: string;
  durationMs: number;
}

export interface GeneratedProjectBundle {
  folderName: string;
  summary: string;
  files: Array<{
    fileName: string;
    mimeType: string;
    content: string;
  }>;
}

export interface DriveRoutingConfig {
  imageAccount: string | null;
  videoAccount: string | null;
  documentAccount: string | null;
  audioAccount: string | null;
  updatedAt: string;
}

export interface CustomAiPersona {
  id: string;
  name: string;
  role: string;
  systemPrompt: string;
  preferredModel: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  createdAt: string;
}

export type MediaPurpose =
  | 'Facebook Post'
  | 'YouTube Video / Thumbnail'
  | 'Instagram / Reel'
  | 'TikTok Clip'
  | 'X Media'
  | 'Personal Vault';

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  bodyText: string;
  isUnread: boolean;
  labelIds: string[];
}

export interface NoteFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NoteDocument {
  id: string;
  title: string;
  content: string;
  folderId: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SocialPlatform = 'Facebook' | 'YouTube' | 'Instagram' | 'TikTok' | 'X';

export interface SocialAutomationItem {
  id: string;
  platform: SocialPlatform;
  accountName: string;
  title: string;
  hook: string;
  caption: string;
  hashtags: string[];
  scheduledFor: string;
  status: 'Scheduled' | 'Draft' | 'Ready';
  mediaFileId?: string;
  mediaFileName?: string;
  mediaShareLink?: string;
  autoSeoEnabled: boolean;
  createdAt: string;
}

export interface DailyAgentTask {
  id: string;
  title: string;
  prompt: string;
  scheduleTime: string;
  enabled: boolean;
  lastRunAt?: string;
  lastOutput?: string;
}

export interface SecuritySettings {
  lockEnabled: boolean;
  passwordHash: string | null;
  updatedAt: string;
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  model?: string;
  sources?: Array<{ url: string; title?: string }>;
}

export interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => Promise<void> | void;
}
