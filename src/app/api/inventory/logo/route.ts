import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { inventoryCaller, logoFolder } from '@/lib/inventory-server';

export const runtime = 'nodejs';

// Takes a logo (the raw file as the request body), checks it really is an
// image, trims empty edges, and stores a clean PNG. It becomes public on the
// owner's page and PDF once they save their brand.
export async function POST(req: NextRequest) {
  const me = await inventoryCaller(req);
  const db = getSupabaseAdmin();
  if (!me || !db) return NextResponse.json({ error: 'Only the owner or our team can do this' }, { status: 403 });
  const raw = Buffer.from(await req.arrayBuffer());
  if (!raw.length || raw.length > 4 * 1024 * 1024) return NextResponse.json({ error: 'Use a logo under 4 MB' }, { status: 400 });
  let png: Buffer;
  try {
    const { format } = await sharp(raw).metadata();
    if (!['png', 'jpeg', 'webp'].includes(format ?? '')) throw new Error('format');
    const upright = await sharp(raw).rotate().png().toBuffer();
    const trimmed = await sharp(upright).trim().toBuffer().catch(() => upright);
    png = await sharp(trimmed).resize(800, 400, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch {
    return NextResponse.json({ error: 'Use a PNG, JPG or WebP picture' }, { status: 400 });
  }
  const path = `${logoFolder(me.ownerKey)}/${Date.now()}.png`;
  const { error } = await db.storage.from('agency-logos').upload(path, png, { contentType: 'image/png', cacheControl: '31536000' });
  if (error) return NextResponse.json({ error: 'The logo did not upload. Please try again.' }, { status: 500 });
  return NextResponse.json({ url: db.storage.from('agency-logos').getPublicUrl(path).data.publicUrl });
}
