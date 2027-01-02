'use client';

/** "Do you want buyers to see your price?": the question, and the owner's saved setting. */

import { useEffect, useId, useState } from 'react';
import { loadMyPriceChoice, saveMyPriceChoice, type PriceChoice } from '@/lib/price-choice';

type Option = { value: PriceChoice; title: string; text: string };
const OWNER: Option[] = [
  { value: true, title: 'Yes, show my prices', text: 'Buyers see your monthly price on your boards.' },
  { value: false, title: 'No, keep them private', text: 'Buyers see “Price on request” and ask for a quote.' },
];
const ADMIN: Option[] = [
  { value: null, title: 'Not asked yet', text: 'Prices stay hidden.' },
  { value: true, title: 'They said yes', text: 'Buyers see the monthly price.' },
  { value: false, title: 'They said no', text: 'Buyers see “Price on request”.' },
];

export default function PriceChoiceField({ legend, hint, value, onChange, admin = false, disabled = false }: {
  legend: string;
  hint?: string;
  /** undefined = nothing picked yet. */
  value: PriceChoice | undefined;
  onChange: (v: PriceChoice) => void;
  /** Adds "Not asked yet" and words the answers as the owner's reply. */
  admin?: boolean;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="pc" disabled={disabled} data-price-choice>
      <style>{CSS}</style>
      <legend>{legend}</legend>
      {hint && <p className="pc-hint">{hint}</p>}
      <div className={`pc-opts${admin ? ' is-three' : ''}`}>
        {(admin ? ADMIN : OWNER).map(o => (
          <label key={String(o.value)} className={value === o.value ? 'is-on' : ''}>
            <input type="radio" name={name} value={String(o.value)} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span><b>{o.title}</b><small>{o.text}</small></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The owner's setting above their boards. Hidden for team members who can't change it. */
export function MyPriceSetting() {
  const [value, setValue] = useState<PriceChoice | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMyPriceChoice().then(c => { if (!cancelled && c?.canChange) setValue(c.show); });
    return () => { cancelled = true; };
  }, []);

  if (value === undefined) return null;

  async function change(v: PriceChoice) {
    if (v === null || v === value) return;
    const before = value;
    setValue(v); setBusy(true); setNote(null);
    const err = await saveMyPriceChoice(v);
    setBusy(false);
    if (err) setValue(before);
    setNote(err ? { ok: false, text: `Not saved: ${err}` } : { ok: true, text: v ? 'Saved. Buyers can now see your prices.' : 'Saved. Your prices are private.' });
  }

  return (
    <div className="pc-card">
      <PriceChoiceField legend="Do you want buyers to see your prices?" hint={value === null ? 'Your prices are private until you answer. This covers all your boards.' : 'This covers all your boards.'}
        value={value} onChange={change} disabled={busy} />
      <p role="status" className={`pc-note${note && !note.ok ? ' is-bad' : ''}`}>{note?.text}</p>
    </div>
  );
}

const CSS = `
.pc { border: 0; margin: 0; padding: 0; min-width: 0; }
.pc legend { padding: 0; font-size: .875rem; font-weight: 600; color: #0F172A; }
.pc-hint { margin: 3px 0 0; font-size: .8125rem; color: #526175; line-height: 1.5; }
.pc-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; margin-top: 10px; }
.pc-opts.is-three { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
.pc-opts label { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1.5px solid #D5DFEA; border-radius: 10px; background: #fff; cursor: pointer; }
.pc-opts label:hover { border-color: #8FB0D3; }
.pc-opts label.is-on { border-color: #1B4F8A; background: #EFF5FC; }
.pc-opts label:focus-within { box-shadow: 0 0 0 3px rgba(27,79,138,.16); }
.pc:disabled label { cursor: default; opacity: .7; }
.pc-opts input { margin: 2px 0 0; width: 16px; height: 16px; accent-color: #1B4F8A; flex-shrink: 0; }
.pc-opts span { display: grid; gap: 2px; } .pc-opts b { font-size: .875rem; font-weight: 600; color: #0F172A; }
.pc-opts small { font-size: .75rem; color: #526175; line-height: 1.45; }
.pc-card { background: #fff; border: 1px solid #DCE6F0; border-radius: 12px; padding: 16px 18px; margin-bottom: 18px; }
.pc-note { margin: 10px 0 0; font-size: .8125rem; font-weight: 600; color: #047857; } .pc-note:empty { display: none; } .pc-note.is-bad { color: #B91C1C; }
`;
