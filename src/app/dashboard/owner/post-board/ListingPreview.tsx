'use client';

/** Beside the form: the card buyers will see, and the board drawn to scale. */

type Props = {
  name: string; place: string; format: string; photo: string | null;
  width: number; height: number; lit: boolean;
  /** What buyers see as the price. */
  price: string;
  checks: { label: string; done: boolean }[];
};

/** The board next to a 1.75 m person, so a swapped width and height is obvious. */
export function BoardScale({ width, height }: { width: number; height: number }) {
  if (!(width > 0 && height > 0)) return null;
  const PERSON = 1.75, CLEAR = Math.max(2.5, Math.min(6, height * 0.6));
  const totalH = height + CLEAR, totalW = width + 2.6;
  const s = Math.min(250 / totalW, 150 / totalH);
  const W = totalW * s, H = totalH * s, bw = width * s, bh = height * s, ph = PERSON * s, px = bw + 1.5 * s;
  return (
    <figure className="lp-scale" data-board-scale>
      <svg viewBox={`-2 -2 ${W + 4} ${H + 5}`} width={W + 4} height={H + 5} role="img" aria-label={`A board ${width} metres wide and ${height} metres tall, next to a person`}>
        <path d={`M${bw * 0.3} ${bh}V${H}M${bw * 0.7} ${bh}V${H}`} stroke="#0A1836" strokeWidth="3" />
        <rect width={bw} height={bh} rx="2" fill="#FFC21A" stroke="#0A1836" strokeWidth="2" />
        <circle cx={px} cy={H - ph * 0.88} r={Math.max(1.4, ph * 0.12)} fill="#1B4F8A" />
        <rect x={px - Math.max(1.2, ph * 0.13)} y={H - ph * 0.74} width={Math.max(2.4, ph * 0.26)} height={ph * 0.74} rx={ph * 0.1} fill="#1B4F8A" />
        <path d={`M-2 ${H + 1}H${W + 2}`} stroke="#94A3B8" strokeWidth="1.5" />
      </svg>
      <figcaption>
        {width} m wide, {height} m tall
        {height > width ? '. This board is taller than it is wide. Is that right?' : ''}
      </figcaption>
    </figure>
  );
}

export default function ListingPreview({ name, place, format, photo, width, height, lit, price, checks }: Props) {
  const spec = [format, width > 0 && height > 0 ? `${width}m × ${height}m` : null, lit ? 'Lit' : null].filter(Boolean).join(', ');
  return (
    <aside className="lp" aria-label="Preview of your listing" data-listing-preview>
      <p className="lp-title">What buyers will see</p>
      <div className="lp-card">
        <div className="lp-photo">
          {/* A local preview of the chosen file, so next/image has nothing to resize. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={photo} alt="" /> : <span>Your photo goes here</span>}
        </div>
        <div className="lp-body">
          <b className={name ? '' : 'todo'}>{name || 'Board name'}</b>
          <span className={place ? '' : 'todo'}>{place || 'Area, city'}</span>
          <span>{spec}</span>
          <span className="lp-price" data-preview-price>{price}</span>
        </div>
      </div>
      <ul className="lp-checks">
        {checks.map(c => (
          <li key={c.label} className={c.done ? 'done' : ''}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="7" fill={c.done ? '#047857' : 'none'} stroke={c.done ? '#047857' : '#94A3B8'} strokeWidth="1.5" />{c.done && <path d="m5 8.2 2 2 4-4.2" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}</svg>
            {c.label}<span className="lp-sr">{c.done ? ' (done)' : ' (not yet)'}</span>
          </li>
        ))}
      </ul>
      <style>{`
        .pb-wrap { max-width: 660px; margin: 0 auto; }
        .pb-cols { display: grid; gap: 24px; }
        .lp-title { margin: 0 0 10px; font-size: 0.875rem; font-weight: 700; color: #0F172A; }
        .lp-card { background: #fff; border: 1px solid #DCE6F0; border-radius: 12px; overflow: hidden; }
        .lp-photo { height: 160px; background: #EAF0F6; display: grid; place-items: center; color: #52667D; font-size: 0.8125rem; }
        .lp-photo img { width: 100%; height: 160px; object-fit: cover; display: block; }
        .lp-body { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 3px; font-size: 0.8125rem; color: #526175; overflow-wrap: anywhere; }
        .lp-body b { font-size: 0.9375rem; color: #0F172A; line-height: 1.3; }
        .lp-body .todo { color: #7C8DA1; font-weight: 500; }
        .lp-price { margin-top: 5px; color: #0F172A; font-weight: 700; }
        .lp-checks { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 8px; font-size: 0.8125rem; color: #526175; }
        .lp-checks li { display: flex; align-items: center; gap: 8px; } .lp-checks .done { color: #0F172A; }
        .lp-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
        .lp-scale { margin: 12px 0 0; padding: 16px 14px 12px; background: #EEF4FA; border-radius: 10px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
        .lp-scale svg { max-width: 100%; }
        .lp-scale figcaption { font-size: 0.8125rem; color: #334155; text-align: center; }
        @media (min-width: 1120px) {
          .pb-wrap { max-width: 980px; }
          .pb-cols { grid-template-columns: minmax(0, 1fr) 280px; align-items: start; }
          .lp { position: sticky; top: 0; }
        }
      `}</style>
    </aside>
  );
}
