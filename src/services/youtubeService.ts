import { WorkspaceAuthError } from './driveService';

export interface YouTubeChannelInfo {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount: string;
  videoCount: string;
  viewCount: string;
}

export interface YouTubeUploadParams {
  file: Blob;
  fileName: string;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
  publishAtIso?: string;
}

export interface YouTubeUploadResult {
  videoId: string;
  watchUrl: string;
  studioUrl: string;
  title: string;
}

export async function getMyYouTubeChannel(
  accessToken: string
): Promise<YouTubeChannelInfo | null> {
  const res = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as {
      error?: { message?: string; status?: string };
    };
    const msg = errData.error?.message || `YouTube API error (${res.status})`;
    if (msg.includes('YouTube Data API v3 has not been used') || res.status === 403) {
      throw new Error(
        'Enable "YouTube Data API v3" in Google Cloud Console (project: Tahasin Server 2 / gen-lang-client-0898913492), then click Refresh Channel.'
      );
    }
    throw new Error(msg);
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
      statistics?: {
        subscriberCount?: string;
        videoCount?: string;
        viewCount?: string;
      };
    }>;
  };

  const ch = data.items?.[0];
  if (!ch) return null;

  return {
    id: ch.id,
    title: ch.snippet?.title || 'YouTube Channel',
    customUrl: ch.snippet?.customUrl,
    thumbnailUrl: ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url,
    subscriberCount: ch.statistics?.subscriberCount || '0',
    videoCount: ch.statistics?.videoCount || '0',
    viewCount: ch.statistics?.viewCount || '0',
  };
}

export async function uploadVideoToYouTube(
  accessToken: string,
  params: YouTubeUploadParams
): Promise<YouTubeUploadResult> {
  const cleanTags = params.tags
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean)
    .slice(0, 20);

  const statusObj: Record<string, unknown> = {
    privacyStatus: params.publishAtIso ? 'private' : params.privacyStatus,
    selfDeclaredMadeForKids: false,
  };
  if (params.publishAtIso) {
    statusObj.publishAt = params.publishAtIso;
  }

  const metadata = {
    snippet: {
      title: params.title.trim().slice(0, 100) || 'Tahasin Server Upload',
      description: params.description.trim().slice(0, 4900),
      tags: cleanTags,
      categoryId: '22',
    },
    status: statusObj,
  };

  const boundary = `tahasin_yt_${Date.now()}`;
  const mimeType = params.file.type || 'video/mp4';

  const preamble =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;

  const body = new Blob([preamble, params.file, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(
      errData.error?.message || `YouTube upload failed (${res.status}). Check YouTube Data API v3.`
    );
  }

  const uploaded = (await res.json()) as { id: string; snippet?: { title?: string } };
  return {
    videoId: uploaded.id,
    watchUrl: `https://www.youtube.com/watch?v=${uploaded.id}`,
    studioUrl: `https://studio.youtube.com/video/${uploaded.id}/edit`,
    title: uploaded.snippet?.title || params.title,
  };
}
