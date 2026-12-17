import type {
  DriveFileItem,
  DrivePermission,
  DriveStorageQuota,
  MediaCategory,
  MediaPurpose,
} from '../types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export class WorkspaceAuthError extends Error {
  constructor(message = 'Google session expired. Please reconnect your account.') {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Google Drive error (${res.status}): ${text.slice(0, 220) || res.statusText}`);
  }
  return res;
}

export async function getDriveStorageQuota(accessToken: string): Promise<DriveStorageQuota> {
  const res = await driveFetch(
    `${DRIVE_API}/about?fields=storageQuota`,
    accessToken
  );
  const data = (await res.json()) as {
    storageQuota?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInTrash?: string;
    };
  };
  const q = data.storageQuota || {};
  return {
    limitBytes: Number(q.limit || 0),
    usageBytes: Number(q.usage || 0),
    usageInDriveBytes: Number(q.usageInDrive || 0),
    usageInTrashBytes: Number(q.usageInTrash || 0),
  };
}

export async function listDriveFiles(
  accessToken: string,
  options?: { query?: string; category?: 'all' | 'image' | 'video' | 'document' | 'audio' | 'folder' }
): Promise<DriveFileItem[]> {
  const clauses: string[] = ['trashed = false'];
  const category = options?.category || 'all';

  if (category === 'image') {
    clauses.push("mimeType contains 'image/'");
  } else if (category === 'video') {
    clauses.push("mimeType contains 'video/'");
  } else if (category === 'audio') {
    clauses.push("mimeType contains 'audio/'");
  } else if (category === 'folder') {
    clauses.push("mimeType = 'application/vnd.google-apps.folder'");
  } else if (category === 'document') {
    clauses.push(
      "(mimeType contains 'pdf' or mimeType contains 'document' or mimeType contains 'text/' or mimeType contains 'spreadsheet' or mimeType contains 'presentation')"
    );
  }

  if (options?.query && options.query.trim()) {
    const escaped = options.query.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: '60',
    orderBy: 'modifiedTime desc',
    fields:
      'files(id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,description,shared,permissions(id,type,role),appProperties)',
  });

  const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime: string;
      webViewLink?: string;
      thumbnailLink?: string;
      description?: string;
      shared?: boolean;
      permissions?: DrivePermission[];
      appProperties?: { tahsinPurpose?: string; tahsinCategory?: string };
    }>;
  };

  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    sizeBytes: Number(f.size || 0),
    modifiedTime: f.modifiedTime,
    webViewLink: f.webViewLink,
    thumbnailLink: f.thumbnailLink,
    description: f.description,
    shared: Boolean(f.shared),
    permissions: f.permissions || [],
    appProperties: f.appProperties,
  }));
}

async function ensureFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const safeName = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : '';
  const params = new URLSearchParams({
    q: `mimeType = 'application/vnd.google-apps.folder' and name = '${safeName}' and trashed = false${parentClause}`,
    fields: 'files(id,name)',
    pageSize: '1',
  });

  const searchRes = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await driveFetch(`${DRIVE_API}/files?fields=id`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadFileToDrive(
  accessToken: string,
  file: File,
  category: MediaCategory,
  purpose: MediaPurpose,
  makePublic: boolean
): Promise<DriveFileItem> {
  const rootFolderId = await ensureFolder(accessToken, 'Tahasin Server');
  const subFolderName =
    category === 'image'
      ? 'Images'
      : category === 'video'
        ? 'Videos'
        : category === 'audio'
          ? 'Audio'
          : 'Documents';
  const targetFolderId = await ensureFolder(accessToken, subFolderName, rootFolderId);

  const metadata = {
    name: file.name,
    parents: [targetFolderId],
    description: `Tahasin Server · ${subFolderName} · Purpose: ${purpose}`,
    appProperties: {
      tahsinPurpose: purpose,
      tahsinCategory: category,
    },
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', file);

  const res = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,description,shared,permissions(id,type,role),appProperties`,
    accessToken,
    {
      method: 'POST',
      body: form,
    }
  );

  const uploaded = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    modifiedTime: string;
    webViewLink?: string;
    thumbnailLink?: string;
    description?: string;
    shared?: boolean;
    permissions?: DrivePermission[];
    appProperties?: { tahsinPurpose?: string; tahsinCategory?: string };
  };

  let permissions = uploaded.permissions || [];
  let shared = Boolean(uploaded.shared);

  if (makePublic) {
    const perm = await setDrivePublicSharing(accessToken, uploaded.id, true, permissions);
    permissions = perm.permissions;
    shared = perm.isPublic;
  }

  return {
    id: uploaded.id,
    name: uploaded.name,
    mimeType: uploaded.mimeType,
    sizeBytes: Number(uploaded.size || file.size),
    modifiedTime: uploaded.modifiedTime,
    webViewLink: uploaded.webViewLink,
    thumbnailLink: uploaded.thumbnailLink,
    description: uploaded.description,
    shared,
    permissions,
    appProperties: uploaded.appProperties,
  };
}

export function isFilePubliclyShared(file: DriveFileItem): boolean {
  return Boolean(file.permissions?.some((p) => p.type === 'anyone'));
}

export async function setDrivePublicSharing(
  accessToken: string,
  fileId: string,
  enablePublic: boolean,
  existingPermissions: DrivePermission[] = []
): Promise<{ isPublic: boolean; permissions: DrivePermission[] }> {
  if (enablePublic) {
    const res = await driveFetch(`${DRIVE_API}/files/${fileId}/permissions`, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    });
    const created = (await res.json()) as DrivePermission;
    const merged = [
      ...existingPermissions.filter((p) => p.type !== 'anyone'),
      { id: created.id, type: 'anyone', role: 'reader' },
    ];
    return { isPublic: true, permissions: merged };
  }

  const anyonePerms = existingPermissions.filter((p) => p.type === 'anyone');
  for (const perm of anyonePerms) {
    await driveFetch(`${DRIVE_API}/files/${fileId}/permissions/${perm.id}`, accessToken, {
      method: 'DELETE',
    });
  }
  return {
    isPublic: false,
    permissions: existingPermissions.filter((p) => p.type !== 'anyone'),
  };
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API}/files/${fileId}`, accessToken, {
    method: 'DELETE',
  });
}

export async function fetchDriveFileBlobUrl(
  accessToken: string,
  fileId: string
): Promise<{ url: string; blob: Blob }> {
  const res = await driveFetch(`${DRIVE_API}/files/${fileId}?alt=media`, accessToken);
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), blob };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(idx >= 2 ? 2 : 1)} ${units[idx]}`;
}
