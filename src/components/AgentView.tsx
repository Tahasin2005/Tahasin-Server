import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ExternalLink,
  Globe,
  Mic,
  MicOff,
  Play,
  Plus,
  Send,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { sendAgentMessage } from '../services/agentApi';
import { WorkspaceAuthError } from '../services/driveService';
import type {
  AgentChatMessage,
  ConfirmDialogState,
  DailyAgentTask,
} from '../types';

interface AgentViewProps {
  accessToken: string;
  workspaceContext: string;
  tasks: DailyAgentTask[];
  onSaveTask: (task: DailyAgentTask) => void;
  onDeleteTask: (taskId: string) => void;
  onAuthExpired: () => void;
  requestConfirm: (config: Omit<ConfirmDialogState, 'isOpen'>) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function AgentView({
  accessToken,
  workspaceContext,
  tasks,
  onSaveTask,
  onDeleteTask,
  onAuthExpired,
  requestConfirm,
}: AgentViewProps) {
  const [messages, setMessages] = useState<AgentChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'আসসালামু আলাইকুম Boss! আমি আপনার Tahasin Server AI Chief-of-Staff। বাংলা বা ইংরেজিতে টাইপ করুন অথবা মাইক্রোফোন চালু করে ভয়েস কমান্ড দিন — ড্রাইভ, জিমেইল, নোটস বা সোশ্যাল কনটেন্ট প্ল্যানিং সব কিছুতেই সাহায্য করতে প্রস্তুত।',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'>(
    'gemini-4-hydrogen'
  );
  const [useSearch, setUseSearch] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'bn-BD' | 'en-US'>('bn-BD');
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Daily routine task form
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPrompt, setTaskPrompt] = useState('');
  const [taskTime, setTaskTime] = useState('09:00');
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speakText = (text: string) => {
    if (!voiceOutputEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[*#`]/g, ''));
    utterance.lang = voiceLang;
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  };

  const toggleVoiceCapture = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setChatError('Voice capture requires a browser with Web Speech support (Chrome or Edge).');
      return;
    }

    setChatError(null);
    const recognition = new SpeechRec();
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      const spoken = event.results[0]?.[0]?.transcript?.trim();
      if (spoken) {
        setInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
    };
    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const submitPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || isSending) return;

    const userMsg: AgentChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      text: clean,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setChatError(null);
    setIsSending(true);

    try {
      const res = await sendAgentMessage(
        accessToken,
        nextHistory.map((m) => ({ role: m.role, text: m.text })),
        {
          model,
          useSearch,
          workspaceContext,
        }
      );

      const assistantMsg: AgentChatMessage = {
        id: `ai_${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        timestamp: res.timestamp,
        model: res.model,
        sources: res.sources,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      speakText(res.reply);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setChatError(err instanceof Error ? err.message : 'Failed to reach AI Agent.');
    } finally {
      setIsSending(false);
    }
  };

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitPrompt(input);
  };

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || !taskPrompt.trim()) return;
    const newTask: DailyAgentTask = {
      id: `task_${Date.now()}`,
      title: taskTitle.trim(),
      prompt: taskPrompt.trim(),
      scheduleTime: taskTime,
      enabled: true,
    };
    onSaveTask(newTask);
    setTaskTitle('');
    setTaskPrompt('');
  };

  const handleRunTask = async (task: DailyAgentTask) => {
    setRunningTaskId(task.id);
    setChatError(null);
    try {
      const res = await sendAgentMessage(
        accessToken,
        [{ role: 'user', text: `Run daily routine "${task.title}": ${task.prompt}` }],
        { model, useSearch, workspaceContext }
      );
      onSaveTask({
        ...task,
        lastRunAt: new Date().toISOString(),
        lastOutput: res.reply,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `routine_req_${Date.now()}`,
          role: 'user',
          text: `[Routine: ${task.title}] ${task.prompt}`,
          timestamp: new Date().toISOString(),
        },
        {
          id: `routine_res_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          timestamp: res.timestamp,
          model: res.model,
          sources: res.sources,
        },
      ]);
      speakText(res.reply);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setChatError(err instanceof Error ? err.message : 'Routine execution failed.');
    } finally {
      setRunningTaskId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Tahasin AI Agent &amp; Voice Assistant
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Personal voice-enabled chief-of-staff powered by server-side Gemini models with live
            workspace awareness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select AI Model"
            value={model}
            onChange={(e) =>
              setModel(e.target.value as 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite')
            }
            className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Balanced)</option>
            <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Fast)</option>
          </select>

          <button
            type="button"
            onClick={() => setUseSearch((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              useSearch
                ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                : 'border-slate-700 bg-[#111827] text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Web Search {useSearch ? 'On' : 'Off'}
          </button>

          <select
            aria-label="Voice Language"
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as 'bn-BD' | 'en-US')}
            className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="bn-BD">Voice: Bangla (BD)</option>
            <option value="en-US">Voice: English (US)</option>
          </select>

          <button
            type="button"
            onClick={() => setVoiceOutputEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              voiceOutputEnabled
                ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                : 'border-slate-700 bg-[#111827] text-slate-300 hover:bg-slate-800'
            }`}
          >
            {voiceOutputEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            Voice Reply
          </button>
        </div>
      </div>

      {chatError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {chatError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Conversation Console */}
        <section className="flex h-[600px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#111827] lg:col-span-8">
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                  <span>{msg.role === 'user' ? 'Boss' : 'Tahasin AI'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-sky-500 text-slate-950 font-medium'
                      : 'border border-slate-800 bg-[#0B0F17] text-slate-200'
                  }`}
                >
                  {msg.text}
                </div>
                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-3 text-xs">
                    {msg.sources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span className="max-w-[200px] truncate">{src.title || src.url}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {isSending && (
              <div className="text-xs text-slate-400">Tahasin AI is thinking...</div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <form
            onSubmit={handleChatSubmit}
            className="flex items-center gap-2 border-t border-slate-800 bg-[#0D131F] p-3"
          >
            <button
              type="button"
              onClick={toggleVoiceCapture}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                isListening
                  ? 'border-red-500 bg-red-500/20 text-red-300'
                  : 'border-slate-700 bg-[#111827] text-slate-300 hover:bg-slate-800'
              }`}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                isListening
                  ? 'Listening... speak now, Boss'
                  : 'Give a command in Bangla or English...'
              }
              className="flex-1 rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || isSending}
              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        </section>

        {/* Daily Agent Routines */}
        <aside className="flex flex-col rounded-xl border border-slate-800 bg-[#111827] p-5 lg:col-span-4">
          <h2 className="font-display text-base font-semibold text-white">Daily Agent Tasks</h2>
          <p className="mt-1 text-xs text-slate-400">
            Save daily directives and run them anytime with your live workspace context.
          </p>

          <form onSubmit={handleAddTask} className="mt-4 space-y-3 border-b border-slate-800 pb-5">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Routine title (e.g., Morning Facebook Post)"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <textarea
              rows={2}
              value={taskPrompt}
              onChange={(e) => setTaskPrompt(e.target.value)}
              placeholder="What should Tahsin AI prepare for this routine?"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={taskTime}
                onChange={(e) => setTaskTime(e.target.value)}
                aria-label="Preferred daily run time"
                className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
              >
                <Plus className="h-3.5 w-3.5 text-sky-400" />
                Save Routine
              </button>
            </div>
          </form>

          <div className="mt-4 flex-1 space-y-3 overflow-y-auto max-h-[340px]">
            {tasks.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No daily routines saved yet. Add your first task above.
              </p>
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className="border-b border-slate-800/80 pb-3 last:border-b-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-100">{task.title}</p>
                      <p className="mt-0.5 font-mono-tabular text-xs text-slate-500">
                        Daily · {task.scheduleTime}
                        {task.lastRunAt
                          ? ` · Last run ${new Date(task.lastRunAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRunTask(task)}
                        disabled={runningTaskId === task.id}
                        title="Run task now"
                        className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                      >
                        <Play className="h-3 w-3" />
                        {runningTaskId === task.id ? 'Running' : 'Run'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          requestConfirm({
                            title: 'Delete Daily Routine?',
                            description: `Remove "${task.title}" from your daily agent tasks?`,
                            confirmLabel: 'Delete',
                            variant: 'danger',
                            onConfirm: () => onDeleteTask(task.id),
                          })
                        }
                        title="Delete routine"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-400">{task.prompt}</p>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
