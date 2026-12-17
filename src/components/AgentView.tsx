import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FolderCode,
  Globe,
  Layers,
  Mic,
  MicOff,
  Play,
  Plus,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildProjectWithAi,
  runParallelAgents,
  sendAgentMessage,
} from '../services/agentApi';
import { uploadTextFileToDrive, WorkspaceAuthError } from '../services/driveService';
import type {
  AgentChatMessage,
  ConfirmDialogState,
  ConnectedGoogleAccount,
  CustomAiPersona,
  DailyAgentTask,
  GeneratedProjectBundle,
  ParallelAgentLane,
  ParallelAgentResult,
  WorkspaceFile,
} from '../types';

interface AgentViewProps {
  accessToken: string;
  activeAccount: ConnectedGoogleAccount;
  workspaceContext: string;
  notesCount: number;
  tasks: DailyAgentTask[];
  personas: CustomAiPersona[];
  onSaveTask: (task: DailyAgentTask) => void;
  onDeleteTask: (taskId: string) => void;
  onSavePersona: (persona: CustomAiPersona) => void;
  onDeletePersona: (personaId: string) => void;
  onSaveWorkspaceFile: (file: WorkspaceFile) => Promise<void> | void;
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

const BUILTIN_PERSONAS: CustomAiPersona[] = [
  {
    id: 'builtin_jarvis',
    name: 'J.A.R.V.I.S. Chief-of-Staff',
    role: 'All-in-one personal assistant with live Notes, Drive & Gmail awareness',
    systemPrompt:
      'Act as Boss’s primary J.A.R.V.I.S. command assistant. Handle planning, memory lookup across Notes Tree, email triage, Drive organization, and social strategy with crisp precision.',
    preferredModel: 'gemini-4-hydrogen',
    createdAt: '',
  },
  {
    id: 'builtin_notes_memory',
    name: 'Notes Memory Detective',
    role: 'Deep search across all saved notes, dates, ideas & forgotten plans',
    systemPrompt:
      'Focus specifically on scanning Boss’s LIVE NOTES TREE MEMORY. Whenever Boss asks about anything they noted earlier or forgot, list every matching note with its exact Title, Folder, Date, and full relevant details clearly.',
    preferredModel: 'gemini-4-hydrogen',
    createdAt: '',
  },
  {
    id: 'builtin_creator_director',
    name: 'YouTube & Reels Strategist',
    role: 'Viral hooks, Bengali/English scripts, titles, SEO captions & upload plans',
    systemPrompt:
      'Act as an elite YouTube Shorts, Facebook Reels, and social growth director for Boss. Write scroll-stopping 3-second hooks, sharp Bengali/English scripts, high-CTR titles, and practical posting schedules.',
    preferredModel: 'gemini-4-hydrogen',
    createdAt: '',
  },
];

const BUILTIN_PARALLEL_LANES: ParallelAgentLane[] = [
  {
    id: 'lane_architect',
    name: 'Engine 1 · Gemini 4 Architect',
    model: 'gemini-4-hydrogen',
    instruction:
      'Provide a structured, deep architectural solution with clear step-by-step execution.',
  },
  {
    id: 'lane_fast',
    name: 'Engine 2 · Gemini 3.5 Flash Fast',
    model: 'gemini-3.5-flash-lite',
    instruction:
      'Give the fastest, most concise, immediately actionable answer with zero fluff.',
  },
  {
    id: 'lane_creative',
    name: 'Engine 3 · Gemini 4 Strategist',
    model: 'gemini-4-hydrogen',
    instruction:
      'Offer a creative, out-of-the-box high-impact angle with practical alternatives.',
  },
  {
    id: 'lane_critic',
    name: 'Engine 4 · Gemini 4 Reviewer',
    model: 'gemini-4-hydrogen',
    instruction:
      'Spot potential pitfalls, edge cases, and security or cost risks, then provide the safest path.',
  },
];

type AgentMode = 'chat' | 'parallel' | 'builder';

export function AgentView({
  accessToken,
  activeAccount,
  workspaceContext,
  notesCount,
  tasks,
  personas,
  onSaveTask,
  onDeleteTask,
  onSavePersona,
  onDeletePersona,
  onSaveWorkspaceFile,
  onAuthExpired,
  requestConfirm,
}: AgentViewProps) {
  const [mode, setMode] = useState<AgentMode>('chat');

  const allPersonas = [...BUILTIN_PERSONAS, ...personas];
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>(BUILTIN_PERSONAS[0].id);
  const activePersona =
    allPersonas.find((p) => p.id === selectedPersonaId) || BUILTIN_PERSONAS[0];

  const [showPersonaForm, setShowPersonaForm] = useState(false);
  const [personaName, setPersonaName] = useState('');
  const [personaRole, setPersonaRole] = useState('');
  const [personaPrompt, setPersonaPrompt] = useState('');
  const [personaModel, setPersonaModel] = useState<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'>(
    'gemini-4-hydrogen'
  );

