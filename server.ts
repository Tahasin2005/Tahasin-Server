import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for Gemini 3.8 TTS & Gemini 3.5 audio transcription
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_TTS_VOICES = new Set([
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Zephyr',
  'Aoede',
  'Leda',
  'Orus',
  'Sulafat',
]);

interface AuthenticatedRequest extends Request {
  userEmail?: string;
}

interface TokenCacheEntry {
  email: string;
  expiresAt: number;
}

const tokenCache = new Map<string, TokenCacheEntry>();
const TOKEN_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_SIZE = 200;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function verifyGoogleBearer(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 16 || token.length > 4096) {
    res.status(401).json({ error: 'Invalid access token.' });
    return;
  }

  const key = hashToken(token);
  const now = Date.now();
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > now) {
    req.userEmail = cached.email;
    next();
    return;
  }

  try {
    const verifyRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!verifyRes.ok) {
      tokenCache.delete(key);
      res.status(401).json({ error: 'Google session expired. Please sign in again.' });
      return;
    }

    const profile = (await verifyRes.json()) as { email?: string };
    if (!profile.email) {
      res.status(401).json({ error: 'Unable to verify Google account identity.' });
      return;
    }

    if (tokenCache.size >= MAX_CACHE_SIZE) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey) tokenCache.delete(oldestKey);
    }

    tokenCache.set(key, {
      email: profile.email,
      expiresAt: now + TOKEN_CACHE_TTL_MS,
    });
    req.userEmail = profile.email;
    next();
  } catch {
    res.status(502).json({ error: 'Failed to verify authentication token.' });
  }
}

