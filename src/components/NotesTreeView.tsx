import { useMemo, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pin,
  PinOff,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type { SyncStatus } from '../services/tahsinDb';
import type { ConfirmDialogState, NoteDocument, NoteFolder } from '../types';

interface NotesTreeViewProps {
  folders: NoteFolder[];
  notes: NoteDocument[];
  syncStatus: SyncStatus;
  onSaveFolder: (folder: NoteFolder) => void;
  onDeleteFolder: (folderId: string) => void;
  onSaveNote: (note: NoteDocument) => void;
  onDeleteNote: (noteId: string) => void;
  requestConfirm: (config: Omit<ConfirmDialogState, 'isOpen'>) => void;
}

export function NotesTreeView({
  folders,
  notes,
  syncStatus,
  onSaveFolder,
  onDeleteFolder,
  onSaveNote,
  onDeleteNote,
  requestConfirm,
}: NotesTreeViewProps) {
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(
    notes[0]?.id || null
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Inline folder creation form
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | null | undefined>(
    undefined
  );
  const [newFolderName, setNewFolderName] = useState('');

  const selectedNote = useMemo(() => {
    if (selectedNoteId) {
      const found = notes.find((n) => n.id === selectedNoteId);
      if (found) return found;
    }
    return notes[0] || null;
  }, [notes, selectedNoteId]);

  const [draftTitle, setDraftTitle] = useState<string>(selectedNote?.title || '');
  const [draftContent, setDraftContent] = useState<string>(selectedNote?.content || '');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(selectedNote?.id || null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  if (selectedNote && selectedNote.id !== editingNoteId) {
    setEditingNoteId(selectedNote.id);
    setDraftTitle(selectedNote.title);
    setDraftContent(selectedNote.content);
  }

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCreateFolderSubmit = () => {
    const clean = newFolderName.trim();
    if (!clean) return;
    const now = new Date().toISOString();
    const folder: NoteFolder = {
      id: `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      parentId: creatingFolderParent ?? null,
      createdAt: now,
      updatedAt: now,
    };
    onSaveFolder(folder);
    if (creatingFolderParent) {
      setExpandedFolders((prev) => ({ ...prev, [creatingFolderParent]: true }));
    }
    setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
    setNewFolderName('');
    setCreatingFolderParent(undefined);
  };

  const handleCreateNote = (folderId: string | null) => {
    const now = new Date().toISOString();
    const note: NoteDocument = {
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: 'Untitled Note',
      content: '',
      folderId,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    onSaveNote(note);
    if (folderId) {
      setExpandedFolders((prev) => ({ ...prev, [folderId]: true }));
    }
    setSelectedNoteId(note.id);
    setEditingNoteId(note.id);
    setDraftTitle(note.title);
    setDraftContent(note.content);
  };

  const handleSaveCurrentNote = () => {
    if (!selectedNote) return;
    const updated: NoteDocument = {
      ...selectedNote,
      title: draftTitle.trim() || 'Untitled Note',
      content: draftContent,
      updatedAt: new Date().toISOString(),
    };
    onSaveNote(updated);
    setSavedToast('Saved');
    setTimeout(() => setSavedToast(null), 1800);
  };

  const handleTogglePin = (note: NoteDocument) => {
    onSaveNote({
      ...note,
      pinned: !note.pinned,
      updatedAt: new Date().toISOString(),
    });
  };

  const getFolderBreadcrumb = (folderId: string | null): string => {
    if (!folderId) return 'Root';
    const parts: string[] = [];
    let current = folders.find((f) => f.id === folderId);
    let safety = 0;
    while (current && safety < 15) {
      parts.unshift(current.name);
      current = current.parentId ? folders.find((f) => f.id === current!.parentId) : undefined;
      safety++;
    }
    return parts.join(' / ') || 'Root';
  };

  const pinnedNotes = useMemo(
    () =>
      notes
        .filter((n) => n.pinned)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [notes]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [notes, searchQuery]);

  const renderFolderTree = (parentId: string | null, depth: number): ReactNode => {
    const childFolders = folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
    const childNotes = notes
      .filter((n) => n.folderId === parentId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return (
      <>
        {childFolders.map((folder) => {
          const isOpen = Boolean(expandedFolders[folder.id]);
          return (
            <div key={folder.id}>
              <div
                style={{ paddingLeft: `${depth * 14 + 8}px` }}
                className="group flex items-center justify-between gap-1 rounded-md py-1.5 pr-2 text-sm text-slate-300 transition-colors hover:bg-slate-800/60"
              >
                <button
                  type="button"
                  onClick={() => toggleFolder(folder.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  )}
                  {isOpen ? (
                    <FolderOpen className="h-4 w-4 shrink-0 text-sky-400" />
                  ) : (
                    <Folder className="h-4 w-4 shrink-0 text-sky-400/80" />
                  )}
                  <span className="truncate font-medium">{folder.name}</span>
                </button>

                <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingFolderParent(folder.id);
                      setNewFolderName('');
                      setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                    }}
                    title="New subfolder"
                    className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-white"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateNote(folder.id)}
                    title="New note inside folder"
                    className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-white"
                  >
                    <FilePlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      requestConfirm({
                        title: 'Delete Folder?',
                        description: `Delete "${folder.name}"? Notes inside will move to Root so nothing is lost unexpectedly.`,
                        confirmLabel: 'Delete Folder',
                        variant: 'danger',
                        onConfirm: () => onDeleteFolder(folder.id),
                      })
                    }
                    title="Delete folder"
                    className="rounded p-1 text-slate-400 hover:bg-red-500/20 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {isOpen && (
                <div>
                  {creatingFolderParent === folder.id && (
                    <div
                      style={{ paddingLeft: `${(depth + 1) * 14 + 12}px` }}
                      className="my-1 flex items-center gap-1.5 pr-2"
                    >
                      <input
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCreateFolderSubmit();
                          if (e.key === 'Escape') setCreatingFolderParent(undefined);
                        }}
                        autoFocus
                        placeholder="Subfolder name..."
                        className="w-full rounded border border-sky-500/60 bg-[#0B0F17] px-2 py-1 text-xs text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleCreateFolderSubmit}
                        className="rounded bg-sky-500 px-2 py-1 text-xs font-semibold text-slate-950"
                      >
                        Add
                      </button>
                    </div>
                  )}
                  {renderFolderTree(folder.id, depth + 1)}
                </div>
              )}
            </div>
          );
        })}

        {childNotes.map((note) => {
          const isSelected = selectedNote?.id === note.id;
          return (
            <button
              key={note.id}
              type="button"
              onClick={() => setSelectedNoteId(note.id)}
              style={{ paddingLeft: `${depth * 14 + 22}px` }}
              className={`flex w-full items-center justify-between gap-2 rounded-md py-1.5 pr-2 text-left text-sm transition-colors ${
                isSelected
                  ? 'bg-sky-500/15 text-sky-300 font-medium'
                  : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span className="truncate">{note.title}</span>
              </span>
              {note.pinned && <Pin className="h-3 w-3 shrink-0 text-amber-400" />}
            </button>
          );
        })}
      </>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Nested Folder Notes
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Code-editor file tree with unlimited nested folders, pinned top notes, and automatic
            Firebase sync ({syncStatus === 'synced' ? 'Firebase Cloud Synced' : 'Local Cache Active'}).
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setCreatingFolderParent(null);
              setNewFolderName('');
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-[#111827] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <FolderPlus className="h-4 w-4 text-sky-400" />
            New Root Folder
          </button>
          <button
            type="button"
            onClick={() => handleCreateNote(null)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            <FilePlus className="h-4 w-4" />
            New Note
          </button>
        </div>
      </div>

      {/* Pinned Notes Bar on Top */}
      {pinnedNotes.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs font-medium text-amber-400">Pinned Notes</p>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {pinnedNotes.map((note) => (
              <button
                key={note.id}
                type="button"
                onClick={() => setSelectedNoteId(note.id)}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  selectedNote?.id === note.id
                    ? 'border-sky-500/50 bg-sky-500/10'
                    : 'border-slate-800 bg-[#0B0F17] hover:border-slate-700'
                }`}
              >
                <p className="truncate text-sm font-medium text-slate-100">{note.title}</p>
                <p className="mt-1 truncate text-xs text-slate-400">
                  {getFolderBreadcrumb(note.folderId)}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* VS Code Explorer + Editor Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Explorer Pane */}
        <aside className="flex h-[580px] flex-col rounded-xl border border-slate-800 bg-[#111827] lg:col-span-4">
          <div className="border-b border-slate-800 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes..."
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {creatingFolderParent === null && (
              <div className="mb-2 flex items-center gap-1.5 px-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateFolderSubmit();
                    if (e.key === 'Escape') setCreatingFolderParent(undefined);
                  }}
                  autoFocus
                  placeholder="Root folder name..."
                  className="w-full rounded border border-sky-500/60 bg-[#0B0F17] px-2.5 py-1.5 text-xs text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCreateFolderSubmit}
                  className="rounded bg-sky-500 px-2.5 py-1.5 text-xs font-semibold text-slate-950"
                >
                  Add
                </button>
              </div>
            )}

            {filteredNotes ? (
              filteredNotes.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">No matching notes</p>
              ) : (
                <div className="space-y-1">
                  {filteredNotes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => setSelectedNoteId(note.id)}
                      className={`block w-full rounded-md px-3 py-2 text-left text-sm ${
                        selectedNote?.id === note.id
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'text-slate-300 hover:bg-slate-800/50'
                      }`}
                    >
                      <p className="truncate font-medium">{note.title}</p>
                      <p className="truncate text-xs text-slate-500">
                        {getFolderBreadcrumb(note.folderId)}
                      </p>
                    </button>
                  ))}
                </div>
              )
            ) : folders.length === 0 && notes.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <p className="text-sm text-slate-300">Your note explorer is empty</p>
                <p className="mt-1 text-xs text-slate-500">
                  Create a folder (like Projects, Personal, or Ideas) or start a new note.
                </p>
              </div>
            ) : (
              renderFolderTree(null, 0)
            )}
          </div>
        </aside>

        {/* Right Note Editor */}
        <section className="flex h-[580px] flex-col rounded-xl border border-slate-800 bg-[#111827] lg:col-span-8">
          {selectedNote ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
                <div className="min-w-0 text-xs text-slate-400">
                  <span>{getFolderBreadcrumb(selectedNote.folderId)}</span>{' '}
                  <span aria-hidden="true">/</span>{' '}
                  <span className="font-mono-tabular text-slate-500">
                    Updated {new Date(selectedNote.updatedAt).toLocaleString()}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {savedToast && (
                    <span className="text-xs font-medium text-emerald-400">{savedToast}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleTogglePin(selectedNote)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    {selectedNote.pinned ? (
                      <>
                        <PinOff className="h-3.5 w-3.5 text-amber-400" />
                        Unpin
                      </>
                    ) : (
                      <>
                        <Pin className="h-3.5 w-3.5 text-slate-400" />
                        Pin to Top
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveCurrentNote}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Note
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      requestConfirm({
                        title: 'Delete Note?',
                        description: `Permanently delete "${selectedNote.title}"?`,
                        confirmLabel: 'Delete Note',
                        variant: 'danger',
                        onConfirm: () => {
                          onDeleteNote(selectedNote.id);
                          setSelectedNoteId(null);
                        },
                      })
                    }
                    aria-label="Delete note"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-1 flex-col p-5">
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={handleSaveCurrentNote}
                  placeholder="Note title..."
                  className="bg-transparent font-display text-2xl font-bold text-white placeholder-slate-600 focus:outline-none"
                />
                <textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  onBlur={handleSaveCurrentNote}
                  placeholder="Write your notes, ideas, credentials checklist, or project plan here..."
                  className="mt-4 flex-1 resize-none bg-transparent text-sm leading-relaxed text-slate-200 placeholder-slate-600 focus:outline-none"
                />
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <p className="text-sm font-medium text-slate-300">No note selected</p>
              <p className="mt-1 text-xs text-slate-500">
                Create a note or pick one from your nested folder explorer on the left.
              </p>
              <button
                type="button"
                onClick={() => handleCreateNote(null)}
                className="mt-4 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Create First Note
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
