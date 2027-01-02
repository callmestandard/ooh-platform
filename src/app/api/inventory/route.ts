import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { inventoryCaller, isAccountKey, loadBoards, loadBrand, logoFolder, ownerSaidYes } from '@/lib/inventory-server';

export const runtime = 'nodejs';

// "Share my boards" for the dashboard (072): the owner for their own boards,
// our team for any owner with ?owner=<key>.

const LINK = 'id, token, title, scope, city, board_ids, show_prices, created_at, revoked_at, open_count, last_opened_at';
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const UUID = /^[0-9a-f-]{36}$/;

export async function GET(req: NextRequest) {
  const me = await inventoryCaller(req);
  const db = getSupabaseAdmin();
  if (!me || !db) return fail('Only the owner or our team can open this', 403);
  try {
    const key = me.ownerKey;
    const [brand, boards, links, requests, saidYes, account] = await Promise.all([
      loadBrand(key),
      loadBoards({ ownerKey: key, scope: 'all', showPrices: false, byAdmin: me.admin }),
      db.from('owner_inventory_links').select(LINK).eq('owner_key', key).order('created_at', { ascending: false }).limit(50),
      db.from('owner_inventory_requests').select('id, board_name, name, company, contact, message, status, created_at').eq('owner_key', key).order('created_at', { ascending: false }).limit(50),
      ownerSaidYes(key),
      isAccountKey(key) ? db.from('profiles').select('phone, email').eq('id', key).maybeSingle() : null,
    ]);
    if (links.error || requests.error) throw new Error((links.error ?? requests.error)!.message);
    // First visit: fill in what we already have. It is shown to the owner, and public only once saved.
    if (!brand.saved && account?.data) { brand.phone = account.data.phone ?? null; brand.email = account.data.email ?? null; }
    return NextResponse.json({
      admin: me.admin, brand, links: links.data, requests: requests.data, canShowPrices: !me.admin || saidYes,
      boards: boards.map(b => ({ id: b.id, name: b.name, city: b.city, photo: b.photo, format: b.format })),
    });
  } catch (e) {
    console.error('[inventory]', e);
    return fail('Could not load. Please try again.', 500);
  }
}

export async function POST(req: NextRequest) {
  const me = await inventoryCaller(req);
  const db = getSupabaseAdmin();
  if (!me || !db) return fail('Only the owner or our team can do this', 403);
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return fail('Nothing was sent');
  const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max) || null;

  if (body.action === 'brand') {
    const name = text(body.name, 120), color = String(body.color ?? ''), email = text(body.email, 160), phone = text(body.phone, 40), logo = text(body.logoUrl, 500);
    let website = text(body.website, 190);
    if (!name) return fail('Add your company name');
    if (!/^#[0-9a-f]{6}$/i.test(color)) return fail('Pick a brand colour');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('That email address doesn’t look right');
    if (phone && phone.replace(/\D/g, '').length < 7) return fail('That phone number looks too short');
    if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
    if (website && !URL.canParse(website)) return fail('That website address doesn’t look right');
    const folder = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/agency-logos/${logoFolder(me.ownerKey)}/`;
    if (logo && !logo.startsWith(folder)) return fail('Please upload the logo again');
    const { error } = await db.from('owner_brands').upsert({
      owner_key: me.ownerKey, name, color: color.toUpperCase(), email, phone, website, logo_url: logo, updated_by: me.uid, updated_at: new Date().toISOString(),
    });
    return error ? fail('Not saved. Please try again.', 500) : NextResponse.json({ ok: true });
  }

  if (body.action === 'link') {
    const scope = body.scope;
    if (scope !== 'all' && scope !== 'city' && scope !== 'boards') return fail('Choose which boards to share');
    const city = scope === 'city' ? text(body.city, 120) : null;
    const boardIds = scope === 'boards' && Array.isArray(body.boardIds) ? [...new Set(body.boardIds.map(String))].filter(i => UUID.test(i)).slice(0, 500) : null;
    const showPrices = body.showPrices === true;
    if (showPrices && me.admin && !await ownerSaidYes(me.ownerKey)) return fail('This owner has not said yes to showing prices');
    const boards = await loadBoards({ ownerKey: me.ownerKey, scope, city, boardIds, showPrices: false, byAdmin: me.admin }).catch(() => null);
    if (!boards) return fail('Could not create the link. Please try again.', 500);
    if (!boards.length) return fail('Pick at least one board');
    const { data, error } = await db.from('owner_inventory_links').insert({
      owner_key: me.ownerKey, title: text(body.title, 120), scope, city, board_ids: scope === 'boards' ? boards.map(b => b.id) : null,
      show_prices: showPrices, by_admin: me.admin, created_by: me.uid,
    }).select(LINK).single();
    return error ? fail('Could not create the link. Please try again.', 500) : NextResponse.json({ link: data });
  }

  const id = String(body.id ?? '');
  if (!UUID.test(id)) return fail('Not found', 404);
  if (body.action === 'withdraw') {
    const { data, error } = await db.from('owner_inventory_links').update({ revoked_at: new Date().toISOString() }).eq('id', id).eq('owner_key', me.ownerKey).is('revoked_at', null).select('id');
    return error || !data?.length ? fail('Not withdrawn. Refresh and try again.', 400) : NextResponse.json({ ok: true });
  }
  if (body.action === 'handled') {
    const { data, error } = await db.from('owner_inventory_requests').update({ status: 'handled' }).eq('id', id).eq('owner_key', me.ownerKey).select('id');
    return error || !data?.length ? fail('Not saved. Refresh and try again.', 400) : NextResponse.json({ ok: true });
  }
  return fail('Unknown action');
}