  // Single Chat State
  const [messages, setMessages] = useState<AgentChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'আসসালামু আলাইকুম Boss! আমি আপনার Tahasin Server AI Command Hub। এখান থেকে আপনি সিঙ্গেল চ্যাট করতে পারবেন, একসাথে ৩-৪টা AI Engine দিয়ে প্যারালাল কাজ করাতে পারবেন, অথবা Project Builder দিয়ে পুরো ওয়েবসাইট ফোল্ডার তৈরি করে সরাসরি Google Drive-এ মুভ করতে পারবেন।',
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

  // Parallel Multi-AI Runner State
  const allParallelLanes: ParallelAgentLane[] = [
    ...BUILTIN_PARALLEL_LANES,
    ...personas.map((p) => ({
      id: p.id,
      name: `Custom · ${p.name}`,
      model: p.preferredModel,
      instruction: p.systemPrompt,
    })),
  ];
  const [checkedLaneIds, setCheckedLaneIds] = useState<string[]>([
    'lane_architect',
    'lane_fast',
    'lane_creative',
  ]);
  const [parallelPrompt, setParallelPrompt] = useState('');
  const [parallelResults, setParallelResults] = useState<ParallelAgentResult[]>([]);
  const [isRunningParallel, setIsRunningParallel] = useState(false);
  const [copiedLaneId, setCopiedLaneId] = useState<string | null>(null);

  // Project Folder Builder State
  const [projectFolderHint, setProjectFolderHint] = useState('');
  const [projectPrompt, setProjectPrompt] = useState('');
  const [generatedBundle, setGeneratedBundle] = useState<GeneratedProjectBundle | null>(null);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [isBuildingProject, setIsBuildingProject] = useState(false);
  const [isMovingProjectToDrive, setIsMovingProjectToDrive] = useState(false);
  const [builderNotice, setBuilderNotice] = useState<string | null>(null);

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

  const handleSelectPersona = (personaId: string) => {
    setSelectedPersonaId(personaId);
    const chosen = allPersonas.find((p) => p.id === personaId);
    if (chosen) setModel(chosen.preferredModel);
  };

  const handleCreatePersona = (e: FormEvent) => {
    e.preventDefault();
    if (!personaName.trim() || !personaPrompt.trim()) return;
    const created: CustomAiPersona = {
      id: `persona_${Date.now()}`,
      name: personaName.trim(),
      role: personaRole.trim() || 'Custom Specialist AI',
      systemPrompt: personaPrompt.trim(),
      preferredModel: personaModel,
      createdAt: new Date().toISOString(),
    };
    onSavePersona(created);
    setSelectedPersonaId(created.id);
    setModel(created.preferredModel);
    setPersonaName('');
    setPersonaRole('');
    setPersonaPrompt('');
    setShowPersonaForm(false);
  };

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
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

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
          personaInstruction: `${activePersona.name} (${activePersona.role}): ${activePersona.systemPrompt}`,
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

  const handleToggleLane = (laneId: string) => {
    setCheckedLaneIds((prev) =>
      prev.includes(laneId) ? prev.filter((id) => id !== laneId) : [...prev, laneId].slice(0, 5)
    );
  };

