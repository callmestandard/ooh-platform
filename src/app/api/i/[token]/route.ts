import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { isAccountKey, loadPublicLink } from '@/lib/inventory-server';
import { emailInventoryRequest } from '@/lib/email';
import { rateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const runtime = 'nodejs';

// From a shared page: { open: true } counts a visit; anything else is a
// buyer's request, which goes to the owner and to our team.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Not available' }, { status: 500 });
  const body = await req.json().catch(() => ({}));

  if (body.open === true) {
    if (/^[0-9a-f]{32}$/.test(token) && rateLimit(`i-open:${ip}:${token}`, 3, 60 * 60_000)) await db.rpc('inventory_link_opened', { p_token: token });
    return NextResponse.json({ ok: true });
  }

  if (!rateLimit(`i-request:${ip}`, 8, 60 * 60_000)) return rateLimitResponse();
  const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  const name = clean(body.name, 120), contact = clean(body.contact, 160), company = clean(body.company, 160), message = clean(body.message, 1000);
  if (!name || !contact) return NextResponse.json({ error: 'Add your name and a phone number or email' }, { status: 400 });
  if (!contact.includes('@') && contact.replace(/\D/g, '').length < 7) return NextResponse.json({ error: 'That phone number looks too short' }, { status: 400 });

  const link = await loadPublicLink(token).catch(() => null);
  if (!link) return NextResponse.json({ error: 'This link is no longer available' }, { status: 404 });
  const board = body.boardId ? link.boards.find(b => b.id === body.boardId) : null;
  if (body.boardId && !board) return NextResponse.json({ error: 'That board is not on this page any more' }, { status: 400 });

  const { error } = await db.from('owner_inventory_requests').insert({
    link_id: link.id, owner_key: link.ownerKey, board_id: board?.id ?? null, board_name: board?.name ?? null,
    name, company: company || null, contact, message: message || null,
  });
  if (error) return NextResponse.json({ error: 'Not sent. Please try again.' }, { status: 500 });

  // The request is saved; a failed alert must not tell the buyer it wasn't.
  try {
    const { data: admins } = await db.from('profiles').select('id').eq('role', 'admin');
    const ownerId = isAccountKey(link.ownerKey) ? link.ownerKey : null;
    const adminPath = `/dashboard/admin/owners/share?owner=${encodeURIComponent(link.ownerKey)}`;
    const who = `${name}${company ? ` (${company})` : ''} asked about ${board?.name ?? 'boards'}`;
    await db.from('notifications').insert([
      ...(ownerId ? [{ recipient_role: 'owner', recipient_user_id: ownerId, type: 'new_booking', title: 'New request from your shared boards', body: who, link: '/dashboard/owner/share' }] : []),
      ...(admins ?? []).map(a => ({ recipient_role: 'admin', recipient_user_id: a.id, type: 'new_booking', title: `New request for ${link.brand.name}`, body: who, link: adminPath })),
    ]);
    const mail = async (id: string) => (await db.auth.admin.getUserById(id)).data.user?.email ?? null;
    const [ownerMail, ...adminMails] = await Promise.all([ownerId ? mail(ownerId) : link.brand.email, ...(admins ?? []).map(a => mail(a.id))]);
    const info = { owner: link.brand.name, board: board?.name ?? null, place: board?.place ?? null, name, company, contact, message };
    await Promise.all([
      ownerMail ? emailInventoryRequest(ownerMail, info, ownerId ? '/dashboard/owner/share' : null) : null,
      ...adminMails.filter((m): m is string => !!m && m !== ownerMail).map(m => emailInventoryRequest(m, info, adminPath)),
    ]);
  } catch (e) { console.error('[i/request] alert', e); }
  return NextResponse.json({ ok: true });
}
