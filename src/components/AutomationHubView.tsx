import { useState, type FormEvent } from 'react';
import {
  Bot,
  CalendarClock,
  Check,
  Film,
  Plus,
  Power,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import { planAutomationWithAi } from '../services/agentApi';
import { WorkspaceAuthError } from '../services/driveService';
import { ReelsStudioView } from './ReelsStudioView';
import { SocialStudioView } from './SocialStudioView';
import type {
  AgentChatMessage,
  AutomationWorkflow,
  ConfirmDialogState,
  DriveFileItem,
  ReelsHandoffPayload,
  SocialAutomationItem,
} from '../types';

interface AutomationHubViewProps {
  accessToken: string;
  driveFiles: DriveFileItem[];
  automations: SocialAutomationItem[];
  workflows: AutomationWorkflow[];
  pendingHandoff: ReelsHandoffPayload | null;
  onConsumeHandoff: () => void;
  onDriveFileUploaded: (file: DriveFileItem) => void;
  onSendToSocial: (payload: ReelsHandoffPayload) => void;
  onSaveAutomation: (item: SocialAutomationItem) => Promise<void> | void;
  onDeleteAutomation: (itemId: string) => Promise<void> | void;
  onSaveWorkflow: (workflow: AutomationWorkflow) => Promise<void> | void;
  onDeleteWorkflow: (workflowId: string) => Promise<void> | void;
  onAuthExpired: () => void;
  requestConfirm: (config: Omit<ConfirmDialogState, 'isOpen'>) => void;
}

type AutomationTab = 'architect' | 'reels' | 'social';

interface ProposedWorkflow {
  name: string;
  description: string;
  platform: AutomationWorkflow['platform'];
  triggerSchedule: string;
  steps: string[];
}

export function AutomationHubView({
  accessToken,
  driveFiles,
  automations,
  workflows,
  pendingHandoff,
  onConsumeHandoff,
  onDriveFileUploaded,
  onSendToSocial,
  onSaveAutomation,
  onDeleteAutomation,
  onSaveWorkflow,
  onDeleteWorkflow,
  onAuthExpired,
  requestConfirm,
}: AutomationHubViewProps) {
  const [activeTab, setActiveTab] = useState<AutomationTab>(
    pendingHandoff ? 'social' : 'architect'
  );

  // Automation Architect Chatbot
  const [chatMessages, setChatMessages] = useState<AgentChatMessage[]>([
    {
      id: 'auto_welcome',
      role: 'assistant',
      text: 'স্বাগতম Boss! আমাকে বলুন আপনি কী ধরনের অটোমেশন বানাতে চান — যেমন প্রতিদিন ইউটিউবে রিলস/শর্টস আপলোড, ফেসবুক পেজ শিডিউলিং, বা ড্রাইভ থেকে ভিডিও পাবলিশিং। আমি সাথে সাথে আপনার জন্য সেভ করার উপযোগী Workflow তৈরি করে দেব।',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isPlanning, setIsPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [proposedWorkflow, setProposedWorkflow] = useState<ProposedWorkflow | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSendPlanPrompt = async (e: FormEvent) => {
    e.preventDefault();
    const clean = chatInput.trim();
    if (!clean || isPlanning) return;

    const userMsg: AgentChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');
    setPlanError(null);
    setSavedNotice(null);
    setIsPlanning(true);

    try {
      const res = await planAutomationWithAi(accessToken, {
        message: clean,
        history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        existingWorkflows: workflows.map((w) => `${w.name} (${w.platform})`),
      });

      setChatMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          timestamp: res.timestamp,
        },
      ]);
      if (res.proposedWorkflow) {
        setProposedWorkflow(res.proposedWorkflow);
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setPlanError(err instanceof Error ? err.message : 'Unable to plan automation.');
    } finally {
      setIsPlanning(false);
    }
  };

  const handleSaveProposedWorkflow = async () => {
    if (!proposedWorkflow) return;
    const now = new Date().toISOString();
    const created: AutomationWorkflow = {
      id: `wf_${Date.now()}`,
      name: proposedWorkflow.name,
      description: proposedWorkflow.description,
      platform: proposedWorkflow.platform,
      triggerSchedule: proposedWorkflow.triggerSchedule,
      steps: proposedWorkflow.steps,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    await onSaveWorkflow(created);
    setProposedWorkflow(null);
    setSavedNotice(`Saved automation workflow "${created.name}" to your cloud database.`);
  };

  return (
    <div className="space-y-6">
      {/* Unified Header + 3 Clean Sub-Tabs */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Automation, Reels Maker &amp; Social Hub
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Design workflows with the Automation Chatbot, produce videos in Reels Maker Studio, and
            publish or schedule across YouTube, Facebook, Instagram, TikTok, and X.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0A1020]/90 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('architect')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'architect'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            Automation Chatbot ({workflows.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reels')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'reels'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            Reels Maker Studio
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('social')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'social'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Share2 className="h-3.5 w-3.5" />
            Social &amp; YouTube Upload ({automations.length})
          </button>
        </div>
      </div>

      {/* TAB 1: AUTOMATION ARCHITECT CHATBOT + SAVED WORKFLOWS */}
      {activeTab === 'architect' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="glass-panel flex h-[560px] flex-col overflow-hidden rounded-xl lg:col-span-7">
            <div className="border-b border-white/[0.08] px-5 py-3.5">
              <h2 className="font-display text-sm font-semibold text-white">
                Automation Builder Chatbot
              </h2>
              <p className="text-xs text-slate-400">
                Describe any workflow in Bangla or English and save it in one click.
              </p>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-sky-500 text-slate-950 font-medium'
                        : 'border border-white/[0.08] bg-[#070B14]/80 text-slate-200'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}

              {proposedWorkflow && (
                <div className="rounded-xl border border-sky-400/40 bg-sky-500/10 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-sky-300">
                        Ready Workflow Blueprint · {proposedWorkflow.platform}
                      </p>
                      <h3 className="mt-0.5 font-display text-sm font-bold text-white">
                        {proposedWorkflow.name}
                      </h3>
                    </div>
                    <span className="font-mono-tabular text-xs text-slate-300">
                      {proposedWorkflow.triggerSchedule}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{proposedWorkflow.description}</p>
                  <ol className="list-decimal pl-4 space-y-1 text-xs text-slate-200">
                    {proposedWorkflow.steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                  <button
                    type="button"
                    onClick={handleSaveProposedWorkflow}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Save This Automation Workflow
                  </button>
                </div>
              )}

              {isPlanning && (
                <p className="text-xs text-slate-400">Designing automation workflow...</p>
              )}
              {planError && <p className="text-xs text-red-300">{planError}</p>}
              {savedNotice && (
                <p className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
                  <Check className="h-3.5 w-3.5" />
                  {savedNotice}
                </p>
              )}
            </div>

            <form
              onSubmit={handleSendPlanPrompt}
              className="flex items-center gap-2 border-t border-white/[0.08] bg-[#070B14]/80 p-3"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="e.g. প্রতিদিন রাত ৮টায় Reels Maker দিয়ে ভিডিও বানিয়ে YouTube-এ আপলোডের প্ল্যান বানাও..."
                className="flex-1 rounded-lg border border-white/10 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || isPlanning}
                className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Build
              </button>
            </form>
          </section>

          {/* Saved Workflows List */}
          <aside className="glass-panel rounded-xl p-5 lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Active Workflows ({workflows.length})
                </h2>
                <p className="text-xs text-slate-400">
                  Your saved automation pipelines synced to Firebase.
                </p>
              </div>
              <CalendarClock className="h-4 w-4 text-sky-400" />
            </div>

            {workflows.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm text-slate-300">No saved workflows yet</p>
                <p className="text-xs text-slate-400">
                  Chat with the Automation Builder on the left to generate your first YouTube,
                  Reels, or Social workflow.
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1">
                {workflows.map((wf) => (
                  <div
                    key={wf.id}
                    className="rounded-xl border border-white/[0.08] bg-[#070B14]/70 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">{wf.name}</p>
                        <p className="text-xs text-slate-400">
                          {wf.platform} · <span className="font-mono-tabular">{wf.triggerSchedule}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onSaveWorkflow({
                              ...wf,
                              enabled: !wf.enabled,
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          title={wf.enabled ? 'Disable workflow' : 'Enable workflow'}
                          className={`rounded-md px-2 py-1 text-xs font-medium inline-flex items-center gap-1 ${
                            wf.enabled
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          <Power className="h-3 w-3" />
                          {wf.enabled ? 'On' : 'Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            requestConfirm({
                              title: 'Delete Workflow?',
                              description: `Remove "${wf.name}"?`,
                              confirmLabel: 'Delete',
                              variant: 'danger',
                              onConfirm: () => onDeleteWorkflow(wf.id),
                            })
                          }
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {wf.steps.length > 0 && (
                      <ol className="list-decimal pl-4 space-y-0.5 text-xs text-slate-300">
                        {wf.steps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ol>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveTab('reels')}
                        className="text-xs font-medium text-sky-400 hover:text-sky-300"
                      >
                        Open Reels Maker
                      </button>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('social')}
                        className="text-xs font-medium text-sky-400 hover:text-sky-300"
                      >
                        Open Upload &amp; Queue
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* TAB 2: INTEGRATED REELS MAKER STUDIO */}
      {activeTab === 'reels' && (
        <ReelsStudioView
          accessToken={accessToken}
          onDriveFileUploaded={onDriveFileUploaded}
          onSendToSocial={(payload) => {
            onSendToSocial(payload);
            setActiveTab('social');
          }}
          onAuthExpired={onAuthExpired}
        />
      )}

      {/* TAB 3: SOCIAL CHANNELS, DIRECT YOUTUBE UPLOAD & POST QUEUE */}
      {activeTab === 'social' && (
        <SocialStudioView
          accessToken={accessToken}
          driveFiles={driveFiles}
          automations={automations}
          pendingHandoff={pendingHandoff}
          onConsumeHandoff={onConsumeHandoff}
          onSaveAutomation={onSaveAutomation}
          onDeleteAutomation={onDeleteAutomation}
          onAuthExpired={onAuthExpired}
          requestConfirm={requestConfirm}
        />
      )}
    </div>
  );
}
