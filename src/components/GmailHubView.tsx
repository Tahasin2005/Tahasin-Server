import { useState, type FormEvent } from 'react';
import {
  Mail,
  PenSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { summarizeEmailWithAi } from '../services/agentApi';
import { WorkspaceAuthError } from '../services/driveService';
import { markGmailRead, sendGmailMessage } from '../services/gmailService';
import type {
  ConfirmDialogState,
  ConnectedGoogleAccount,
  GmailMessageSummary,
} from '../types';

interface GmailHubViewProps {
  activeAccount: ConnectedGoogleAccount;
  accounts: ConnectedGoogleAccount[];
  onSwitchAccount: (email: string) => void;
  onAddAccount: () => void;
  messages: GmailMessageSummary[];
  isLoading: boolean;
  error: string | null;
  onRefresh: (query?: string) => void;
  onMessageRead: (messageId: string) => void;
  onAuthExpired: () => void;
  requestConfirm: (config: Omit<ConfirmDialogState, 'isOpen'>) => void;
}

export function GmailHubView({
  activeAccount,
  accounts,
  onSwitchAccount,
  onAddAccount,
  messages,
  isLoading,
  error,
  onRefresh,
  onMessageRead,
  onAuthExpired,
  requestConfirm,
}: GmailHubViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [aiBriefing, setAiBriefing] = useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);

  // Compose modal state
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const selectedMessage =
    messages.find((m) => m.id === selectedId) || (messages.length > 0 ? messages[0] : null);

  const handleSelectMessage = async (msg: GmailMessageSummary) => {
    setSelectedId(msg.id);
    setAiBriefing(null);
    if (msg.isUnread) {
      try {
        await markGmailRead(activeAccount.accessToken, msg.id);
        onMessageRead(msg.id);
      } catch {
        // Non-blocking read state update
      }
    }
  };

  const handleSummarize = async () => {
    if (!selectedMessage) return;
    setIsSummarizing(true);
    setStatusError(null);
    try {
      const res = await summarizeEmailWithAi(activeAccount.accessToken, {
        subject: selectedMessage.subject,
        from: selectedMessage.from,
        content: selectedMessage.bodyText || selectedMessage.snippet,
      });
      setAiBriefing(res.summary);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onAuthExpired();
        return;
      }
      setStatusError(err instanceof Error ? err.message : 'Unable to summarize email.');
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleSendSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!toEmail.trim() || !subject.trim() || !body.trim()) {
      setStatusError('Recipient, subject, and message body are required.');
      return;
    }

    requestConfirm({
      title: 'Send Email via Gmail?',
      description: `Send "${subject.trim()}" from ${activeAccount.email} to ${toEmail.trim()}?`,
      confirmLabel: 'Send Email',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await sendGmailMessage(
            activeAccount.accessToken,
            toEmail.trim(),
            subject.trim(),
            body.trim()
          );
          setIsComposeOpen(false);
          setToEmail('');
          setSubject('');
          setBody('');
          setStatusError(null);
          setStatusMessage(`Email sent to ${toEmail.trim()}.`);
          onRefresh(searchQuery);
        } catch (err) {
          if (err instanceof WorkspaceAuthError) {
            onAuthExpired();
            return;
          }
          setStatusError(err instanceof Error ? err.message : 'Failed to send email.');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Multi-Account Gmail Hub</h1>
          <p className="mt-1 text-sm text-slate-400">
            Switch between connected Gmail accounts, inspect messages, get AI briefings, and send
            replies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select Gmail account"
            value={activeAccount.email}
            onChange={(e) => {
              setSelectedId(null);
              setAiBriefing(null);
              onSwitchAccount(e.target.value);
            }}
            className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            {accounts.map((acc) => (
              <option key={acc.email} value={acc.email}>
                {acc.email}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onAddAccount}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#111827] px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
          >
            <Plus className="h-4 w-4 text-sky-400" />
            Add Account
          </button>

          <button
            type="button"
            onClick={() => setIsComposeOpen(true)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
          >
            <PenSquare className="h-4 w-4" />
            Compose
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {statusMessage}
        </div>
      )}
      {(statusError || error) && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {statusError || error}
        </div>
      )}

      {/* Search Bar */}
      <div className="flex items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRefresh(searchQuery);
          }}
          className="relative flex-1"
        >
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Gmail messages (e.g., from:google or invoice)..."
            className="w-full rounded-lg border border-slate-800 bg-[#111827] py-2.5 pl-10 pr-4 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </form>
        <button
          type="button"
          onClick={() => onRefresh(searchQuery)}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-800 bg-[#111827] px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Split Inbox & Reader */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#111827] lg:col-span-5">
          <div className="border-b border-slate-800 px-4 py-3 text-xs font-medium text-slate-400">
            Inbox · {messages.length} loaded
          </div>
          {isLoading && messages.length === 0 ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-800/70" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Mail className="mx-auto h-7 w-7 text-slate-600" />
              <p className="mt-3 text-sm text-slate-300">No Gmail messages found</p>
              <p className="mt-1 text-xs text-slate-500">
                Try clearing your search query or switching Gmail accounts.
              </p>
            </div>
          ) : (
            <div className="max-h-[580px] divide-y divide-slate-800/70 overflow-y-auto">
              {messages.map((msg) => {
                const isSelected = selectedMessage?.id === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => handleSelectMessage(msg)}
                    className={`block w-full px-4 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-slate-800/80' : 'hover:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-xs ${
                          msg.isUnread
                            ? 'font-semibold text-white'
                            : 'font-medium text-slate-400'
                        }`}
                      >
                        {msg.from}
                      </span>
                      {msg.isUnread && (
                        <span className="shrink-0 text-[11px] font-medium text-sky-400">
                          Unread
                        </span>
                      )}
                    </div>
                    <p
                      className={`mt-1 truncate text-sm ${
                        msg.isUnread ? 'font-semibold text-slate-100' : 'text-slate-300'
                      }`}
                    >
                      {msg.subject}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500">{msg.snippet}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Message Reader */}
        <div className="flex flex-col rounded-xl border border-slate-800 bg-[#111827] lg:col-span-7 min-h-[420px]">
          {selectedMessage ? (
            <>
              <div className="border-b border-slate-800 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-semibold text-white">
                      {selectedMessage.subject}
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      From: <span className="text-slate-200">{selectedMessage.from}</span>
                    </p>
                    {selectedMessage.date && (
                      <p className="mt-0.5 font-mono-tabular text-xs text-slate-500">
                        {selectedMessage.date}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleSummarize}
                    disabled={isSummarizing}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 transition-colors hover:bg-sky-500/20 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {isSummarizing ? 'Analyzing...' : 'Brief Me (AI)'}
                  </button>
                </div>

                {aiBriefing && (
                  <div className="mt-4 rounded-lg border border-sky-500/25 bg-[#0B0F17] p-4">
                    <p className="text-xs font-semibold text-sky-400">Tahasin AI Briefing</p>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                      {aiBriefing}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-5">
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-300">
                  {selectedMessage.bodyText || selectedMessage.snippet}
                </pre>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-10 text-sm text-slate-500">
              Select an email from your inbox to read it here.
            </div>
          )}
        </div>
      </div>

      {/* Compose Email Modal */}
      {isComposeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#111827] p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">Compose Email</h3>
                <p className="text-xs text-slate-400">Sending from {activeAccount.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsComposeOpen(false)}
                aria-label="Close compose dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSendSubmit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="gmail-to" className="block text-xs font-medium text-slate-300">
                  To
                </label>
                <input
                  id="gmail-to"
                  type="email"
                  required
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="recipient@example.com"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="gmail-subject" className="block text-xs font-medium text-slate-300">
                  Subject
                </label>
                <input
                  id="gmail-subject"
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject line"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="gmail-body" className="block text-xs font-medium text-slate-300">
                  Message
                </label>
                <textarea
                  id="gmail-body"
                  rows={6}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your email..."
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setIsComposeOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
                >
                  <Send className="h-4 w-4" />
                  Review &amp; Send
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