function extractGroundingSources(steps: unknown[] | undefined): Array<{ url: string; title?: string }> {
  const sources: Array<{ url: string; title?: string }> = [];
  const seen = new Set<string>();

  if (!Array.isArray(steps)) return sources;

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const typedStep = step as {
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    };

    if (typedStep.type === 'model_output' && Array.isArray(typedStep.content)) {
      for (const block of typedStep.content) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (
              ann?.type === 'url_citation' &&
              typeof ann.url === 'string' &&
              (ann.url.startsWith('https://') || ann.url.startsWith('http://')) &&
              !seen.has(ann.url)
            ) {
              seen.add(ann.url);
              sources.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return sources;
}

function getReadableErrorMessage(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message:
        'Gemini API key permission issue. Please check your key in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message:
        'Rate limit reached on the current Gemini quota. Please wait a moment or try Gemini 3.5 Flash Lite.',
    };
  }
  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message:
        'GEMINI_API_KEY is not configured on the server. Please add it in Settings > Secrets.',
    };
  }
  return { status: 500, message: msg || 'AI service encountered an unexpected error.' };
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Embedded Reels Maker Studio — Managed Gemini AI Proxy (text + multimodal audio/image)
  app.post('/api/ai/proxy', verifyGoogleBearer, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        tool?: string;
        parts?: Array<{
          text?: string;
          inline_data?: { mime_type?: string; data?: string };
          inlineData?: { mimeType?: string; data?: string };
        }>;
        json?: boolean;
        fast?: boolean;
      };

      if (!Array.isArray(body.parts) || body.parts.length === 0) {
        res.status(400).json({ error: 'AI prompt parts are required.' });
        return;
      }

      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'audio'; data: string; mime_type: string }
        | { type: 'image'; data: string; mime_type: string }
      > = [];

      let hasAudio = false;
      for (const part of body.parts.slice(0, 12)) {
        if (!part || typeof part !== 'object') continue;
        if (typeof part.text === 'string' && part.text.trim()) {
          inputBlocks.push({ type: 'text', text: part.text.slice(0, 60000) });
        }
        const inline = part.inline_data || part.inlineData;
        const mimeType =
          (inline && 'mime_type' in inline ? inline.mime_type : undefined) ||
          (inline && 'mimeType' in inline ? inline.mimeType : undefined) ||
          '';
        const data = inline?.data || '';
        if (mimeType && data && typeof data === 'string') {
          if (mimeType.startsWith('audio/')) {
            hasAudio = true;
            inputBlocks.push({ type: 'audio', data, mime_type: mimeType });
          } else if (mimeType.startsWith('image/')) {
            inputBlocks.push({ type: 'image', data, mime_type: mimeType });
          }
        }
      }

      if (inputBlocks.length === 0) {
        res.status(400).json({ error: 'No valid text or media content found in request.' });
        return;
      }

      const wantsJson = Boolean(body.json);
      const model =
        hasAudio || !body.fast ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';

      const interaction = await ai.interactions.create({
        model,
        input: inputBlocks,
        response_format: wantsJson
          ? { type: 'text', mime_type: 'application/json' }
          : undefined,
        store: false,
      });

      const rawText = interaction.output_text?.trim() || '';
      let parsed: unknown = undefined;
      if (wantsJson && rawText) {
        const cleaned = rawText
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        try {
          parsed = JSON.parse(cleaned);
        } catch {
          try {
            parsed = JSON.parse(cleaned.replace(/,\s*([}\]])/g, '$1'));
          } catch {
            // Let client fallback parser handle edge formatting
          }
        }
      }

      res.json({
        text: rawText,
        parsed,
        modelUsed: model,
      });
    } catch (err) {
      const { status, message } = getReadableErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Embedded Reels Maker Studio — Managed Gemini 3.8 TTS Endpoint (WAV audio)
  app.post('/api/ai/tts', verifyGoogleBearer, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        text?: string;
        voiceName?: string;
        styleDesc?: string;
      };

      const cleanText = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
      if (!cleanText) {
        res.status(400).json({ error: 'Voiceover text is required.' });
        return;
      }

      const rawVoice = typeof body.voiceName === 'string' ? body.voiceName.trim() : 'Puck';
      const voice = ALLOWED_TTS_VOICES.has(rawVoice) ? rawVoice : 'Puck';
      const styleDesc =
        typeof body.styleDesc === 'string' ? body.styleDesc.trim().slice(0, 300) : '';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: cleanText,
            annotations: styleDesc
              ? [{ type: 'speech_metadata', style: styleDesc }]
              : undefined,
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'TTS model did not return audio data.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: 'audio/wav',
        modelUsed: 'gemini-3.8-flash-lite-tts',
      });
    } catch (err) {
      const { status, message } = getReadableErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // J.A.R.V.I.S.-style AI Agent Chat endpoint
  app.post('/api/agent/chat', verifyGoogleBearer, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        messages?: Array<{ role?: string; text?: string }>;
        model?: string;
        useSearch?: boolean;
        workspaceContext?: string;
        personaInstruction?: string;
      };

      if (!Array.isArray(body.messages) || body.messages.length === 0) {
        res.status(400).json({ error: 'At least one message is required.' });
        return;
      }

      const model =
        typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
          ? body.model
          : 'gemini-4-hydrogen';
      const useSearch = Boolean(body.useSearch);
      const workspaceContext =
        typeof body.workspaceContext === 'string'
          ? body.workspaceContext.slice(0, 24000)
          : '';
      const personaInstruction =
        typeof body.personaInstruction === 'string'
          ? body.personaInstruction.trim().slice(0, 4000)
          : '';

      const trimmedMessages = body.messages
        .slice(-16)
        .filter(
          (m): m is { role: string; text: string } =>
            Boolean(m && typeof m.text === 'string' && m.text.trim().length > 0)
        )
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          text: m.text.trim().slice(0, 6000),
        }));

      if (trimmedMessages.length === 0) {
        res.status(400).json({ error: 'Message text cannot be empty.' });
        return;
      }

      const transcript = trimmedMessages
        .map((m) => `${m.role === 'assistant' ? 'Tahasin AI' : 'Boss'}: ${m.text}`)
        .join('\n\n');

      const systemInstruction = [
        'You are the personal AI chief-of-staff inside Tahasin Server, inspired by J.A.R.V.I.S. — calm, sharp, precise, loyal, and deeply practical.',
        'Always address the user respectfully as "Boss" (or "বস" when replying in Bengali).',
        'Match the user’s language automatically: if Boss writes in Bengali or Banglish, reply naturally in crisp Bengali; if in English, reply in English.',
        'Keep responses structured, direct, and actionable without unnecessary filler.',
        'When Boss asks about something they wrote, saved, planned, or forgot, carefully search the LIVE NOTES TREE MEMORY section in the workspace context below and quote the exact Note Title, Folder Path, and Updated Date along with the exact details found.',
        'Never invent fake data about files, notes, emails, or schedules that were not provided in workspace context.',
        personaInstruction ? `Active Specialist AI Persona Instructions:\n${personaInstruction}` : '',
        workspaceContext
          ? `Live Tahasin Server workspace context for ${req.userEmail ?? 'Boss'}:\n${workspaceContext}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const interaction = await ai.interactions.create({
        model,
        input: transcript,
        system_instruction: systemInstruction,
        tools: useSearch ? [{ type: 'google_search' }] : undefined,
        store: false,
      });

      const reply = interaction.output_text?.trim() || 'Understood, Boss. No additional text was returned.';
      const sources = extractGroundingSources(interaction.steps as unknown[] | undefined);

      res.json({
        reply,
        sources,
        model,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const { status, message } = getReadableErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Multi-Lane Parallel AI Execution (run 1 to 5 specialist AI engines simultaneously on the same task)
  app.post('/api/agent/parallel', verifyGoogleBearer, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        prompt?: string;
        lanes?: Array<{ id?: string; name?: string; model?: string; instruction?: string }>;
        workspaceContext?: string;
        useSearch?: boolean;
      };

      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 6000) : '';
      if (!prompt) {
        res.status(400).json({ error: 'Please provide a task prompt.' });
        return;
      }

      const rawLanes = Array.isArray(body.lanes) ? body.lanes.slice(0, 5) : [];
      if (rawLanes.length === 0) {
        res.status(400).json({ error: 'Select at least one AI lane to run.' });
        return;
      }

      const workspaceContext =
        typeof body.workspaceContext === 'string'
          ? body.workspaceContext.slice(0, 20000)
          : '';
      const useSearch = Boolean(body.useSearch);

      const results = await Promise.all(
        rawLanes.map(async (lane, idx) => {
          const laneId = typeof lane.id === 'string' ? lane.id : `lane_${idx}`;
          const name = typeof lane.name === 'string' ? lane.name.slice(0, 80) : `AI Lane ${idx + 1}`;
          const model =
            typeof lane.model === 'string' && ALLOWED_MODELS.has(lane.model)
              ? lane.model
              : 'gemini-4-hydrogen';
          const instruction =
            typeof lane.instruction === 'string' ? lane.instruction.slice(0, 2000) : '';
          const startedAt = Date.now();

          try {
            const systemInstruction = [
              `You are "${name}", an independent specialist AI inside Tahasin Server executing Boss's order in parallel.`,
              'Address the user respectfully as "Boss" (or "বস" in Bengali). Match Boss’s language automatically.',
              instruction,
              workspaceContext ? `Workspace Context:\n${workspaceContext}` : '',
            ]
              .filter(Boolean)
              .join('\n\n');

            const interaction = await ai.interactions.create({
              model,
              input: prompt,
              system_instruction: systemInstruction,
              tools: useSearch ? [{ type: 'google_search' }] : undefined,
              store: false,
            });

            return {
              laneId,
              name,
              model,
              reply: interaction.output_text?.trim() || 'Completed with no output.',
              durationMs: Date.now() - startedAt,
            };
          } catch (err) {
            const { message } = getReadableErrorMessage(err);
            return {
              laneId,
              name,
              model,
              reply: '',
              error: message,
              durationMs: Date.now() - startedAt,
            };
          }
        })
      );

      res.json({ results, timestamp: new Date().toISOString() });
    } catch (err) {
      const { status, message } = getReadableErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // AI Project & Website Folder Structure Builder (saves to Firebase Staging -> Move to Drive)
  app.post(
    '/api/agent/build-project',
    verifyGoogleBearer,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          prompt?: string;
          folderName?: string;
        };

        const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
        const folderNameHint =
          typeof body.folderName === 'string' ? body.folderName.trim().slice(0, 120) : '';

        if (!prompt) {
          res.status(400).json({ error: 'Please describe the folder or website you want to build.' });
          return;
        }

        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: [
            folderNameHint ? `Preferred Folder Name: ${folderNameHint}` : '',
            `Build Request: ${prompt}`,
            'Generate clean, complete, production-ready files (up to 6 files such as index.html, styles.css, app.js, README.md, or requested structure).',
          ]
            .filter(Boolean)
            .join('\n'),
          system_instruction:
            'You are Tahasin Server Project Architect. Generate complete, working multi-file website or project bundles inside a clean folder name so Boss can store them in Firebase Workspace Staging and move the folder to Google Drive.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                folderName: { type: 'string', description: 'Clean folder name for the project' },
                summary: { type: 'string', description: 'Short plain summary of what was created' },
                files: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      fileName: { type: 'string', description: 'Filename such as index.html' },
                      mimeType: { type: 'string', description: 'MIME type like text/html' },
                      content: { type: 'string', description: 'Complete file source content' },
                    },
                    required: ['fileName', 'mimeType', 'content'],
                  },
                },
              },
              required: ['folderName', 'summary', 'files'],
            },
          },
        });

        const raw = interaction.output_text?.trim() || '{}';
        const parsed = JSON.parse(raw) as {
          folderName?: string;
          summary?: string;
          files?: Array<{ fileName: string; mimeType: string; content: string }>;
        };
        res.json({
          folderName: (parsed.folderName || folderNameHint || 'AI_Project').slice(0, 140),
          summary: parsed.summary || 'Project files generated.',
          files: Array.isArray(parsed.files) ? parsed.files.slice(0, 8) : [],
        });
      } catch (err) {
        const { status, message } = getReadableErrorMessage(err);
        res.status(status).json({ error: message });
      }
    }
  );

  // Automation Builder Chatbot (plans & creates structured Automation Workflows)
  app.post(
    '/api/automation/plan',
    verifyGoogleBearer,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          message?: string;
          history?: Array<{ role?: string; text?: string }>;
          existingWorkflows?: string[];
        };

        const message = typeof body.message === 'string' ? body.message.trim().slice(0, 3000) : '';
        if (!message) {
          res.status(400).json({ error: 'Please describe the automation you want to build.' });
          return;
        }

        const historyText = Array.isArray(body.history)
          ? body.history
              .slice(-8)
              .map((m) => `${m.role === 'assistant' ? 'Automation AI' : 'Boss'}: ${String(m.text || '').slice(0, 800)}`)
              .join('\n')
          : '';
        const existingText = Array.isArray(body.existingWorkflows) && body.existingWorkflows.length > 0
          ? `Existing saved workflows: ${body.existingWorkflows.join(', ')}`
          : 'No saved workflows yet.';

        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: [existingText, historyText, `Boss: ${message}`].filter(Boolean).join('\n\n'),
          system_instruction: [
            'You are the Automation Architect Chatbot inside Tahasin Server.',
            'Address the user as "Boss" (or "বস" in Bengali) and match Boss’s language (Bengali or English).',
            'Help Boss design practical workflows linking Reels Maker Studio, Google Drive Vault, YouTube Direct Upload, and Facebook/Instagram/TikTok/X scheduling.',
            'Whenever Boss describes an automation they want, return a clear reply AND a ready-to-save proposedWorkflow object.',
            'Be honest: YouTube video uploads can run directly via connected Google OAuth once YouTube Data API v3 is enabled; Facebook/Instagram/TikTok/X posts are prepared in the Post Queue with AI SEO and Drive media links.',
          ].join('\n'),
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                reply: { type: 'string', description: 'Helpful conversational reply to Boss' },
                hasWorkflow: {
                  type: 'boolean',
                  description: 'True if proposing a concrete workflow Boss can save',
                },
                proposedWorkflow: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    description: { type: 'string' },
                    platform: {
                      type: 'string',
                      enum: ['YouTube', 'Facebook', 'Instagram', 'TikTok', 'X', 'Multi-Platform'],
                    },
                    triggerSchedule: { type: 'string' },
                    steps: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                  },
                  required: ['name', 'description', 'platform', 'triggerSchedule', 'steps'],
                },
              },
              required: ['reply', 'hasWorkflow'],
            },
          },
        });

        const raw = interaction.output_text?.trim() || '{}';
        const parsed = JSON.parse(raw) as {
          reply?: string;
          hasWorkflow?: boolean;
          proposedWorkflow?: {
            name: string;
            description: string;
            platform: 'YouTube' | 'Facebook' | 'Instagram' | 'TikTok' | 'X' | 'Multi-Platform';
            triggerSchedule: string;
            steps: string[];
          };
        };

        res.json({
          reply: parsed.reply || 'Workflow plan ready, Boss.',
          proposedWorkflow: parsed.hasWorkflow ? parsed.proposedWorkflow : undefined,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        const { status, message } = getReadableErrorMessage(err);
        res.status(status).json({ error: message });
      }
    }
  );

  // 9:16 Reels & Shorts AI Script Director
  app.post('/api/reels/script', verifyGoogleBearer, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        topic?: string;
        format?: string;
        language?: string;
        durationSec?: number;
      };

      const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 600) : '';
      const format = typeof body.format === 'string' ? body.format.slice(0, 60) : 'Story Reels';
      const language = typeof body.language === 'string' ? body.language.slice(0, 40) : 'Bengali';
      const durationSec = Math.min(60, Math.max(12, Number(body.durationSec) || 24));
      const slideCount = Math.max(4, Math.min(7, Math.round(durationSec / 4)));

      if (!topic) {
        res.status(400).json({ error: 'Please enter a topic for your Reel.' });
        return;
      }

      const prompt = [
        `Reels Format: ${format}`,
        `Language: ${language}`,
        `Topic: ${topic}`,
        `Target Duration: ${durationSec} seconds across ${slideCount} crisp vertical scenes.`,
        'Create a high-retention vertical Reels/Shorts script with Hook, escalating scenes, clear twist or comparison points, and a strong End-Card CTA.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction:
          'You are the Reels Director inside Tahasin Server. Produce punchy, readable short-form vertical video scenes designed for 1080x1920 YouTube Shorts, Facebook Reels, Instagram Reels, and TikTok. Keep headings short (3-6 words) and subtitles punchy (1-2 lines).',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'SEO title for YouTube Shorts / Facebook Reels' },
              hook: { type: 'string', description: 'Scroll-stopping opening hook' },
              caption: { type: 'string', description: 'Short engaging post caption' },
              hashtags: {
                type: 'array',
                items: { type: 'string' },
                description: '6 to 8 relevant hashtags',
              },
              slides: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    badge: { type: 'string', description: 'Short scene label like Hook, Point 1, Twist, CTA' },
                    heading: { type: 'string', description: 'Big bold headline for the frame' },
                    subtitle: { type: 'string', description: 'Punchy subtitle line displayed on screen' },
                    durationSec: { type: 'number', description: 'Slide duration in seconds (3 to 6)' },
                  },
                  required: ['badge', 'heading', 'subtitle', 'durationSec'],
                },
              },
            },
            required: ['title', 'hook', 'caption', 'hashtags', 'slides'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      res.json(JSON.parse(raw));
    } catch (err) {
      const { status, message } = getReadableErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Social Media SEO & Automation Content Generator
  app.post('/api/agent/seo', verifyGoogleBearer, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        platform?: string;
        topic?: string;
        language?: string;
        mediaName?: string;
        audience?: string;
      };

      const platform = typeof body.platform === 'string' ? body.platform.slice(0, 40) : 'Facebook Page';
      const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 1000) : '';
      const language = typeof body.language === 'string' ? body.language.slice(0, 40) : 'Bengali';
      const mediaName = typeof body.mediaName === 'string' ? body.mediaName.slice(0, 200) : '';
      const audience = typeof body.audience === 'string' ? body.audience.slice(0, 200) : 'General audience';

      if (!topic) {
        res.status(400).json({ error: 'Please provide a topic or post idea.' });
        return;
      }

      const prompt = [
        `Platform: ${platform}`,
        `Language: ${language}`,
        `Topic / Idea: ${topic}`,
        mediaName ? `Attached Media File: ${mediaName}` : '',
        `Target Audience: ${audience}`,
        'Generate a complete high-retention SEO post package optimized for this platform.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction:
          'You are an expert social media growth and SEO strategist inside Tahasin Server. Return crisp, practical JSON tailored to the requested platform and language.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'High-CTR SEO title or headline' },
              hook: { type: 'string', description: 'Opening 3-second hook line' },
              caption: { type: 'string', description: 'Full engaging post body / description' },
              hashtags: {
                type: 'array',
                items: { type: 'string' },
                description: '6 to 10 relevant SEO hashtags',
              },
              bestTime: { type: 'string', description: 'Recommended publishing window' },
              seoTips: {
                type: 'array',
                items: { type: 'string' },
                description: '3 actionable platform SEO tips',
              },
            },
            required: ['title', 'hook', 'caption', 'hashtags', 'bestTime', 'seoTips'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (err) {
      const { status, message } = getReadableErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Gmail AI Briefing endpoint
  app.post(
    '/api/agent/summarize-email',
    verifyGoogleBearer,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          subject?: string;
          from?: string;
          content?: string;
        };

        const subject = typeof body.subject === 'string' ? body.subject.slice(0, 300) : '(No Subject)';
        const from = typeof body.from === 'string' ? body.from.slice(0, 200) : 'Unknown sender';
        const content = typeof body.content === 'string' ? body.content.slice(0, 6000) : '';

        if (!content.trim()) {
          res.status(400).json({ error: 'Email content is empty.' });
          return;
        }

        const interaction = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: `From: ${from}\nSubject: ${subject}\n\n${content}`,
          system_instruction:
            'You are Tahasin Server AI briefing Boss on an email. Summarize the key point in 2-3 bullet points and state if any reply or action is required. Address the user as Boss.',
          store: false,
        });

        res.json({ summary: interaction.output_text?.trim() || 'No summary generated.' });
      } catch (err) {
        const { status, message } = getReadableErrorMessage(err);
        res.status(status).json({ error: message });
      }
    }
  );

  // Secondary Vault Password Hashing (scrypt)
  app.post('/api/vault/hash', verifyGoogleBearer, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as { password?: string };
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 4 || password.length > 64) {
      res.status(400).json({ error: 'Vault password must be between 4 and 64 characters.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    res.json({ hash: `scrypt:${salt}:${derived}` });
  });

  // Secondary Vault Password Verification (timingSafeEqual)
  app.post('/api/vault/verify', verifyGoogleBearer, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as { password?: string; hash?: string };
    const password = typeof body.password === 'string' ? body.password : '';
    const hash = typeof body.hash === 'string' ? body.hash : '';

    if (!password || !hash.startsWith('scrypt:')) {
      res.json({ valid: false });
      return;
    }

    const parts = hash.split(':');
    if (parts.length !== 3) {
      res.json({ valid: false });
      return;
    }

    const [, salt, storedHex] = parts;
    if (!salt || !storedHex || storedHex.length !== 128) {
      res.json({ valid: false });
      return;
    }

    try {
      const derived = crypto.scryptSync(password, salt, 64);
      const storedBuf = Buffer.from(storedHex, 'hex');
      if (derived.length !== storedBuf.length) {
        res.json({ valid: false });
        return;
      }
      const valid = crypto.timingSafeEqual(derived, storedBuf);
      res.json({ valid });
    } catch {
      res.json({ valid: false });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');
  const rootAssetsDir = path.resolve(process.cwd(), 'assets');
  const publicAistudioDir = path.resolve(process.cwd(), 'public/assets/aistudio');

  if (fs.existsSync(publicAistudioDir)) {
    app.use('/assets/aistudio', express.static(publicAistudioDir));
  }
  if (fs.existsSync(rootAssetsDir)) {
    app.use('/assets', express.static(rootAssetsDir));
  }

  if (!isProd || !fs.existsSync(distDir)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tahsin Server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Tahsin Server:', err);
  process.exit(1);
});
