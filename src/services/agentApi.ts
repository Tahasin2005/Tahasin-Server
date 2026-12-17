import type { AgentChatMessage, GeneratedReelsScript } from '../types';
import { WorkspaceAuthError } from './driveService';

async function authedPost<T>(
  path: string,
  accessToken: string,
  payload: Record<string, unknown>
): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }

  const contentType = res.headers.get('content-type') || '';
  if (res.status === 404 || !contentType.includes('application/json')) {
    throw new Error(
      'AI server routes (/api/*) require a Node.js backend (AI Studio or Vercel). GitHub Pages runs the static frontend (Drive, Gmail, Notes, and Reels Studio).'
    );
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface AgentChatResponse {
  reply: string;
  sources: Array<{ url: string; title?: string }>;
  model: string;
  timestamp: string;
}

export async function sendAgentMessage(
  accessToken: string,
  messages: Array<Pick<AgentChatMessage, 'role' | 'text'>>,
  options: {
    model: string;
    useSearch: boolean;
    workspaceContext: string;
    personaInstruction?: string;
  }
): Promise<AgentChatResponse> {
  return authedPost<AgentChatResponse>('/api/agent/chat', accessToken, {
    messages,
    model: options.model,
    useSearch: options.useSearch,
    workspaceContext: options.workspaceContext,
    personaInstruction: options.personaInstruction,
  });
}

export async function generateReelsScript(
  accessToken: string,
  params: {
    topic: string;
    format: string;
    language: string;
    durationSec: number;
  }
): Promise<GeneratedReelsScript> {
  return authedPost<GeneratedReelsScript>('/api/reels/script', accessToken, params);
}

export interface GeneratedSeoPackage {
  title: string;
  hook: string;
  caption: string;
  hashtags: string[];
  bestTime: string;
  seoTips: string[];
}

export async function generateSocialSeo(
  accessToken: string,
  params: {
    platform: string;
    topic: string;
    language: string;
    mediaName?: string;
    audience?: string;
  }
): Promise<GeneratedSeoPackage> {
  return authedPost<GeneratedSeoPackage>('/api/agent/seo', accessToken, params);
}

export async function summarizeEmailWithAi(
  accessToken: string,
  params: { subject: string; from: string; content: string }
): Promise<{ summary: string }> {
  return authedPost<{ summary: string }>('/api/agent/summarize-email', accessToken, params);
}

export async function hashVaultPassword(
  accessToken: string,
  password: string
): Promise<{ hash: string }> {
  return authedPost<{ hash: string }>('/api/vault/hash', accessToken, { password });
}

export async function verifyVaultPassword(
  accessToken: string,
  password: string,
  hash: string
): Promise<{ valid: boolean }> {
  return authedPost<{ valid: boolean }>('/api/vault/verify', accessToken, { password, hash });
}
