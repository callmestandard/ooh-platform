import { createHash } from 'crypto';
import type { NextRequest } from 'next/server';
import { requireAuth } from './require-auth';
import { getSupabaseAdmin } from './supabase-admin';
import { displayName } from './display-name';
import { boardFormatLabel } from './board-formats';
import { DEFAULT_COLOR, type Brand, type Scope, type SharedBoard } from './inventory';

// Server side of "Share my boards" (072). It uses the service role, so every
// entry point decides who is asking first: inventoryCaller() for the
// dashboard, a link's own token for the public page.

const db = () => { const c = getSupabaseAdmin(); if (!c) throw new Error('Supabase is not configured'); return c; };

export const isAccountKey = (key: string) => /^[0-9a-f-]{36}$/.test(key);
const storageBase = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`;
/** Files are only ever fetched from our own storage. */
export const isOurFile = (url: string | null | undefined): url is string => !!url && url.startsWith(storageBase());
export const logoFolder = (key: string) => `owners/${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;

export type Caller = { uid: string; admin: boolean; ownerKey: string };

/** An owner (or their team admin) for their own company, or our team for the owner named in ?owner=. */
export async function inventoryCaller(req: NextRequest): Promise<Caller | null> {
  const user = await requireAuth(req);
  if (!user) return null;
  const { data: me } = await db().from('profiles').select('role, is_suspended').eq('id', user.id).maybeSingle();
  if (!me || me.is_suspended) return null;
  const wanted = req.nextUrl.searchParams.get('owner');
  if (me.role === 'admin') {
    if (!wanted || wanted.length > 220) return null;
    const { data: known } = await db().from('media_owners').select('id').eq('owner_key', wanted).maybeSingle();
    if (!known && isAccountKey(wanted)) {
      const { data: p } = await db().from('profiles').select('id').eq('id', wanted).eq('role', 'owner').maybeSingle();
      if (!p) return null;
    } else if (!known) return null;
    return { uid: user.id, admin: true, ownerKey: wanted };
  }
  const { data: company } = await db().rpc('owner_company_of', { p_uid: user.id });
  if (!company) return null;
  const { data: ok } = await db().rpc('is_owner_admin', { p_owner_id: company, p_uid: user.id });
  return ok ? { uid: user.id, admin: false, ownerKey: company as string } : null;
}

/** The saved brand, or a plain one from the company name. `saved` is false until the owner saves it. */
export async function loadBrand(key: string): Promise<Brand & { saved: boolean }> {
  const { data: b, error } = await db().from('owner_brands').select('name, logo_url, color, phone, email, website').eq('owner_key', key).maybeSingle();
  if (error) throw new Error(error.message);
  if (b) return { name: b.name, logoUrl: b.logo_url, color: b.color, phone: b.phone, email: b.email, website: b.website, saved: true };
  const { data: m } = await db().from('media_owners').select('name').eq('owner_key', key).maybeSingle();
  let name = m?.name as string | undefined;
  if (!name && isAccountKey(key)) {
    const { data: p } = await db().from('profiles').select('company_name, full_name').eq('id', key).maybeSingle();
    name = p?.company_name || p?.full_name;
  }
  return { name: displayName(name) || 'Media owner', logoUrl: null, color: DEFAULT_COLOR, phone: null, email: null, website: null, saved: false };
}

/** Whether the owner said buyers may see prices (071). Not asked counts as no. */
export async function ownerSaidYes(key: string): Promise<boolean> {
  const { data } = await db().from('owner_price_choices').select('show_prices').eq('owner_key', key).maybeSingle();
  return data?.show_prices === true;
}

type Pick = { ownerKey: string; scope: Scope; city?: string | null; boardIds?: string[] | null; showPrices: boolean; byAdmin: boolean };
type Row = {
  id: string; name: string; area: string | null; city: string | null; state: string | null; address: string | null; format: string | null;
  width: number | null; height: number | null; face_count: number | null; illuminated: boolean | null; photo_urls: string[] | null; latitude: number | null; longitude: number | null;
};

const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, '') === b.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The boards on a link or PDF. Always re-checked against what the owner has today. */
export async function loadBoards(p: Pick): Promise<SharedBoard[]> {
  const { data: owned, error } = await db().rpc('owner_inventory_boards', { p_owner_key: p.ownerKey });
  if (error) throw new Error(error.message);
  let ids = (owned ?? []) as string[];
  if (p.scope === 'boards') { const keep = new Set(p.boardIds ?? []); ids = ids.filter(i => keep.has(i)); }
  const rows: Row[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error: e } = await db().from('boards')
      .select('id, name, area, city, state, address, format, width, height, face_count, illuminated, photo_urls, latitude, longitude').in('id', ids.slice(i, i + 100));
    if (e) throw new Error(e.message);
    rows.push(...(data as Row[]));
  }
  const picked = p.scope === 'city' ? rows.filter(r => r.city === p.city) : rows;
  const prices: Record<string, number> = {};
  if (picked.length && p.showPrices && (!p.byAdmin || await ownerSaidYes(p.ownerKey))) {
    const { data, error: e } = await db().rpc('owner_inventory_prices', { p_board_ids: picked.map(r => r.id) });
    if (e) throw new Error(e.message);
    for (const r of (data ?? []) as { board_id: string; monthly: number }[]) prices[r.board_id] = Number(r.monthly);
  }
  const inCity: Record<string, number> = {};
  for (const r of picked) inCity[r.city ?? ''] = (inCity[r.city ?? ''] ?? 0) + 1;
  return picked.map(r => {
    const name = displayName(r.name), address = r.address ? displayName(r.address) : null;
    return {
      id: r.id, name, city: r.city,
      place: [r.area, r.city, r.state && r.state !== r.city ? r.state : null].filter(Boolean).join(', '),
      address: address && !same(address, name) ? address : null,
      format: r.format ? boardFormatLabel(r.format) : 'Billboard',
      size: r.width && r.height ? `${r.width}m × ${r.height}m` : null,
      faces: r.face_count && r.face_count > 1 ? r.face_count : null, lit: r.illuminated,
      photo: r.photo_urls?.find(Boolean) ?? null,
      map: r.latitude != null && r.longitude != null ? `https://www.google.com/maps/search/?api=1&query=${r.latitude},${r.longitude}` : null,
      monthly: prices[r.id] ?? null,
    };
    // Biggest city first; in each city, boards with a photo first.
  }).sort((a, b) => inCity[b.city ?? ''] - inCity[a.city ?? ''] || (a.city ?? '~').localeCompare(b.city ?? '~') || Number(!a.photo) - Number(!b.photo) || a.name.localeCompare(b.name));
}

export type PublicLink = { id: string; ownerKey: string; title: string | null; showPrices: boolean; brand: Brand; boards: SharedBoard[] };

/** One live link by its token, or null when it is unknown, withdrawn or has no boards left. */
export async function loadPublicLink(token: string | null): Promise<PublicLink | null> {
  if (!token || !/^[0-9a-f]{32}$/.test(token)) return null;
  const { data: l, error } = await db().from('owner_inventory_links')
    .select('id, owner_key, title, scope, city, board_ids, show_prices, by_admin, revoked_at').eq('token', token).maybeSingle();
  if (error) throw new Error(error.message);
  if (!l || l.revoked_at) return null;
  const [{ saved: _saved, ...brand }, boards] = await Promise.all([
    loadBrand(l.owner_key),
    loadBoards({ ownerKey: l.owner_key, scope: l.scope, city: l.city, boardIds: l.board_ids, showPrices: l.show_prices, byAdmin: l.by_admin }),
  ]);
  void _saved;
  return boards.length ? { id: l.id, ownerKey: l.owner_key, title: l.title, showPrices: boards.some(b => b.monthly), brand, boards } : null;
}
