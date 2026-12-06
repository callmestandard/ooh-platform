'use client';

// Past board imports (migration 068): what was imported, when, how many boards
// were saved, and a download of the rows that were not saved, with reasons.
// Owners and their team admins see their company's imports; our team sees all.
// Renders nothing until there is at least one import (or if 068 isn't applied).
// An import can be undone for 7 days by whoever ran it, or by our team
// (migration 070): boards it added that nobody has used are deleted.
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type FailedRow = { row_no: number | null; name: string; city: string; reason: string };
type KeptBoard = { id: string; name: string; city: string | null; reason: string };
type Batch = {
  id: string;
  created_at: string;
  file_name: string | null;
  file_kind: string | null;
  source: string | null;
  owner_name: string | null;
  by_admin: boolean;
  status: string;
  total_rows: number;
  inserted: number;
  updated: number;
  failed: number;
  failed_rows: FailedRow[];
  created_by: string;
  rollback_deleted?: number | null;
  rollback_kept?: KeptBoard[] | null;
};

const UNDO_DAYS = 7;

const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  completed:   { label: 'All saved',    color: '#065F46', bg: '#ECFDF5' },
  partial:     { label: 'Some not saved', color: '#92400E', bg: '#FFFBEB' },
  failed:      { label: 'Nothing saved', color: '#991B1B', bg: '#FEF2F2' },
  cancelled:   { label: 'Cancelled',    color: '#475569', bg: '#F1F5F9' },
  rolled_back: { label: 'Undone',       color: '#475569', bg: '#F1F5F9' },
  in_progress: { label: 'In progress',  color: '#1E40AF', bg: '#EFF6FF' },
  interrupted: { label: 'Interrupted',  color: '#92400E', bg: '#FFFBEB' },
};

// An import still "in progress" after an hour was cut off (tab closed, connection lost).
function statusOf(b: Batch) {
  if (b.status === 'in_progress' && Date.now() - Date.parse(b.created_at) > 60 * 60 * 1000) return STATUS.interrupted;
  return STATUS[b.status] ?? STATUS.in_progress;
}

