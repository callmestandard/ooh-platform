'use client';

import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useEffect, useState } from 'react';
import { useDashboardRole } from '@/components/layout/DashboardLayout';
import { boardFormatLabel } from '@/lib/board-formats';
import {
  listOwnerRequests, fetchOwnerMatchingBoards, fetchOwnResponses, submitOwnerResponses,
  type AvailabilityRequest, type AvailabilityRecipient, type OwnerBoard,
} from '@/lib/availability-requests';

type Item = { request: AvailabilityRequest; recipient: AvailabilityRecipient };
type Answer = { available: boolean | null; rate: string; note: string; from: string; to: string; conditions: string; accepted: boolean };

const naira = (n: number) => '₦' + Math.round(n).toLocaleString('en-NG');
const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const input: React.CSSProperties = {
  boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8,
  border: '1px solid #E2E8F0', fontSize: '0.8125rem', color: '#0F172A', background: '#fff', fontFamily: 'inherit', outline: 'none',
};
const label: React.CSSProperties = { fontSize: '0.6875rem', fontWeight: 600, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4, display: 'block' };
const card: React.CSSProperties = { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: 20 };

export default function OwnerAvailabilityRequestsPage() {
  const role = useDashboardRole();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [boards, setBoards] = useState<OwnerBoard[]>([]);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [existingBooking, setExistingBooking] = useState<Record<string, string>>({});
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const { items, error } = await listOwnerRequests();
    setItems(items);
    setError(error);
    setLoading(false);
  }

  useEffect(() => {
    if (role !== 'owner' && role !== 'marketer') return;
    (async () => { await refresh(); })();
  }, [role]);

  async function openRequest(item: Item) {
    setOpenId(item.request.id);
    setDetailLoading(true);
    setNotice(null);
    const [matching, existing, prices] = await Promise.all([
      fetchOwnerMatchingBoards(item.request), fetchOwnResponses(item.request.id),
      // 061: the owner's price is kept privately (the buyer gets our quotation).
      supabase.from('request_owner_prices').select('board_id, owner_net_monthly').eq('request_id', item.request.id).order('recorded_at', { ascending: false }),
    ]);
    const priceOf: Record<string, number> = {};
    for (const x of (prices.data ?? []) as { board_id: string | null; owner_net_monthly: number }[]) if (x.board_id && !(x.board_id in priceOf)) priceOf[x.board_id] = Number(x.owner_net_monthly);
    const next: Record<string, Answer> = {};
    matching.forEach(b => {
      const e = existing.find(x => x.board_id === b.id);
      const rate = priceOf[b.id] ?? e?.quoted_rate ?? null;
      next[b.id] = e
        ? { available: e.available, rate: rate ? String(rate) : '', note: e.note ?? '', from: e.available_from ?? '', to: e.available_to ?? '', conditions: e.conditions ?? '', accepted: !!e.accepted_booking_id }
        : { available: null, rate: '', note: '', from: '', to: '', conditions: '', accepted: false };
    });
    setBoards(matching);
    setAnswers(next);
    setExistingBooking(Object.fromEntries(existing.filter(x => x.accepted_booking_id).map(x => [x.board_id, x.accepted_booking_id as string])));
    setDetailLoading(false);
  }

  const set = (id: string, patch: Partial<Answer>) => setAnswers(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const answered = boards.filter(b => answers[b.id]?.available !== null);

  async function handleSubmit(item: Item) {
    const badPeriod = answered.find(b => answers[b.id].available && answers[b.id].from && answers[b.id].to && answers[b.id].from > answers[b.id].to);
    if (badPeriod) { setError(`${badPeriod.name}: the "available from" date is after the "available to" date.`); return; }
    setSaving(true);
    setError(null);
    const { error } = await submitOwnerResponses(item.request, answered.map(b => ({
      boardId: b.id, available: answers[b.id].available!, quotedRate: Number(answers[b.id].rate) > 0 ? Number(answers[b.id].rate) : null, note: answers[b.id].note,
      availableFrom: answers[b.id].from, availableTo: answers[b.id].to, conditions: answers[b.id].conditions,
    })));
    setSaving(false);
    if (error) { setError('Could not send your reply — ' + error); return; }
    setNotice(item.request.board_id ? 'Reply saved. We tell the buyer whether the board is available and send them our quotation.' : 'Reply sent to the agency.');
    await refresh();
  }

  if (role !== 'owner' && role !== 'marketer') {
    return <div style={{ padding: 32, color: '#64748B', fontSize: '0.875rem' }}>Availability requests are answered from board owner accounts.</div>;
  }

  return (
    <div style={{ maxWidth: 940, margin: '0 auto', padding: '8px 0 48px', fontFamily: 'inherit' }}>
      <h1 style={{ fontSize: '1.375rem', fontWeight: 800, color: '#0F172A', margin: '0 0 4px', letterSpacing: '-0.02em' }}>Requests</h1>
      <p style={{ fontSize: '0.875rem', color: '#64748B', margin: '0 0 20px', maxWidth: 660 }}>
        Buyers asking whether your boards are free for their dates. Answer once per board. The buyer sees whether the board is available; your price is seen only by the OOH Platform team, who send the buyer a quotation.
      </p>

      {error && <div style={{ ...card, borderColor: '#FECACA', background: '#FEF2F2', color: '#B91C1C', fontSize: '0.8125rem', marginBottom: 16 }}>{error}</div>}

      <div style={card}>
        {loading ? (
          <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>Loading…</p>
        ) : items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '20px 8px' }}>
            <p style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#0F172A', margin: '0 0 6px' }}>No requests yet</p>
            <p style={{ fontSize: '0.8125rem', color: '#475569', margin: '0 auto 14px', maxWidth: 440, lineHeight: 1.5 }}>
              Buyers find your boards on the marketplace and ask about them here. The more of your boards are listed, the more requests you get.
            </p>
            <Link href="/dashboard/owner/add-boards" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 18px', borderRadius: 10, background: '#1B4F8A', color: '#fff', fontSize: '0.875rem', fontWeight: 700, textDecoration: 'none' }}>
              Add boards
            </Link>
          </div>
        ) : items.map(item => {
          const r = item.request;
          const isOpen = openId === r.id;
          const closed = r.status === 'closed';
          return (
            <div key={r.id} data-request={r.id} style={{ borderTop: '1px solid #F1F5F9', padding: '12px 0' }}>
              {/* Wraps on phones: details on top, status and Reply underneath. */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px 12px', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <p style={{ fontSize: '0.875rem', fontWeight: 700, color: '#0F172A', margin: 0 }}>
                    {r.title}
                    {r.board_id && <span style={{ marginLeft: 8, fontSize: '0.625rem', fontWeight: 700, color: '#1B4F8A', background: '#EFF6FF', padding: '2px 7px', borderRadius: 999, verticalAlign: 'middle' }}>This board</span>}
                  </p>
                  <p style={{ fontSize: '0.75rem', color: '#64748B', margin: '2px 0 0' }}>
                    {r.agency_name ?? 'A buyer'}
                    {r.board_id ? '' : ` · ${r.cities.join(', ')} · ${r.formats.length ? [...new Set(r.formats.map(boardFormatLabel))].join(', ') : 'Any format'}`}
                    {' · '}{fmtDate(r.start_date)} → {fmtDate(r.end_date)}
                    {r.budget ? ` · budget ${naira(r.budget)}` : ''}
                    {r.sites_needed ? ` · ${r.sites_needed} site${r.sites_needed > 1 ? 's' : ''} needed` : ''}
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
                <span style={{ fontSize: '0.6875rem', fontWeight: 700, padding: '3px 9px', borderRadius: 999, flexShrink: 0, background: closed ? '#F1F5F9' : item.recipient.responded_at ? '#D1FAE5' : '#FEF3C7', color: closed ? '#64748B' : item.recipient.responded_at ? '#065F46' : '#92400E' }}>
                  {closed ? 'Closed' : item.recipient.responded_at ? 'Replied' : 'Awaiting your reply'}
                </span>
                <button onClick={() => (isOpen ? setOpenId(null) : openRequest(item))} style={{ minHeight: 36, padding: '6px 14px', borderRadius: 8, border: '1px solid #E2E8F0', background: '#fff', color: '#7C3AED', cursor: 'pointer', fontSize: '0.8125rem', fontWeight: 600, fontFamily: 'inherit' }}>
                  {isOpen ? 'Hide' : item.recipient.responded_at ? 'View / edit reply' : 'Reply'}
                </button>
                </div>
              </div>

              {isOpen && (
                <div style={{ marginTop: 12, padding: 14, background: '#F8FAFC', borderRadius: 10 }}>
                  {r.notes && <p style={{ fontSize: '0.8125rem', color: '#334155', margin: '0 0 8px' }}><strong>{r.board_id ? 'Campaign requirement:' : 'Note from the agency:'}</strong> {r.notes}</p>}
                  {r.extra_requirements && <p style={{ fontSize: '0.8125rem', color: '#334155', margin: '0 0 8px' }}><strong>Additional requirements:</strong> {r.extra_requirements}</p>}
                  {r.board_id && <p style={{ fontSize: '0.75rem', color: '#64748B', margin: '0 0 12px' }}>Reply <strong>Available — send quote</strong> with your monthly price, or <strong>Not available</strong>. If you can only offer part of the buyer&rsquo;s dates, set the period you can offer. The buyer sees whether it is available; your price goes only to our team.</p>}
                  {detailLoading ? <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>Loading your boards…</p> : boards.length === 0 ? (
                    <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: 0 }}>None of your boards match this request any more.</p>
                  ) : (
                    <>
                      <span style={label}>Your matching boards</span>
                      {boards.map(b => {
                        const a = answers[b.id];
                        const locked = closed || a.accepted;
                        return (
                          <div key={b.id} data-board={b.id} style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                              <div style={{ flex: 1, minWidth: 180 }}>
                                <p style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#0F172A', margin: 0 }}>{b.name}</p>
                                <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '2px 0 0' }}>{b.city} · {boardFormatLabel(b.format)}{b.asking_rate ? ` · your asking rate ${naira(b.asking_rate)}/mo` : ''}</p>
                              </div>
                              {([[true, r.board_id ? 'Available — send quote' : 'Available'], [false, 'Not available']] as const).map(([val, text]) => (
                                <button key={text} disabled={locked} onClick={() => set(b.id, { available: val })}
                                  style={{ padding: '6px 12px', borderRadius: 8, border: 'none', fontSize: '0.75rem', fontWeight: 600, fontFamily: 'inherit', cursor: locked ? 'not-allowed' : 'pointer',
                                    background: a.available === val ? (val ? '#10B981' : '#EF4444') : '#F1F5F9', color: a.available === val ? '#fff' : '#475569' }}>
                                  {text}
                                </button>
                              ))}
                            </div>
                            {a.available !== null && (
                              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                                {a.available && (
                                  <input type="number" min={0} disabled={locked} value={a.rate} onChange={e => set(b.id, { rate: e.target.value })} placeholder={r.board_id ? 'Your quote, ₦ per month' : 'Your rate, ₦ per month (optional)'} style={{ ...input, width: 240 }} aria-label="Quoted rate per month" />
                                )}
                                <input disabled={locked} value={a.note} onChange={e => set(b.id, { note: e.target.value })} placeholder="Note (optional)" style={{ ...input, flex: 1, minWidth: 180 }} aria-label="Note" />
                              </div>
                            )}
                            {a.available && r.board_id && (
                              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                                <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: '0.6875rem', color: '#64748B', fontWeight: 600 }}>
                                  Available from
                                  <input type="date" disabled={locked} value={a.from} min={r.start_date} max={r.end_date} onChange={e => set(b.id, { from: e.target.value })} style={{ ...input, width: 160 }} />
                                </label>
                                <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: '0.6875rem', color: '#64748B', fontWeight: 600 }}>
                                  Available to
                                  <input type="date" disabled={locked} value={a.to} min={a.from || r.start_date} max={r.end_date} onChange={e => set(b.id, { to: e.target.value })} style={{ ...input, width: 160 }} />
                                </label>
                                <input disabled={locked} value={a.conditions} onChange={e => set(b.id, { conditions: e.target.value })} placeholder="Conditions, e.g. printing not included, 50% upfront (optional)" style={{ ...input, flex: 1, minWidth: 200 }} aria-label="Conditions" />
                                <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0, flexBasis: '100%' }}>Leave the dates empty if you can offer the full period the buyer asked for.</p>
                              </div>
                            )}
                            {a.accepted && (r.board_id
                              ? <p style={{ fontSize: '0.6875rem', color: '#065F46', margin: '6px 0 0', fontWeight: 600 }}>The buyer has answered your quote. <a href={`/dashboard/owner/negotiations/${existingBooking[b.id] ?? ''}`} style={{ color: '#065F46' }}>Open the conversation →</a></p>
                              : <p style={{ fontSize: '0.6875rem', color: '#065F46', margin: '6px 0 0', fontWeight: 600 }}>The agency has turned this into a booking request — see Bookings.</p>)}
                          </div>
                        );
                      })}
                      {notice && <p data-notice style={{ fontSize: '0.75rem', color: '#15803D', margin: '4px 0 8px' }}>{notice}</p>}
                      {!closed && (
                        <button onClick={() => handleSubmit(item)} disabled={answered.length === 0 || saving}
                          style={{ padding: '8px 18px', borderRadius: 8, border: 'none', fontSize: '0.8125rem', fontWeight: 600, fontFamily: 'inherit', background: answered.length ? '#7C3AED' : '#F1F5F9', color: answered.length ? '#fff' : '#94A3B8', cursor: answered.length ? 'pointer' : 'not-allowed' }}>
                          {saving ? 'Sending…' : `Send reply for ${answered.length} board${answered.length !== 1 ? 's' : ''}`}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
