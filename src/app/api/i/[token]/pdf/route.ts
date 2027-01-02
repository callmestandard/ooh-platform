import { NextRequest, NextResponse } from 'next/server';
import { loadPublicLink } from '@/lib/inventory-server';
import { inventoryPdf, pdfResponse } from '@/lib/inventory-pdf';
import { inventoryPath } from '@/lib/inventory';
import { rateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 120;

// The PDF of one shared link, for whoever holds the link.
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!rateLimit(`i-pdf:${ip}`, 6, 10 * 60_000)) return rateLimitResponse();
  try {
    const link = await loadPublicLink(token);
    if (!link) return NextResponse.json({ error: 'This link is no longer available' }, { status: 404 });
    const pdf = await inventoryPdf({ ...link, url: `${req.nextUrl.origin}${inventoryPath(link.brand.name, token)}` });
    return pdfResponse(pdf, link.brand.name);
  } catch (e) {
    console.error('[i/pdf]', e);
    return NextResponse.json({ error: 'The PDF could not be made. Please try again.' }, { status: 500 });
  }
}