function downloadFailed(b: Batch) {
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Row,Name,City,Reason', ...b.failed_rows.map(r => [r.row_no ?? '', r.name, r.city, r.reason].map(cell).join(','))];
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `not-saved-${(b.file_name || 'import').replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-')}-${b.created_at.slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function canUndo(b: Batch, me: string | null, adminView: boolean) {
  if (!me || b.status === 'rolled_back' || b.inserted === 0) return false;
  if (b.created_by !== me && !adminView) return false;
  const age = Date.now() - Date.parse(b.created_at);
  if (age > UNDO_DAYS * 24 * 60 * 60 * 1000) return false;
  return !(b.status === 'in_progress' && age < 60 * 60 * 1000);
}

export default function ImportHistory({ refreshKey = 0, adminView = false }: { refreshKey?: number; adminView?: boolean }) {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [me, setMe] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [undoError, setUndoError] = useState<{ id: string; msg: string } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id ?? null));
  }, []);

  async function undo(b: Batch) {
    setUndoing(b.id); setUndoError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/import-boards', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ importBatchId: b.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setUndoError({ id: b.id, msg: body.error || 'Could not undo this import. Please try again.' });
      setConfirming(null);
      setReload(k => k + 1);
    } catch {
      setUndoError({ id: b.id, msg: 'Could not reach the server. Check your connection and try again.' });
    } finally {
      setUndoing(null);
    }
  }

  useEffect(() => {
    let live = true;
    const base = 'id, created_at, file_name, file_kind, source, owner_name, by_admin, status, total_rows, inserted, updated, failed, failed_rows, created_by';
    const load = (cols: string) => supabase.from('import_batches').select(cols).order('created_at', { ascending: false }).limit(30);
    (async () => {
      let { data, error } = await load(`${base}, rollback_deleted, rollback_kept`);
      // Before 070 is applied the undo columns don't exist yet; show the history without them.
      if (error) ({ data, error } = await load(base));
      if (live) setBatches(error ? [] : (data as unknown as Batch[]));
    })();
    return () => { live = false; };
  }, [refreshKey, reload]);

  if (!batches || batches.length === 0) return null;
  const shown = showAll ? batches : batches.slice(0, 5);

  return (
    <section data-import-history style={{ marginTop: 24, borderTop: '1px solid #E2E8F0', paddingTop: 18 }}>
      <h3 style={{ fontSize: '0.875rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Past imports</h3>
      <p style={{ fontSize: '0.75rem', color: '#64748B', margin: '0 0 12px' }}>
        Rows that weren&apos;t saved are kept here. Download them, fix them, and import that file again. Boards already saved are recognised and updated, not added twice.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {shown.map(b => {
          const s = statusOf(b);
          const when = new Date(b.created_at).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
          const who = adminView ? (b.source || b.owner_name || (b.by_admin ? 'Team import' : 'Owner import')) : '';
          return (
            <div key={b.id} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px', background: '#fff' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: '0.8125rem', fontWeight: 600, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {b.file_name || (b.file_kind === 'deck' ? 'Deck' : 'Spreadsheet')}
                </p>
                <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#64748B' }}>
                  {when}{who ? ` · ${who}` : ''}
                </p>
              </div>
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#334155' }}>
                {b.inserted} added{b.updated ? ` · ${b.updated} updated` : ''}{b.failed ? ` · ${b.failed} not saved` : ''}
              </p>
              <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: s.color, background: s.bg, borderRadius: 999, padding: '3px 9px' }}>{s.label}</span>
              {b.failed_rows?.length > 0 && (
                <button type="button" onClick={() => downloadFailed(b)}
                  style={{ fontSize: '0.75rem', fontWeight: 600, color: '#1B4F8A', background: 'none', border: '1px solid #BFDBFE', borderRadius: 8, padding: '5px 10px', cursor: 'pointer', fontFamily: 'inherit' }}>
                  Download rows not saved
                </button>
              )}
              {canUndo(b, me, adminView) && confirming !== b.id && (
                <button type="button" onClick={() => { setConfirming(b.id); setUndoError(null); }}
                  style={{ fontSize: '0.75rem', fontWeight: 600, color: '#991B1B', background: 'none', border: '1px solid #FECACA', borderRadius: 8, padding: '5px 10px', cursor: 'pointer', fontFamily: 'inherit' }}>
                  Undo import
                </button>
              )}
            </div>
            {confirming === b.id && (
              <div role="alertdialog" aria-label="Undo this import" style={{ marginTop: 10, background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '10px 12px' }}>
                <p style={{ margin: '0 0 8px', fontSize: '0.75rem', color: '#7F1D1D', lineHeight: 1.5 }}>
                  This deletes the {b.inserted} board{b.inserted === 1 ? '' : 's'} this import added. Boards a buyer has asked about, booked, or that are in a proposal or shared link are kept.
                  {b.updated ? ` The ${b.updated} board${b.updated === 1 ? '' : 's'} it updated stay as they are now.` : ''} This can&apos;t be reversed.
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" disabled={undoing === b.id} onClick={() => undo(b)}
                    style={{ fontSize: '0.75rem', fontWeight: 600, color: '#fff', background: '#B91C1C', border: 'none', borderRadius: 8, padding: '6px 12px', cursor: undoing === b.id ? 'wait' : 'pointer', fontFamily: 'inherit', opacity: undoing === b.id ? 0.7 : 1 }}>
                    {undoing === b.id ? 'Undoing…' : 'Yes, delete these boards'}
                  </button>
                  <button type="button" disabled={undoing === b.id} onClick={() => setConfirming(null)}
                    style={{ fontSize: '0.75rem', fontWeight: 600, color: '#334155', background: '#fff', border: '1px solid #CBD5E1', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontFamily: 'inherit' }}>
                    Keep them
                  </button>
                </div>
              </div>
            )}
            {undoError?.id === b.id && (
              <p role="alert" style={{ margin: '8px 0 0', fontSize: '0.75rem', color: '#991B1B' }}>{undoError.msg}</p>
            )}
            {b.status === 'rolled_back' && b.rollback_deleted != null && (
              <div style={{ marginTop: 8, fontSize: '0.75rem', color: '#475569' }}>
                <p style={{ margin: 0 }}>
                  {b.rollback_deleted} board{b.rollback_deleted === 1 ? '' : 's'} deleted{b.rollback_kept?.length ? `, ${b.rollback_kept.length} kept because they are in use:` : '.'}
                </p>
                {!!b.rollback_kept?.length && (
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                    {b.rollback_kept.slice(0, 20).map(k => (
                      <li key={k.id}>{k.name}{k.city ? `, ${k.city}` : ''}: {k.reason}</li>
                    ))}
                    {b.rollback_kept.length > 20 && <li>and {b.rollback_kept.length - 20} more</li>}
                  </ul>
                )}
              </div>
            )}
            </div>
          );
        })}
      </div>
      {batches.length > 5 && (
        <button type="button" onClick={() => setShowAll(v => !v)}
          style={{ marginTop: 8, fontSize: '0.75rem', color: '#64748B', background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>
          {showAll ? 'Show fewer' : `Show all ${batches.length}`}
        </button>
      )}
    </section>
  );
}
