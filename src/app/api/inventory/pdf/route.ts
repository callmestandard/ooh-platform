import { NextRequest, NextResponse } from 'next/server';
import { inventoryCaller, loadBoards, loadBrand } from '@/lib/inventory-server';
import { inventoryPdf, pdfResponse } from '@/lib/inventory-pdf';
import { rateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 120;

// The owner's (or our team's) PDF download. Same choices as a link, no link needed.
export async function POST(req: NextRequest) {
  const me = await inventoryCaller(req);
  if (!me) return NextResponse.json({ error: 'Only the owner or our team can do this' }, { status: 403 });
  if (!rateLimit(`inventory-pdf:${me.uid}`, 10, 10 * 60_000)) return rateLimitResponse();
  const b = await req.json().catch(() => ({}));
  const scope = b.scope === 'city' || b.scope === 'boards' ? b.scope : 'all';
  try {
    const [brand, boards] = await Promise.all([
      loadBrand(me.ownerKey),
      loadBoards({ ownerKey: me.ownerKey, scope, city: b.city, boardIds: Array.isArray(b.boardIds) ? b.boardIds.map(String) : [], showPrices: b.showPrices === true, byAdmin: me.admin }),
    ]);
    if (!boards.length) return NextResponse.json({ error: 'Pick at least one board' }, { status: 400 });
    const pdf = await inventoryPdf({ brand, boards, title: String(b.title ?? '').trim().slice(0, 120) || null, showPrices: boards.some(x => x.monthly), url: null });
    return pdfResponse(pdf, brand.name);
  } catch (e) {
    console.error('[inventory/pdf]', e);
    return NextResponse.json({ error: 'The PDF could not be made. Please try again.' }, { status: 500 });
  }
}
