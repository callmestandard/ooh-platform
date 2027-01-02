'use client';

/**
 * "Share my boards" (072): the owner's brand, which boards, prices or not,
 * then a link or a PDF. Our team uses the same screen for any owner.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { authedFetch } from '@/lib/api';
import { describeBoards, inkOn, inventoryPath, type Brand, type InventoryLink, type InventoryRequest, type Scope } from '@/lib/inventory';
import { saveFile } from './SharedInventory';

type Board = { id: string; name: string; city: string | null; photo: string | null; format: string };
type Data = { admin: boolean; brand: Brand & { saved: boolean }; boards: Board[]; links: InventoryLink[]; requests: InventoryRequest[]; canShowPrices: boolean };
type Form = { name: string; logoUrl: string | null; color: string; phone: string; email: string; website: string };

const toForm = (b: Brand): Form => ({ name: b.name, logoUrl: b.logoUrl, color: b.color, phone: b.phone ?? '', email: b.email ?? '', website: b.website ?? '' });
const COLORS = ['#1B4F8A', '#0F172A', '#B91C1C', '#C2410C', '#047857', '#6D28D9', '#FACC15'];
const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function ShareBoards({ ownerKey }: { ownerKey?: string }) {
  const qs = ownerKey ? `?owner=${encodeURIComponent(ownerKey)}` : '';
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [savedForm, setSavedForm] = useState<string>('');
  const [scope, setScope] = useState<Scope>('all');
  const [city, setCity] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [find, setFind] = useState('');
  const [prices, setPrices] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [made, setMade] = useState<InventoryLink | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLDivElement>(null);

  const load = useCallback(async (): Promise<Data | null> => {
    try {
      const r = await authedFetch(`/api/inventory${qs}`);
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j as Data;
      setProblem(j.error ?? 'Could not load. Please try again.');
    } catch { setProblem('Could not load. Check your connection and refresh.'); }
    return null;
  }, [qs]);

  useEffect(() => {
    let gone = false;
    load().then(d => {
      if (gone || !d) return;
      const f = toForm(d.brand);
      setData(d); setForm(f); setSavedForm(d.brand.saved ? JSON.stringify(f) : '');
    });
    return () => { gone = true; };
  }, [load]);

  const cities = useMemo(() => {
    const n = new Map<string, number>();
    for (const b of data?.boards ?? []) if (b.city) n.set(b.city, (n.get(b.city) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [data]);

  if (problem) return <p className="sb-empty">{problem}</p>;
  if (!data || !form) return <p className="sb-empty">Loading…</p>;
  if (!data.boards.length) {
    return <div className="sb-empty"><p>{data.admin ? 'This owner has no boards to share yet.' : 'Add your boards first, then you can share them here.'}</p>
      {!data.admin && <Link href="/dashboard/owner/add-boards">Add boards</Link>}</div>;
  }

  const theCity = city || cities[0]?.[0] || '';
  const chosen = scope === 'all' ? data.boards : scope === 'city' ? data.boards.filter(b => b.city === theCity) : data.boards.filter(b => picked.has(b.id));
  const q = find.trim().toLowerCase();
  const listed = q ? data.boards.filter(b => `${b.name} ${b.city ?? ''}`.toLowerCase().includes(q)) : data.boards;
  const dirty = JSON.stringify(form) !== savedForm;
  const hero = chosen.find(b => b.photo)?.photo;
  const set = (p: Partial<Form>) => { setForm(f => ({ ...f!, ...p })); setNote(null); };
  const urlOf = (l: InventoryLink) => `${window.location.origin}${inventoryPath(form.name, l.token)}`;
  const waOf = (l: InventoryLink) => `https://wa.me/?text=${encodeURIComponent(`${form.name}: ${l.title || 'see our billboard locations'}\n${urlOf(l)}`)}`;

  async function post(body: object): Promise<Record<string, unknown> | null> {
    try {
      const r = await authedFetch(`/api/inventory${qs}`, { method: 'POST', body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      setErr(j.error ?? 'Something went wrong. Please try again.');
    } catch { setErr('Something went wrong. Check your connection and try again.'); }
    return null;
  }
  async function saveBrand(): Promise<boolean> {
    if (!dirty) return true;
    const sent = JSON.stringify(form);
    if (!await post({ action: 'brand', ...form })) return false;
    setSavedForm(sent);
    return true;
  }
  async function run(what: string, fn: () => Promise<void>) {
    setBusy(what); setErr(null); setNote(null);
    try { await fn(); } finally { setBusy(null); }
  }
  const selection = () => ({ scope, city: theCity, boardIds: [...picked], showPrices: prices, title });

  const onLogo = (f: File) => run('logo', async () => {
    if (f.size > 4 * 1024 * 1024) { setErr('Use a logo under 4 MB'); return; }
    try {
      const r = await authedFetch(`/api/inventory/logo${qs}`, { method: 'POST', body: f, headers: { 'Content-Type': f.type || 'application/octet-stream' } });
      const j = await r.json().catch(() => ({}));
      if (r.ok) set({ logoUrl: j.url }); else setErr(j.error ?? 'The logo did not upload. Please try again.');
    } catch { setErr('The logo did not upload. Check your connection and try again.'); }
  });
  const onSave = () => run('brand', async () => { if (await saveBrand()) setNote('Brand saved. Links you already shared now show it.'); });
  const onLink = () => run('link', async () => {
    if (!await saveBrand()) return;
    const j = await post({ action: 'link', ...selection() });
    if (!j) return;
    const l = j.link as InventoryLink;
    setMade(l); setData(d => d && { ...d, links: [l, ...d.links] });
    requestAnimationFrame(() => result.current?.focus());
  });
  const onPdf = () => run('pdf', async () => {
    if (!await saveBrand()) return;
    try {
      const r = await authedFetch(`/api/inventory/pdf${qs}`, { method: 'POST', body: JSON.stringify(selection()) });
      if (!r.ok) { setErr((await r.json().catch(() => ({}))).error ?? 'The PDF could not be made. Please try again.'); return; }
      saveFile(await r.blob(), r.headers.get('content-disposition'));
      setNote('PDF downloaded.');
    } catch { setErr('The PDF could not be made. Check your connection and try again.'); }
  });
  async function copy(l: InventoryLink) {
    try { await navigator.clipboard.writeText(urlOf(l)); setCopied(l.id); setTimeout(() => setCopied(null), 2000); }
    catch { setErr(`Copy this link: ${urlOf(l)}`); }
  }
  const withdraw = (l: InventoryLink) => {
    if (!window.confirm('Withdraw this link? People who have it will no longer be able to open it.')) return;
    void run(l.id, async () => {
      if (!await post({ action: 'withdraw', id: l.id })) return;
      setData(d => d && { ...d, links: d.links.map(x => (x.id === l.id ? { ...x, revoked_at: new Date().toISOString() } : x)) });
      if (made?.id === l.id) setMade(null);
    });
  };
  const handled = (r: InventoryRequest) => run(r.id, async () => {
    if (await post({ action: 'handled', id: r.id })) setData(d => d && { ...d, requests: d.requests.map(x => (x.id === r.id ? { ...x, status: 'handled' } : x)) });
  });
  const what = (l: InventoryLink) => (l.scope === 'all' ? 'All boards' : l.scope === 'city' ? `Boards in ${l.city}` : `${l.board_ids?.length ?? 0} chosen board${l.board_ids?.length === 1 ? '' : 's'}`);

  const requests = data.requests.length > 0 && (
    <section className="sb-card" data-requests>
      <h2>Requests from your links</h2>
      <ul className="sb-list">
        {data.requests.map(r => (
          <li key={r.id} className={r.status === 'handled' ? 'is-off' : ''}>
            <div><b>{r.name}{r.company ? `, ${r.company}` : ''}</b><span>{r.board_name ?? 'Asked about your boards'} · {day(r.created_at)}</span><span className="sb-contact">{r.contact}</span>{r.message && <span>“{r.message}”</span>}</div>
            {r.status === 'new' ? <button type="button" className="sb-ghost" disabled={!!busy} onClick={() => handled(r)}>Mark as handled</button> : <em>Handled</em>}
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="sb">
      <style>{CSS}</style>
      {data.requests.some(r => r.status === 'new') && requests}
      <div className="sb-cols">
        <div className="sb-steps">
          <section className="sb-card" data-brand>
            <h2>{data.admin ? 'Their brand' : 'Your brand'}</h2>
            <p className="sb-hint">This appears on the page and the PDF. You only need to do it once.</p>
            <div className="sb-logo">
              <div className="sb-logo-box">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {form.logoUrl ? <img src={form.logoUrl} alt="Logo" /> : <span>No logo</span>}
              </div>
              <div>
                <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onLogo(f); }} />
                <button type="button" className="sb-ghost" disabled={!!busy} onClick={() => file.current?.click()}>{busy === 'logo' ? 'Uploading…' : form.logoUrl ? 'Change logo' : 'Upload logo'}</button>
                {form.logoUrl && <button type="button" className="sb-text" onClick={() => set({ logoUrl: null })}>Remove</button>}
                <p className="sb-hint">PNG, JPG or WebP, under 4 MB.</p>
              </div>
            </div>
            <div className="sb-fields">
              <Field label="Company name" value={form.name} onChange={name => set({ name })} max={120} />
              <Field label="Phone or WhatsApp" value={form.phone} onChange={phone => set({ phone })} max={40} type="tel" />
              <Field label="Email" value={form.email} onChange={email => set({ email })} max={160} type="email" />
              <Field label="Website" optional value={form.website} onChange={website => set({ website })} max={190} />
            </div>
            <fieldset className="sb-colors">
              <legend>Brand colour</legend>
              {COLORS.map(c => <button key={c} type="button" aria-label={`Use ${c}`} aria-pressed={form.color.toUpperCase() === c} style={{ background: c }} onClick={() => set({ color: c })} />)}
              <label>Other<input type="color" value={form.color} onChange={e => set({ color: e.target.value })} /></label>
            </fieldset>
            <button type="button" className="sb-ghost" disabled={!dirty || !!busy} onClick={onSave}>{busy === 'brand' ? 'Saving…' : dirty ? 'Save brand' : 'Brand saved'}</button>
          </section>

          <section className="sb-card" data-which>
            <h2>Which boards?</h2>
            <div className="sb-opts">
              <Option name="scope" on={scope === 'all'} pick={() => setScope('all')} title={`All boards (${data.boards.length})`} text="New boards are added to the link by themselves." />
              {cities.length > 1 && <Option name="scope" on={scope === 'city'} pick={() => setScope('city')} title="One city" text="Everything in the city you choose." />}
              <Option name="scope" on={scope === 'boards'} pick={() => setScope('boards')} title="Choose boards" text="Only the ones you tick." />
            </div>
            {scope === 'city' && (
              <label className="sb-field">City
                <select value={theCity} onChange={e => setCity(e.target.value)}>{cities.map(([c, n]) => <option key={c} value={c}>{c} ({n})</option>)}</select>
              </label>
            )}
            {scope === 'boards' && (
              <div className="sb-pick">
                <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a board or city" aria-label="Find a board or city" />
                <div className="sb-pick-bar"><span aria-live="polite">{picked.size} chosen</span>
                  <button type="button" className="sb-text" onClick={() => setPicked(p => new Set([...p, ...listed.map(b => b.id)]))}>Tick all{q ? ' found' : ''}</button>
                  {picked.size > 0 && <button type="button" className="sb-text" onClick={() => setPicked(new Set())}>Clear</button>}</div>
                <div className="sb-pick-list">
                  {listed.map(b => (
                    <label key={b.id}><input type="checkbox" checked={picked.has(b.id)} onChange={() => setPicked(p => { const n = new Set(p); if (!n.delete(b.id)) n.add(b.id); return n; })} />
                      <span><b>{b.name}</b><small>{[b.city, b.format].filter(Boolean).join(' · ')}</small></span></label>
                  ))}
                  {!listed.length && <p className="sb-hint">No board matches “{find}”.</p>}
                </div>
              </div>
            )}
          </section>

          <section className="sb-card" data-prices>
            <h2>Show prices on this copy?</h2>
            <div className="sb-opts">
              <Option name="prices" on={!prices} pick={() => setPrices(false)} title="No" text="People ask for a quote." />
              <Option name="prices" on={prices} pick={() => setPrices(true)} disabled={!data.canShowPrices} title="Yes" text={data.canShowPrices ? 'The monthly price appears on each board.' : 'The owner has to say yes to showing prices first.'} />
            </div>
            <p className="sb-hint">Photos are shared as they are. A price printed on a photo will still be visible.</p>
            <Field label="Title" optional value={title} onChange={setTitle} max={120} placeholder="For example: Lagos boards for your December campaign" />
          </section>
        </div>

        <aside>
          <div className="sb-cover" style={{ background: form.color, color: inkOn(form.color) }} aria-hidden="true">
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {form.logoUrl && <img src={form.logoUrl} alt="" />}
              <b>{form.name || 'Company name'}</b><span>{title || 'Billboard locations'}</span><small>{describeBoards(chosen)}</small>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {hero && <img className="sb-cover-photo" src={hero} alt="" />}
          </div>
          <div className="sb-do">
            <button type="button" className="sb-main" disabled={!chosen.length || !!busy} onClick={onLink}>{busy === 'link' ? 'Creating…' : 'Create link'}</button>
            <button type="button" className="sb-second" disabled={!chosen.length || !!busy} onClick={onPdf}>{busy === 'pdf' ? 'Making the PDF…' : 'Download PDF'}</button>
            <p className="sb-hint">{chosen.length ? busy === 'pdf' ? 'This can take up to a minute with many photos.' : 'A link stays up to date when your boards change. A PDF does not.' : 'Tick at least one board.'}</p>
            {err && <p className="sb-err" role="alert">{err}</p>}
            {note && <p className="sb-ok" role="status">{note}</p>}
          </div>
          {made && (
            <div className="sb-made" ref={result} tabIndex={-1} data-made>
              <b>Your link is ready</b>
              <input readOnly value={urlOf(made)} aria-label="Your link" onFocus={e => e.currentTarget.select()} />
              <div><button type="button" className="sb-main" onClick={() => copy(made)}>{copied === made.id ? 'Copied' : 'Copy link'}</button>
                <a className="sb-second" href={waOf(made)} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a></div>
              <a href={urlOf(made)} target="_blank" rel="noopener noreferrer">See what they will see</a>
            </div>
          )}
        </aside>
      </div>

      {data.links.length > 0 && (
        <section className="sb-card" data-links>
          <h2>Links {data.admin ? 'for this owner' : 'you have shared'}</h2>
          <ul className="sb-list">
            {data.links.map(l => (
              <li key={l.id} className={l.revoked_at ? 'is-off' : ''}>
                <div><b>{l.title || what(l)}</b><span>{[l.title ? what(l) : null, l.show_prices ? 'With prices' : 'No prices', `Created ${day(l.created_at)}`].filter(Boolean).join(' · ')}</span>
                  <span>{l.open_count ? `Opened ${l.open_count} time${l.open_count === 1 ? '' : 's'}, last on ${day(l.last_opened_at!)}` : 'Not opened yet'}</span></div>
                {l.revoked_at ? <em>Withdrawn</em> : (
                  <div className="sb-acts">
                    <button type="button" className="sb-ghost" onClick={() => copy(l)}>{copied === l.id ? 'Copied' : 'Copy link'}</button>
                    <a className="sb-ghost" href={waOf(l)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                    <a className="sb-ghost" href={urlOf(l)} target="_blank" rel="noopener noreferrer">Open</a>
                    <button type="button" className="sb-text is-bad" disabled={!!busy} onClick={() => withdraw(l)}>Withdraw</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!data.requests.some(r => r.status === 'new') && requests}
    </div>
  );
}

function Field({ label, value, onChange, max, type = 'text', optional, placeholder }: { label: string; value: string; onChange: (v: string) => void; max: number; type?: string; optional?: boolean; placeholder?: string }) {
  return <label className="sb-field"><span>{label}{optional && <small> optional</small>}</span><input type={type} value={value} maxLength={max} placeholder={placeholder} onChange={e => onChange(e.target.value)} /></label>;
}

function Option({ name, on, pick, title, text, disabled }: { name: string; on: boolean; pick: () => void; title: string; text: string; disabled?: boolean }) {
  const group = useId();
  return <label className={on ? 'is-on' : disabled ? 'is-no' : ''}><input type="radio" name={`${name}-${group}`} checked={on} disabled={disabled} onChange={pick} /><span><b>{title}</b><small>{text}</small></span></label>;
}

const CSS = `
.sb { display: grid; gap: 20px; }
.sb-empty { padding: 48px 20px; text-align: center; color: #526175; } .sb-empty a { color: #1B4F8A; font-weight: 600; }
.sb-cols { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 20px; align-items: start; } .sb-steps { display: grid; gap: 20px; min-width: 0; }
.sb-cols aside { position: sticky; top: 20px; display: grid; gap: 16px; min-width: 0; }
.sb-card { background: #fff; border: 1px solid #DCE6F0; border-radius: 14px; padding: 20px; display: grid; gap: 14px; min-width: 0; } .sb-card > button { justify-self: start; }
.sb-card h2 { font-size: 1.0625rem; font-weight: 700; color: #0F172A; margin: 0; letter-spacing: -.01em; }
.sb-hint { margin: 0; font-size: .8125rem; color: #526175; line-height: 1.5; } .sb-card h2 + .sb-hint { margin-top: -8px; }
.sb-logo { display: flex; gap: 16px; align-items: center; } .sb-logo .sb-hint { margin-top: 6px; }
.sb-logo-box { width: 132px; height: 84px; flex-shrink: 0; display: grid; place-items: center; border: 1.5px dashed #BCCBDC; border-radius: 12px; background: #F8FAFC; color: #526175; font-size: .8125rem; overflow: hidden; } .sb-logo-box img { max-width: 112px; max-height: 64px; object-fit: contain; }
.sb-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.sb-field { display: grid; gap: 6px; font-size: .8125rem; font-weight: 600; color: #0F172A; min-width: 0; } .sb-field small { font-weight: 400; color: #526175; font-size: inherit; }
.sb :is(.sb-field input, .sb-field select, .sb-pick > input, .sb-made input) { width: 100%; min-height: 44px; padding: 0 13px; border: 1.5px solid #CBD8E6; border-radius: 10px; background: #fff; font: inherit; font-size: .9375rem; font-weight: 400; color: #0F172A; }
.sb :is(input, select):focus-visible { outline: 0; border-color: #1B4F8A; box-shadow: 0 0 0 3px rgba(27,79,138,.16); }
.sb-colors { border: 0; padding: 0; margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; } .sb-colors legend { padding: 0; margin-bottom: 8px; font-size: .8125rem; font-weight: 600; color: #0F172A; }
.sb-colors button { width: 34px; height: 34px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 0 1px #CBD8E6; cursor: pointer; padding: 0; } .sb-colors button[aria-pressed=true] { box-shadow: 0 0 0 2.5px #0F172A; }
.sb-colors label { display: flex; align-items: center; gap: 8px; font-size: .8125rem; color: #33445A; } .sb-colors input { width: 44px; height: 34px; padding: 2px; border: 1px solid #CBD8E6; border-radius: 8px; background: #fff; cursor: pointer; }
.sb-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
.sb-opts label { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1.5px solid #D5DFEA; border-radius: 10px; cursor: pointer; } .sb-opts label:hover { border-color: #8FB0D3; } .sb-opts label.is-on { border-color: #1B4F8A; background: #EFF5FC; } .sb-opts label.is-no { cursor: default; background: #F8FAFC; border-color: #E2E9F1; }
.sb-opts label:focus-within { box-shadow: 0 0 0 3px rgba(27,79,138,.16); } .sb-opts input { margin: 2px 0 0; width: 16px; height: 16px; accent-color: #1B4F8A; flex-shrink: 0; }
.sb-opts span, .sb-pick-list span { display: grid; gap: 2px; min-width: 0; } .sb-opts b { font-size: .875rem; font-weight: 600; color: #0F172A; } .sb-opts small, .sb-pick-list small { font-size: .75rem; color: #526175; line-height: 1.45; }
.sb-pick { display: grid; gap: 8px; } .sb-pick-bar { display: flex; gap: 14px; align-items: center; font-size: .8125rem; color: #33445A; } .sb-pick-bar span { margin-right: auto; font-weight: 600; }
.sb-pick-list { max-height: 340px; overflow-y: auto; border: 1px solid #DCE6F0; border-radius: 10px; } .sb-pick-list > p { padding: 16px; } .sb-pick-list label { display: flex; gap: 12px; align-items: center; min-height: 48px; padding: 8px 14px; cursor: pointer; } .sb-pick-list label + label { border-top: 1px solid #EDF2F7; } .sb-pick-list label:hover { background: #F6F9FC; } .sb-pick-list input { width: 17px; height: 17px; accent-color: #1B4F8A; flex-shrink: 0; } .sb-pick-list b { font-size: .875rem; font-weight: 600; color: #0F172A; overflow-wrap: anywhere; }
.sb-cover { display: grid; grid-template-columns: 1fr 42%; aspect-ratio: 842 / 595; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 30px rgba(15,40,70,.16); } .sb-cover > div { padding: 18px; display: flex; flex-direction: column; justify-content: center; gap: 4px; min-width: 0; }
.sb-cover div img { align-self: flex-start; max-width: 96px; max-height: 44px; padding: 6px 8px; margin-bottom: 10px; background: #fff; border-radius: 6px; object-fit: contain; } .sb-cover b { font-size: 1.125rem; line-height: 1.15; letter-spacing: -.02em; overflow-wrap: anywhere; } .sb-cover span { font-size: .8125rem; line-height: 1.35; overflow-wrap: anywhere; } .sb-cover small { font-size: .6875rem; } .sb-cover-photo { width: 100%; height: 100%; object-fit: cover; min-height: 0; }
.sb-do { display: grid; gap: 10px; }
.sb :is(.sb-main, .sb-second, .sb-ghost) { display: inline-flex; align-items: center; justify-content: center; border-radius: 10px; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; text-align: center; }
.sb :is(.sb-main, .sb-second) { min-height: 48px; padding: 0 18px; font-size: .9375rem; } .sb .sb-main { background: #1B4F8A; color: #fff; border: 0; } .sb .sb-main:hover { background: #164273; } .sb .sb-second { background: #fff; color: #1B4F8A; border: 1.5px solid #1B4F8A; } .sb .sb-second:hover { background: #EFF5FC; }
.sb .sb-ghost { min-height: 40px; padding: 0 14px; font-size: .8125rem; background: #fff; color: #0F172A; border: 1px solid #CBD8E6; } .sb .sb-ghost:hover { border-color: #8FB0D3; } .sb button:disabled { opacity: .6; cursor: default; }
.sb .sb-text { background: none; border: 0; padding: 8px 6px; font: inherit; font-size: .8125rem; font-weight: 600; color: #1B4F8A; cursor: pointer; } .sb .sb-text.is-bad { color: #B91C1C; }
.sb :is(button, a):focus-visible { outline: 3px solid #F59E0B; outline-offset: 2px; }
.sb-err, .sb-ok { margin: 0; font-size: .875rem; font-weight: 600; color: #B91C1C; overflow-wrap: anywhere; } .sb-ok { color: #047857; }
.sb-made { background: #ECFDF5; border: 1px solid #A7E3C8; border-radius: 14px; padding: 18px; display: grid; gap: 12px; } .sb-made > b { color: #065F46; } .sb-made:focus { outline: 0; } .sb-made > div { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; } .sb-made .sb-main, .sb-made .sb-second { padding: 0 8px; font-size: .875rem; } .sb-made > a { font-size: .875rem; font-weight: 600; color: #065F46; }
.sb-list { list-style: none; margin: 0; padding: 0; } .sb-list li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px 20px; padding: 14px 0; border-top: 1px solid #EDF2F7; } .sb-list li > div:first-child { display: grid; gap: 3px; font-size: .8125rem; color: #526175; flex: 1 1 280px; min-width: 0; overflow-wrap: anywhere; } .sb-list b { font-size: .9375rem; color: #0F172A; } .sb-list .sb-contact { color: #0F172A; font-weight: 600; } .sb-list em { font-style: normal; font-size: .8125rem; color: #526175; } .sb-list .is-off b { color: #526175; }
.sb-acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
@media (max-width: 1080px) { .sb-cols { grid-template-columns: minmax(0, 1fr); } .sb-cols aside { position: static; } .sb-cover { max-width: 460px; } }
@media (max-width: 560px) { .sb-fields { grid-template-columns: 1fr; } .sb-card { padding: 16px; } }
`;
