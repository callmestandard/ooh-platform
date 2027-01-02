import sharp from 'sharp';
import { describeBoards, inkOn, onWhite, plain, type Brand, type SharedBoard } from './inventory';
import { isOurFile } from './inventory-server';

// An owner's boards as a branded PDF (A4 landscape): cover, list, then one
// page per board. Photos are shrunk so the file is easy to send on WhatsApp.
// The built-in PDF fonts have no ₦ glyph, so amounts are written "NGN".

const W = 842, H = 595, M = 40;
const DARK = '#0F172A', SLATE = '#526175', LINE = '#DCE6F0', SOFT = '#F1F5F9';
const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'https://ooh-platform-xi.vercel.app').replace(/\/$/, '');
const WIN = '‘’“”–—•…€™';

/** Letters the PDF fonts can't draw (e.g. "ọ", "ṣ") become their plain form instead of garbage. */
const t = (s: string) => [...s.replace(/₦/g, 'NGN ').replace(/\s+/g, ' ')].map(c => (c.charCodeAt(0) <= 0xff || WIN.includes(c) ? c : c.normalize('NFD').replace(/[^\x20-\xff]/g, ''))).join('');

async function getFile(url: string | null): Promise<Buffer | null> {
  if (!isOurFile(url)) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  } catch { return null; }
}