  const handleRunParallel = async (e: FormEvent) => {
    e.preventDefault();
    if (!parallelPrompt.trim() || checkedLaneIds.length === 0 || isRunningParallel) return;
    setIsRunningParallel(true);
    setChatError(null);
    setParallelResults([]);
    try {
      const selectedLanes = allParallelLanes.filter((l) => checkedLaneIds.includes(l.id));
      const res = await runParallelAgents(accessToken, {
        prompt: parallelPrompt.trim(),
        lanes: selectedLanes,
        workspaceContext,
        useSearch,
      });
      setParallelResults(res.results);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setChatError(err instanceof Error ? err.message : 'Parallel execution failed.');
    } finally {
      setIsRunningParallel(false);
    }
  };

  const handleBuildProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!projectPrompt.trim() || isBuildingProject) return;
    setIsBuildingProject(true);
    setChatError(null);
    setBuilderNotice(null);
    try {
      const bundle = await buildProjectWithAi(accessToken, {
        prompt: projectPrompt.trim(),
        folderName: projectFolderHint.trim() || undefined,
      });
      setGeneratedBundle(bundle);
      setSelectedFileIndex(0);

      // Save generated files into Firebase Workspace Staging automatically
      const now = new Date().toISOString();
      for (let i = 0; i < bundle.files.length; i += 1) {
        const f = bundle.files[i];
        await onSaveWorkspaceFile({
          id: `ws_${Date.now()}_${i}`,
          folderName: bundle.folderName,
          fileName: f.fileName,
          content: f.content,
          mimeType: f.mimeType || 'text/plain',
          sizeBytes: new Blob([f.content]).size,
          movedToDrive: false,
          createdAt: now,
          updatedAt: now,
        });
      }
      setBuilderNotice(
        `Created folder "${bundle.folderName}" with ${bundle.files.length} files in Firebase Staging. Click "Move Entire Folder to Google Drive" anytime.`
      );
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setChatError(err instanceof Error ? err.message : 'Project generation failed.');
    } finally {
      setIsBuildingProject(false);
    }
  };

  const handleMoveProjectBundleToDrive = async () => {
    if (!generatedBundle || isMovingProjectToDrive) return;
    setIsMovingProjectToDrive(true);
    setChatError(null);
    setBuilderNotice(null);
    try {
      for (const f of generatedBundle.files) {
        await uploadTextFileToDrive(
          activeAccount.accessToken,
          f.fileName,
          f.content,
          f.mimeType,
          generatedBundle.folderName
        );
      }
      setBuilderNotice(
        `Moved all ${generatedBundle.files.length} files to Google Drive (${activeAccount.email} → Tahasin Server / AI Projects / ${generatedBundle.folderName}).`
      );
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setChatError(err instanceof Error ? err.message : 'Failed to move folder to Google Drive.');
    } finally {
      setIsMovingProjectToDrive(false);
    }
  };

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || !taskPrompt.trim()) return;
    onSaveTask({
      id: `task_${Date.now()}`,
      title: taskTitle.trim(),
      prompt: taskPrompt.trim(),
      scheduleTime: taskTime,
      enabled: true,
    });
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
        {
          model,
          useSearch,
          workspaceContext,
          personaInstruction: `${activePersona.name} (${activePersona.role}): ${activePersona.systemPrompt}`,
        }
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
      {/* Header + Mode Switcher */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">AI Agent Command Hub</h1>
          <p className="mt-1 text-sm text-slate-400">
            Single voice assistant ({notesCount} Notes indexed), Multi-AI Parallel Runner, and
            Project Folder Builder with 1-click Google Drive export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0A1020]/90 p-1">
          {(
            [
              { id: 'chat', label: 'AI Chat & Memory', icon: Bot },
              { id: 'parallel', label: 'Multi-AI Parallel', icon: Layers },
              { id: 'builder', label: 'Project Builder', icon: FolderCode },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === tab.id
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {chatError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {chatError}
        </div>
      )}

      {/* MODE 1: SINGLE SPECIALIST CHAT & NOTES MEMORY */}
      {mode === 'chat' && (
        <div className="space-y-5">
          {/* Controls & Custom Persona Bar */}
          <section className="glass-panel rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select Specialist AI Persona"
                  value={activePersona.id}
                  onChange={(e) => handleSelectPersona(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-[#070B14] px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <optgroup label="Built-in Specialists">
                    {BUILTIN_PERSONAS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                  {personas.length > 0 && (
                    <optgroup label="Boss's Custom AI Agents">
                      {personas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                <select
                  aria-label="Select AI Model"
                  value={model}
                  onChange={(e) =>
                    setModel(e.target.value as 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite')
                  }
                  className="rounded-lg border border-slate-700 bg-[#070B14] px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                </select>

                <button
                  type="button"
                  onClick={() => setUseSearch((v) => !v)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    useSearch
                      ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  Search {useSearch ? 'On' : 'Off'}
                </button>

                <select
                  aria-label="Voice Language"
                  value={voiceLang}
                  onChange={(e) => setVoiceLang(e.target.value as 'bn-BD' | 'en-US')}
                  className="rounded-lg border border-slate-700 bg-[#070B14] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="bn-BD">Bangla</option>
                  <option value="en-US">English</option>
                </select>

                <button
                  type="button"
                  onClick={() => setVoiceOutputEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    voiceOutputEnabled
                      ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                      : 'border-white/10 bg-white/[0.03] text-slate-300'
                  }`}
                >
                  {voiceOutputEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  Voice
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPersonaId('builtin_notes_memory');
                    void submitPrompt(
                      'আমার Notes Tree-এ কী কী গুরুত্বপূর্ণ নোট সেভ করা আছে? তারিখসহ ছোট করে সামারি দাও।'
                    );
                  }}
                  disabled={isSending}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-white/[0.08]"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Notes Memory
                </button>
                <button
                  type="button"
                  onClick={() => setShowPersonaForm((v) => !v)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  {showPersonaForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5 text-sky-400" />}
                  {showPersonaForm ? 'Close' : 'Add Specialist'}
                </button>
                {!activePersona.id.startsWith('builtin_') && (
                  <button
                    type="button"
                    onClick={() =>
                      requestConfirm({
                        title: 'Delete Custom AI Specialist?',
                        description: `Remove "${activePersona.name}"?`,
                        confirmLabel: 'Delete',
                        variant: 'danger',
                        onConfirm: () => {
                          onDeletePersona(activePersona.id);
                          setSelectedPersonaId(BUILTIN_PERSONAS[0].id);
                        },
                      })
                    }
                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {showPersonaForm && (
              <form
                onSubmit={handleCreatePersona}
                className="grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-3 sm:grid-cols-12"
              >
                <input
                  type="text"
                  value={personaName}
                  onChange={(e) => setPersonaName(e.target.value)}
                  placeholder="Agent Name (e.g., Coding Mentor)"
                  required
                  className="rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 sm:col-span-4"
                />
                <input
                  type="text"
                  value={personaRole}
                  onChange={(e) => setPersonaRole(e.target.value)}
                  placeholder="Role summary"
                  className="rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 sm:col-span-5"
                />
                <select
                  value={personaModel}
                  onChange={(e) =>
                    setPersonaModel(e.target.value as 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite')
                  }
                  className="rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-xs text-slate-100 sm:col-span-3"
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                </select>
                <textarea
                  rows={2}
                  value={personaPrompt}
                  onChange={(e) => setPersonaPrompt(e.target.value)}
                  placeholder="Custom behavior instructions for this specialist..."
                  required
                  className="rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 sm:col-span-10"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 sm:col-span-2"
                >
                  Save AI
                </button>
              </form>
            )}
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Conversation Console */}
            <section className="glass-panel flex h-[560px] flex-col overflow-hidden rounded-xl lg:col-span-8">
              <div className="flex-1 space-y-5 overflow-y-auto p-5">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                      <span>{msg.role === 'user' ? 'Boss' : activePersona.name}</span>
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
                          : 'border border-white/[0.08] bg-[#070B14]/80 text-slate-200'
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
                  <div className="text-xs text-slate-400">{activePersona.name} is thinking...</div>
                )}
                <div ref={messagesEndRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitPrompt(input);
                }}
                className="flex items-center gap-2 border-t border-white/[0.08] bg-[#070B14]/80 p-3"
              >
                <button
                  type="button"
                  onClick={toggleVoiceCapture}
                  aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                    isListening
                      ? 'border-red-500 bg-red-500/20 text-red-300'
                      : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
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
                      : 'Ask about your notes, plans, emails, or give a command...'
                  }
                  className="flex-1 rounded-lg border border-white/10 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || isSending}
                  className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  Send
                </button>
              </form>
            </section>

            {/* Daily Agent Tasks */}
            <aside className="glass-panel flex flex-col rounded-xl p-5 lg:col-span-4">
              <h2 className="font-display text-base font-semibold text-white">Daily Agent Tasks</h2>
              <p className="mt-1 text-xs text-slate-400">
                Save repeating directives and execute them anytime.
              </p>

              <form onSubmit={handleAddTask} className="mt-4 space-y-3 border-b border-white/[0.08] pb-5">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Routine title"
                  className="w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500"
                />
                <textarea
                  rows={2}
                  value={taskPrompt}
                  onChange={(e) => setTaskPrompt(e.target.value)}
                  placeholder="Directive instructions..."
                  className="w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={taskTime}
                    onChange={(e) => setTaskTime(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-[#070B14] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100"
                  />
                  <button
                    type="submit"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    <Plus className="h-3.5 w-3.5 text-sky-400" />
                    Save
                  </button>
                </div>
              </form>

              <div className="mt-4 flex-1 space-y-3 overflow-y-auto max-h-[300px]">
                {tasks.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No daily routines yet.</p>
                ) : (
                  tasks.map((task) => (
                    <div key={task.id} className="border-b border-white/[0.06] pb-3 last:border-b-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-100">{task.title}</p>
                          <p className="mt-0.5 font-mono-tabular text-xs text-slate-500">
                            Daily · {task.scheduleTime}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleRunTask(task)}
                            disabled={runningTaskId === task.id}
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
                                description: `Remove "${task.title}"?`,
                                confirmLabel: 'Delete',
                                variant: 'danger',
                                onConfirm: () => onDeleteTask(task.id),
                              })
                            }
                            className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-400">{task.prompt}</p>
                    </div>
                  ))
                )}
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* MODE 2: MULTI-AI PARALLEL RUNNER */}
      {mode === 'parallel' && (
        <div className="space-y-5">
          <section className="glass-panel rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Select AI Engines to Run Simultaneously (1 to 5 Lanes)
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Check 1 single engine or check 3–5 engines together. One prompt runs across all
                checked AI lanes in parallel using secure server-side Gemini routing.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {allParallelLanes.map((lane) => {
                const checked = checkedLaneIds.includes(lane.id);
                return (
                  <label
                    key={lane.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${
                      checked
                        ? 'border-sky-400/60 bg-sky-500/15 text-white'
                        : 'border-white/10 bg-[#070B14]/60 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleLane(lane.id)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-sky-400"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{lane.name}</p>
                      <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-400">
                        {lane.model}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <form onSubmit={handleRunParallel} className="space-y-3">
              <textarea
                rows={3}
                value={parallelPrompt}
                onChange={(e) => setParallelPrompt(e.target.value)}
                placeholder="Give one order to all checked AI engines (in Bangla or English)..."
                required
                className="w-full rounded-xl border border-white/10 bg-[#070B14]/90 p-3.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-400">
                  Selected: <span className="font-mono-tabular text-sky-300">{checkedLaneIds.length}</span>{' '}
                  AI {checkedLaneIds.length === 1 ? 'engine' : 'engines'}
                </span>
                <button
                  type="submit"
                  disabled={isRunningParallel || checkedLaneIds.length === 0 || !parallelPrompt.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  <Layers className="h-4 w-4" />
                  {isRunningParallel
                    ? `Running ${checkedLaneIds.length} AIs in parallel...`
                    : `Run ${checkedLaneIds.length} Selected AI${checkedLaneIds.length > 1 ? 's' : ''}`}
                </button>
              </div>
            </form>
          </section>

          {parallelResults.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {parallelResults.map((res) => (
                <article key={res.laneId} className="glass-panel rounded-xl p-5 flex flex-col">
                  <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-sm font-semibold text-white">
                        {res.name}
                      </h3>
                      <p className="font-mono-tabular text-[11px] text-slate-400">
                        {res.model} · {(res.durationMs / 1000).toFixed(1)}s
                      </p>
                    </div>
                    {res.reply && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(res.reply);
                          setCopiedLaneId(res.laneId);
                          setTimeout(() => setCopiedLaneId(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/[0.08]"
                      >
                        {copiedLaneId === res.laneId ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <div className="mt-3 max-h-[340px] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                    {res.error ? (
                      <span className="text-red-300">{res.error}</span>
                    ) : (
                      res.reply
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODE 3: AI PROJECT FOLDER BUILDER -> FIREBASE STAGING -> MOVE TO GOOGLE DRIVE */}
      {mode === 'builder' && (
        <div className="space-y-5">
          <section className="glass-panel rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                AI Website &amp; Folder Structure Builder
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Tell the AI what folder &amp; website files to create. Files are stored directly in
                Firebase Staging so you can inspect them and move the entire folder to Google Drive
                in one click.
              </p>
            </div>

            <form onSubmit={handleBuildProject} className="space-y-3">
              <input
                type="text"
                value={projectFolderHint}
                onChange={(e) => setProjectFolderHint(e.target.value)}
                placeholder="Folder name (optional, e.g., Tahasin_Portfolio_Site)"
                className="w-full rounded-lg border border-white/10 bg-[#070B14]/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <textarea
                rows={3}
                value={projectPrompt}
                onChange={(e) => setProjectPrompt(e.target.value)}
                placeholder="Describe the website or folder structure you want AI to build (e.g., একটা আধুনিক পোর্টফোলিও ওয়েবসাইট বানাও index.html, styles.css, app.js দিয়ে)..."
                required
                className="w-full rounded-xl border border-white/10 bg-[#070B14]/90 p-3.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isBuildingProject || !projectPrompt.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                <Code2 className="h-4 w-4" />
                {isBuildingProject ? 'Generating Folder & Files...' : 'Generate Folder & Save to Firebase'}
              </button>
            </form>

            {builderNotice && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                {builderNotice}
              </div>
            )}
          </section>

          {generatedBundle && (
            <section className="glass-panel rounded-xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    {generatedBundle.folderName}
                  </h3>
                  <p className="text-xs text-slate-400">{generatedBundle.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={handleMoveProjectBundleToDrive}
                  disabled={isMovingProjectToDrive}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  {isMovingProjectToDrive
                    ? 'Uploading to Drive...'
                    : `Move Entire Folder to Drive (${activeAccount.email})`}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12">
                <div className="border-b border-white/[0.08] p-3 md:col-span-3 md:border-b-0 md:border-r space-y-1">
                  {generatedBundle.files.map((f, idx) => (
                    <button
                      key={f.fileName}
                      type="button"
                      onClick={() => setSelectedFileIndex(idx)}
                      className={`block w-full truncate rounded-lg px-3 py-2 text-left font-mono-tabular text-xs transition-colors ${
                        selectedFileIndex === idx
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'text-slate-300 hover:bg-white/[0.05]'
                      }`}
                    >
                      {f.fileName}
                    </button>
                  ))}
                </div>
                <div className="p-4 md:col-span-9 bg-[#070B14]/85 overflow-x-auto max-h-[420px]">
                  <pre className="font-mono-tabular text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                    {generatedBundle.files[selectedFileIndex]?.content || ''}
                  </pre>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
