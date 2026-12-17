import type { GmailMessageSummary } from '../types';
import { WorkspaceAuthError } from './driveService';

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

async function gmailFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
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
    throw new Error(`Gmail error (${res.status}): ${text.slice(0, 220) || res.statusText}`);
  }
  return res;
}

function decodeBase64Url(input: string): string {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4;
    const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBodyText(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts && payload.parts.length > 0) {
    const plain = payload.parts.find((p) => p.mimeType === 'text/plain' && p.body?.data);
    if (plain?.body?.data) return decodeBase64Url(plain.body.data);

    for (const part of payload.parts) {
      const nested = extractBodyText(part);
      if (nested) return nested;
    }
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return stripHtmlToPlainText(decodeBase64Url(payload.body.data));
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  return '';
}

export async function listGmailMessages(
  accessToken: string,
  options?: { query?: string; maxResults?: number }
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams({
    maxResults: String(options?.maxResults || 20),
  });
  if (options?.query && options.query.trim()) {
    params.set('q', options.query.trim());
  }

  const listRes = await gmailFetch(`${GMAIL_API}/messages?${params.toString()}`, accessToken);
  const listData = (await listRes.json()) as {
    messages?: Array<{ id: string; threadId: string }>;
  };

  const refs = listData.messages || [];
  if (refs.length === 0) return [];

  const detailed = await Promise.all(
    refs.slice(0, 20).map(async (ref) => {
      const msgRes = await gmailFetch(
        `${GMAIL_API}/messages/${ref.id}?format=full`,
        accessToken
      );
      const data = (await msgRes.json()) as {
        id: string;
        threadId: string;
        snippet?: string;
        labelIds?: string[];
        payload?: GmailPayloadPart & {
          headers?: Array<{ name: string; value: string }>;
        };
      };

      const headers = data.payload?.headers || [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

      const bodyText = extractBodyText(data.payload) || data.snippet || '';
      const labelIds = data.labelIds || [];

      return {
        id: data.id,
        threadId: data.threadId,
        from: getHeader('From') || 'Unknown sender',
        to: getHeader('To'),
        subject: getHeader('Subject') || '(No Subject)',
        date: getHeader('Date'),
        snippet: data.snippet || '',
        bodyText,
        isUnread: labelIds.includes('UNREAD'),
        labelIds,
      } satisfies GmailMessageSummary;
    })
  );

  return detailed;
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmailMessage(
  accessToken: string,
  to: string,
  subject: string,
  body: string
): Promise<void> {
  const cleanTo = to.replace(/[\r\n]/g, '').trim();
  const cleanSubject = subject.replace(/[\r\n]/g, '').trim();

  const rawMime = [
    `To: ${cleanTo}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(cleanSubject)))}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');

  await gmailFetch(`${GMAIL_API}/messages/send`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      raw: encodeBase64Url(rawMime),
    }),
  });
}

export async function markGmailRead(accessToken: string, messageId: string): Promise<void> {
  await gmailFetch(`${GMAIL_API}/messages/${messageId}/modify`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      removeLabelIds: ['UNREAD'],
    }),
  });
}