type Photo = { data: Buffer; w: number; h: number };
async function getPhoto(url: string | null, px: number, quality: number): Promise<Photo | null> {
  const raw = await getFile(url);
  if (!raw) return null;
  try {
    const { data, info } = await sharp(raw).rotate().resize(px, px, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { data, w: info.width, h: info.height };
  } catch { return null; }
}

async function pool<A, B>(items: A[], size: number, fn: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

export async function inventoryPdf({ brand, boards, title, showPrices, url }: {
  brand: Brand; boards: SharedBoard[]; title: string | null; showPrices: boolean;
  /** The live link, when the PDF comes from one. */
  url: string | null;
}): Promise<Buffer> {
  const many = boards.length > 40;
  const [PDFDocument, logoRaw, photos] = await Promise.all([
    import('pdfkit').then(m => m.default),
    getFile(brand.logoUrl),
    pool(boards, 8, b => getPhoto(b.photo, many ? 950 : 1200, many ? 62 : 72)),
  ]);
  const logo = logoRaw ? await sharp(logoRaw).png().toBuffer({ resolveWithObject: true }).catch(() => null) : null;

  const heading = title || 'Billboard locations';
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: t(`${brand.name}: ${heading}`), Author: t(brand.name) } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
  });
  const ink = inkOn(brand.color), strong = onWhite(brand.color);
  const contact = [brand.phone, brand.email, brand.website?.replace(/^https?:\/\//, '')].filter((x): x is string => !!x);

  /** Text that stops at a height instead of running off the page. */
  const put = (s: string, x: number, y: number, o: { w: number; size: number; bold?: boolean; color?: string; lines?: number; align?: 'left' | 'right'; link?: string }) => {
    doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size).fillColor(o.color ?? DARK);
    const text = t(s), lh = doc.currentLineHeight(true) + 1.5;
    const opts = { width: o.w, align: o.align ?? ('left' as const), lineGap: 1.5 };
    const h = Math.min(doc.heightOfString(text, opts), lh * (o.lines ?? 1));
    doc.text(text, x, y, { ...opts, height: h, ellipsis: true, ...(o.link ? { link: o.link } : {}) });
    return y + h;
  };
  const drawLogo = (x: number, y: number, w: number, h: number) => logo && doc.image(logo.data, x, y, { fit: [w, h], valign: 'center' });
  const footer = (page: string) => {
    doc.moveTo(M, H - 38).lineTo(W - M, H - 38).strokeColor(LINE).lineWidth(0.7).stroke();
    put([brand.name, ...contact].join('   ·   '), M, H - 27, { w: 500, size: 8, color: SLATE });
    put(`Made with OOH Platform   ·   ${page}`, W - M - 240, H - 27, { w: 240, size: 8, color: SLATE, align: 'right', link: SITE });
  };

  // Cover: the brand on the left, one of their boards on the right.
  const heroAt = photos.findIndex(p => p && p.w > p.h), hero = heroAt >= 0 ? photos[heroAt] : null;
  const split = hero ? 430 : W;
  doc.rect(0, 0, W, H).fill(brand.color);
  if (hero) { doc.save(); doc.rect(split, 0, W - split, H).clip(); doc.image(hero.data, split, 0, { cover: [W - split, H], align: 'center', valign: 'center' }); doc.restore(); }
  const cw = split - M * 2;
  let y = 64;
  if (logo) {
    const s = Math.min(180 / logo.info.width, 76 / logo.info.height), lw = logo.info.width * s, lh = logo.info.height * s;
    doc.roundedRect(M, y, lw + 32, lh + 28, 10).fill('#FFFFFF');
    doc.image(logo.data, M + 16, y + 14, { width: lw, height: lh });
    y += lh + 28;
  }
  y = Math.max(y + 48, 210);
  y = put(brand.name, M, y, { w: cw, size: 32, bold: true, color: ink, lines: 3 }) + 10;
  y = put(heading, M, y, { w: cw, size: 17, color: ink, lines: 2 }) + 6;
  put(describeBoards(boards), M, y, { w: cw, size: 12, color: ink, lines: 2 });
  let cy = H - 62 - contact.length * 17;
  for (const c of contact) cy = put(c, M, cy, { w: cw, size: 12, bold: true, color: ink }) + 2;
  put(new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), M, H - 48, { w: cw / 2, size: 9, color: ink });
  put('Made with OOH Platform', split - M - cw / 2, H - 48, { w: cw / 2, size: 9, color: ink, align: 'right', link: SITE });

  // The list.
  const price = (b: SharedBoard) => (b.monthly ? `NGN ${Math.round(b.monthly).toLocaleString('en-NG')}` : 'On request');
  const cols: [string, number, (b: SharedBoard, i: number) => string][] = showPrices
    ? [['No.', 34, (_, i) => String(i + 1)], ['Location', 326, b => b.name], ['City', 104, b => b.city ?? ''], ['Format', 94, b => b.format], ['Size', 94, b => b.size ?? ''], ['Per month', 110, price]]
    : [['No.', 34, (_, i) => String(i + 1)], ['Location', 400, b => b.name], ['City', 124, b => b.city ?? ''], ['Format', 104, b => b.format], ['Size', 100, b => b.size ?? '']];
  const PER = 20, listPages = boards.length > 1 ? Math.ceil(boards.length / PER) : 0;
  for (let p = 0; p < listPages; p++) {
    doc.addPage();
    put('All boards', M, 36, { w: 400, size: 20, bold: true });
    let x = M;
    for (const [h, w] of cols) { put(h, x, 74, { w: w - 10, size: 8.5, bold: true, color: SLATE }); x += w; }
    doc.moveTo(M, 89).lineTo(W - M, 89).strokeColor(strong).lineWidth(1.2).stroke();
    boards.slice(p * PER, (p + 1) * PER).forEach((b, i) => {
      const ry = 96 + i * 22; x = M;
      for (const [h, w, get] of cols) { put(get(b, p * PER + i), x, ry, { w: w - 10, size: 9.5, bold: h === 'Location' }); x += w; }
      doc.moveTo(M, ry + 16).lineTo(W - M, ry + 16).strokeColor(LINE).lineWidth(0.5).stroke();
    });
    footer(p ? `Boards, page ${p + 1}` : 'Boards');
  }

  // One page per board.
  const PX = M, PY = 76, PW = 510, PH = 458, SX = 578, SW = W - M - 578;
  boards.forEach((b, i) => {
    doc.addPage();
    if (logo) drawLogo(M, 24, 130, 36); else put(brand.name, M, 34, { w: 420, size: 13, bold: true, color: strong });
    put(`Board ${i + 1} of ${boards.length}`, W - M - 200, 37, { w: 200, size: 9, color: SLATE, align: 'right' });
    const ph = photos[i];
    if (ph) {
      const s = Math.min(PW / ph.w, PH / ph.h), w = ph.w * s, h = ph.h * s;
      doc.image(ph.data, PX + (PW - w) / 2, PY, { width: w, height: h });
    } else {
      doc.rect(PX, PY, PW, 300).fill(SOFT);
      put('Photo on request', PX + 24, PY + 24, { w: PW - 48, size: 12, color: SLATE });
    }
    let sy = PY;
    if (b.place) sy = put(b.place, SX, sy, { w: SW, size: 10, bold: true, color: strong, lines: 2 }) + 6;
    sy = put(b.name, SX, sy, { w: SW, size: 17, bold: true, lines: 6 }) + 8;
    if (b.address) sy = put(b.address, SX, sy, { w: SW, size: 9.5, color: SLATE, lines: 7 }) + 8;
    sy += 6;
    const facts: [string, string | null][] = [['Format', b.format], ['Size', b.size], ['Faces', b.faces ? String(b.faces) : null], ['Lighting', b.lit == null ? null : b.lit ? 'Lit at night' : 'Not lit'],
      ['Per month', showPrices ? price(b) : null]];
    for (const [k, v] of facts) {
      if (!v) continue;
      doc.moveTo(SX, sy).lineTo(SX + SW, sy).strokeColor(LINE).lineWidth(0.7).stroke();
      put(k, SX, sy + 8, { w: 70, size: 9.5, color: SLATE });
      put(v, SX + 74, sy + 8, { w: SW - 74, size: 10.5, bold: true });
      sy += 27;
    }
    if (b.map) {
      sy += 8;
      doc.roundedRect(SX, sy, 128, 28, 6).fill(brand.color);
      put('See it on the map', SX + 15, sy + 9, { w: 104, size: 10, bold: true, color: ink });
      doc.link(SX, sy, 128, 28, b.map);
    }
    if (url) put('Ask about this board', SX, H - 62, { w: SW, size: 10, bold: true, color: strong, link: `${url}#b-${b.id}` });
    footer(`Page ${1 + listPages + i + 1}`);
  });
  doc.end();
  return done;
}

/** Sent as a stream: Vercel limits ordinary responses to 4.5 MB. */
export function pdfResponse(pdf: Buffer, name: string): Response {
  const STEP = 256 * 1024;
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) { if (at >= pdf.length) { c.close(); return; } c.enqueue(new Uint8Array(pdf.subarray(at, at + STEP))); at += STEP; },
  });
  const file = plain(name).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Boards';
  return new Response(body, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file}-boards.pdf"`, 'Cache-Control': 'private, no-store' } });
}
