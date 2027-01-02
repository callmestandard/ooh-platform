'use client';

/** The public page of an owner's shared boards: their brand first, ours only in the footer. */

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import BoardPhoto from '@/components/ui/BoardPhoto';
import { waNumber } from '@/lib/owner-links';
import { describeBoards, inkOn, naira, onWhite, type Brand, type SharedBoard } from '@/lib/inventory';

type Props = { token: string; title: string | null; brand: Brand; boards: SharedBoard[]; showPrices: boolean };

export default function SharedInventory({ token, title, brand, boards, showPrices }: Props) {
  const [city, setCity] = useState<string | null>(null);
  const [asking, setAsking] = useState<SharedBoard | 'all' | null>(null);
  const [pdf, setPdf] = useState<'idle' | 'busy' | 'failed'>('idle');
  const counted = useRef(false);

  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    fetch(`/api/i/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"open":true}' }).catch(() => {});
  }, [token]);

  const cities = useMemo(() => {
    const n = new Map<string, number>();
    for (const b of boards) if (b.city) n.set(b.city, (n.get(b.city) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [boards]);
  const shown = city ? boards.filter(b => b.city === city) : boards;
  const wa = waNumber(brand.phone);

  async function download() {
    setPdf('busy');
    try {
      const r = await fetch(`/api/i/${token}/pdf`);
      if (!r.ok) throw new Error();
      saveFile(await r.blob(), r.headers.get('content-disposition'));
      setPdf('idle');
    } catch { setPdf('failed'); }
  }

  return (
    <div className="si" style={{ '--brand': brand.color, '--ink': inkOn(brand.color), '--strong': onWhite(brand.color) } as React.CSSProperties}>
      <style>{CSS}</style>
      <header>
        <div className="si-in">
          {brand.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="si-logo" src={brand.logoUrl} alt={`${brand.name} logo`} />
          )}
          <h1>{brand.name}</h1>
          <p className="si-sub">{title || 'Billboard locations'}</p>
          <p className="si-count">{describeBoards(boards)}</p>
          <div className="si-acts">
            <button type="button" className="si-main" onClick={() => setAsking('all')}>Ask for a quote</button>
            <button type="button" className="si-alt si-pdf" onClick={download} disabled={pdf === 'busy'}>{pdf === 'busy' ? 'Making the PDF…' : 'Download PDF'}</button>
            {brand.phone && <a className="si-alt" href={`tel:${brand.phone.replace(/[^\d+]/g, '')}`}>Call {brand.phone}</a>}
            {wa && <a className="si-alt" href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${brand.name}, I saw your boards and would like to ask about `)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          </div>
          {pdf === 'failed' && <p className="si-fail" role="alert">The PDF could not be made. Please try again in a minute.</p>}
        </div>
      </header>

      <main className="si-in">
        {cities.length > 1 && (
          <div className="si-cities" role="group" aria-label="Filter by city">
            <button type="button" aria-pressed={!city} onClick={() => setCity(null)}>All <span>{boards.length}</span></button>
            {cities.map(([c, n]) => <button key={c} type="button" aria-pressed={city === c} onClick={() => setCity(c)}>{c} <span>{n}</span></button>)}
          </div>
        )}
        <div className="si-grid">
          {shown.map((b, i) => (
            <article key={b.id} id={`b-${b.id}`} data-board={b.id}>
              <div className="si-photo">
                {b.photo ? <BoardPhoto src={b.photo} alt={b.name} sizes="(max-width: 700px) 100vw, 400px" eager={i < 2} /> : <span>Photo on request</span>}
              </div>
              <div className="si-body">
                {b.place && <p className="si-place">{b.place}</p>}
                <h2>{b.name}</h2>
                {b.address && <p className="si-addr">{b.address}</p>}
                <p className="si-spec">{[b.format, b.size, b.faces ? `${b.faces} faces` : null, b.lit ? 'Lit at night' : null].filter(Boolean).join(' · ')}</p>
                {showPrices && <p className="si-price">{b.monthly ? <><b>{naira(b.monthly)}</b> per month</> : 'Price on request'}</p>}
                <div className="si-row">
                  <button type="button" onClick={() => setAsking(b)}>Ask about this board</button>
                  {b.map && <a href={b.map} target="_blank" rel="noopener noreferrer">See on map</a>}
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>

      <footer>
        <div className="si-in">
          <p><b>{brand.name}</b>{brand.email && <> · <a href={`mailto:${brand.email}`}>{brand.email}</a></>}{brand.website && <> · <a href={brand.website} target="_blank" rel="noopener noreferrer">{brand.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></>}</p>
          <p>Made with <Link href="/">OOH Platform</Link></p>
        </div>
      </footer>
      {asking && <AskDialog token={token} owner={brand.name} board={asking === 'all' ? null : asking} onClose={() => setAsking(null)} />}
    </div>
  );
}

export function saveFile(blob: Blob, disposition: string | null) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = disposition?.match(/filename="([^"]+)"/)?.[1] ?? 'boards.pdf';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

function AskDialog({ token, owner, board, onClose }: { token: string; owner: string; board: SharedBoard | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setState('busy'); setErr(null);
    try {
      const r = await fetch(`/api/i/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, boardId: board?.id }) });
      if (r.ok) { setState('sent'); return; }
      setErr((await r.json().catch(() => ({}))).error ?? 'Not sent. Please try again.');
    } catch { setErr('Not sent. Check your connection and try again.'); }
    setState('idle');
  }

  return (
    <dialog ref={ref} className="si-dlg" aria-labelledby="si-dlg-h" onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
      {state === 'sent' ? (
        <div className="si-form">
          <h2 id="si-dlg-h">Request sent</h2>
          <p>{owner} has your request and will contact you.</p>
          <button type="button" className="si-send" onClick={() => ref.current?.close()}>Done</button>
        </div>
      ) : (
        <form className="si-form" onSubmit={send}>
          <h2 id="si-dlg-h">{board ? 'Ask about this board' : 'Ask for a quote'}</h2>
          <p>{board ? board.name : `Tell ${owner} what you need.`}</p>
          <label>Your name<input name="name" required maxLength={120} autoComplete="name" /></label>
          <label>Company <small>optional</small><input name="company" maxLength={160} autoComplete="organization" /></label>
          <label>Phone or email<input name="contact" required maxLength={160} /></label>
          <label>Message <small>optional</small><textarea name="message" rows={3} maxLength={1000} placeholder="Your dates, and anything else they should know" /></label>
          {err && <p className="si-err" role="alert">{err}</p>}
          <div className="si-row">
            <button type="submit" className="si-send" disabled={state === 'busy'}>{state === 'busy' ? 'Sending…' : 'Send request'}</button>
            <button type="button" className="si-cancel" onClick={() => ref.current?.close()}>Cancel</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

const CSS = `
.si { min-height: 100vh; display: flex; flex-direction: column; background: #F6F8FB; color: #0F172A; }
.si-in { width: 100%; max-width: 1240px; margin: 0 auto; padding: 0 24px; }
.si header { background: var(--brand); color: var(--ink); padding: 44px 0 40px; }
.si header :is(h1, p) { color: var(--ink); }
.si-logo { display: block; max-width: 220px; max-height: 92px; padding: 12px 16px; margin-bottom: 26px; background: #fff; border-radius: 12px; object-fit: contain; }
.si h1 { font-size: clamp(2rem, 5vw, 3.25rem); font-weight: 750; letter-spacing: -.03em; line-height: 1.05; margin: 0; text-wrap: balance; }
.si-sub { font-size: clamp(1.0625rem, 2vw, 1.3125rem); margin: 12px 0 0; } .si-count { margin: 4px 0 0; font-size: .9375rem; }
.si-acts { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 26px; }
.si-acts > * { min-height: 46px; padding: 0 20px; display: inline-flex; align-items: center; border-radius: 10px; font: inherit; font-size: .9375rem; font-weight: 600; text-decoration: none; cursor: pointer; border: 1.5px solid var(--ink); }
.si-main { background: var(--ink); color: var(--brand); } .si-alt { background: transparent; color: var(--ink); } .si-alt:hover { background: color-mix(in srgb, var(--ink) 12%, transparent); } .si-alt:disabled { opacity: .75; cursor: default; }
.si-fail { margin: 12px 0 0; font-weight: 600; }
.si main { flex: 1; padding-top: 26px; padding-bottom: 56px; }
.si-cities { display: flex; gap: 8px; overflow-x: auto; padding: 3px 3px 10px; margin: 0 -3px 14px; }
.si-cities button { flex-shrink: 0; min-height: 40px; padding: 0 15px; border: 1px solid #CBD8E6; border-radius: 20px; background: #fff; color: #0F172A; font: inherit; font-size: .875rem; font-weight: 600; cursor: pointer; }
.si-cities span { font-weight: 500; opacity: .7; margin-left: 3px; } .si-cities button[aria-pressed=true] { background: var(--brand); border-color: var(--brand); color: var(--ink); }
.si-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 24px; }
.si article { display: flex; flex-direction: column; background: #fff; border: 1px solid #DCE6F0; border-radius: 14px; overflow: hidden; scroll-margin-top: 16px; } .si article:target { outline: 3px solid var(--strong); }
.si-photo { position: relative; aspect-ratio: 4 / 3; background: #E8EFF5; display: grid; place-items: center; color: #526175; font-size: .875rem; }
.si-body { flex: 1; display: flex; flex-direction: column; padding: 16px 18px 18px; }
.si-place { margin: 0 0 4px; font-size: .8125rem; font-weight: 600; color: var(--strong); }
.si h2 { margin: 0; font-size: 1.0625rem; font-weight: 700; line-height: 1.35; letter-spacing: -.01em; overflow-wrap: anywhere; }
.si-addr { margin: 6px 0 0; font-size: .8125rem; color: #526175; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.si-spec { margin: 8px 0 14px; font-size: .875rem; color: #33445A; } .si-price { margin: -6px 0 14px; font-size: .9375rem; color: #0F172A; } .si-price b { font-size: 1.125rem; }
.si-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-top: auto; }
.si-row button, .si-send { min-height: 44px; padding: 0 18px; border: 0; border-radius: 10px; background: var(--brand); color: var(--ink); font: inherit; font-size: .875rem; font-weight: 600; cursor: pointer; } .si-send:disabled { opacity: .7; }
.si-row a { min-height: 44px; display: inline-flex; align-items: center; font-size: .875rem; font-weight: 600; color: var(--strong); text-underline-offset: 3px; text-decoration: underline; }
.si footer { border-top: 1px solid #DCE6F0; background: #fff; padding: 22px 0; font-size: .875rem; color: #526175; } .si footer .si-in { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 24px; } .si footer p { margin: 0; } .si footer a { color: #0F172A; font-weight: 600; }
.si :is(button, a):focus-visible { outline: 3px solid #F59E0B; outline-offset: 2px; }
.si-dlg { width: min(460px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); margin: auto; padding: 0; border: 0; border-radius: 16px; box-shadow: 0 24px 70px rgba(8,26,48,.35); } .si-dlg::backdrop { background: rgba(8,20,36,.55); }
.si-form { padding: 24px; display: grid; gap: 14px; } .si-form h2 { font-size: 1.25rem; } .si-form p { margin: -6px 0 0; color: #526175; font-size: .9375rem; line-height: 1.5; }
.si-form label { display: grid; grid-template-columns: auto 1fr; gap: 6px; align-items: baseline; font-size: .875rem; font-weight: 600; } .si-form small { color: #526175; font-weight: 400; }
.si-form :is(input, textarea) { grid-column: 1 / -1; width: 100%; padding: 11px 13px; border: 1.5px solid #CBD8E6; border-radius: 10px; font: inherit; font-size: 1rem; font-weight: 400; color: #0F172A; resize: vertical; } .si-form :is(input, textarea):focus { outline: 0; border-color: var(--strong); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 20%, transparent); }
.si-form .si-err { margin: 0; color: #B91C1C; font-weight: 600; } .si-row .si-cancel { background: none; color: #33445A; }
@media (max-width: 640px) { .si-in { padding: 0 16px; } .si header { padding: 28px 0; } .si-logo { max-height: 76px; margin-bottom: 20px; } .si-acts { display: grid; grid-template-columns: 1fr 1fr; } .si-acts > * { justify-content: center; padding: 0 10px; text-align: center; } .si-main, .si-pdf { grid-column: 1 / -1; } .si-grid { gap: 16px; } }
`;
