import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { ownerContactKey, cleanContact, cleanEmail } from '@/lib/owner-contacts';
import { requireAuth, unauthorized } from '@/lib/require-auth';
import { isCityCentrePin } from '@/lib/import-match';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

type InsertRow = {
  name: string;
  address?: string;
  city: string;
  area?: string;
  state?: string;
  illuminated?: boolean | null;
  format: string;
  width?: number | null;
  height?: number | null;
  asking_rate: number | null;
  latitude?: number | null;
  longitude?: number | null;
  notes?: string;
  // Sent by the admin "Add a board" form (one board with photos).
  photo_urls?: string[];
  face_count?: number;
  available_from?: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
  /** Saved on the owner's sales contact (admin import); boards have no email column. */
  contact_email?: string | null;
  /** Admin only: the brand on the board now and when their campaign ends (YYYY-MM-DD). */
  current_brand?: string | null;
  brand_ends_on?: string | null;
};

// Only photos uploaded to our own board-photos bucket are accepted.
const PHOTO_PREFIX = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/board-photos/`;

/** Sent by our team when importing a deck or list on someone's behalf. */
type AdminImport = {
  /** The owner account the boards belong to, or null for "no account yet" (claimable). */
  ownerId: string | null;
  /** The owner's name when they have no account yet (admin-only record). */
  ownerName?: string | null;
  /** Where the records came from, e.g. "Sule Outdoor deck, Oct 2026". */
  source: string;
  verification: 'pending' | 'verified';
};

/**
 * Insert boards so that one bad row never loses the others. The whole batch is
 * tried in one go (fast path); if the database rejects it, each row is tried on
 * its own. Returns, in the order sent, the new id or null, and the reason for
 * every row that was not saved (by its position in `payload`).
 */
async function insertEach(payload: Record<string, unknown>[]): Promise<{ ids: (string | null)[]; failed: { index: number; error: string }[] }> {
  const { data, error } = await supabaseAdmin.from('boards').insert(payload).select('id');
  if (!error && data && data.length === payload.length) {
    return { ids: data.map(d => d.id as string), failed: [] };
  }
  if (error) console.error('[import-boards] batch rejected, saving row by row:', error.message);
  const ids: (string | null)[] = [];
  const failed: { index: number; error: string }[] = [];
  for (let i = 0; i < payload.length; i++) {
    const { data: one, error: oneError } = await supabaseAdmin.from('boards').insert(payload[i]).select('id').single();
    if (oneError || !one) {
      ids.push(null);
      failed.push({ index: i, error: friendlyDbError(oneError?.message) });
    } else {
      ids.push(one.id as string);
    }
  }
  return { ids, failed };
}

/** Database messages in words an owner can act on. */
function friendlyDbError(msg?: string): string {
  if (!msg) return 'the server could not save this board';
  if (/format/i.test(msg) && /check|enum|invalid input/i.test(msg)) return 'board type is not one we recognise';
  if (/latitude|longitude/i.test(msg)) return 'the GPS position is not valid';
  if (/invalid input syntax for type (double|numeric|integer|real|bigint)/i.test(msg)) return 'a number field (size, faces, rate or GPS) contains text';
  if (/invalid input syntax for type date/i.test(msg)) return 'a date is not in a format we can read';
  if (/value too long/i.test(msg)) return 'one of the fields is too long';
  if (/null value/i.test(msg)) return 'a required field is empty';
  return msg.slice(0, 160);
}

/** A re-uploaded board that replaces the details of one already listed. */
type UpdateRow = { id: string; row: InsertRow };

/**
 * The import this batch belongs to (migration 068). The page sends file details
 * with its first batch and gets an id back; later batches send that id.
 */
type ImportBatchMeta = { id?: string; fileName?: string; fileKind?: string; totalRows?: number };

/**
 * The import record to add this batch to, or null if there is none (e.g. 068
 * not applied yet). Only the person who started an import can add to it, and
 * only while it is still running. Called after the caller has been authorised.
 */
async function resolveBatch(
  uid: string,
  meta: ImportBatchMeta | undefined,
  who: { ownerId: string | null; ownerName?: string | null; byAdmin: boolean; source?: string | null },
): Promise<string | null> {
  if (!meta || typeof meta !== 'object') return null;
  if (meta.id) {
    if (!UUID.test(String(meta.id))) return null;
    const { data } = await supabaseAdmin.from('import_batches').select('id').eq('id', meta.id)
      .eq('created_by', uid).eq('status', 'in_progress').maybeSingle();
    return (data as { id: string } | null)?.id ?? null;
  }
  const kind = ['spreadsheet', 'deck', 'form'].includes(String(meta.fileKind)) ? String(meta.fileKind) : null;
  const total = Number.isInteger(meta.totalRows) && meta.totalRows! >= 0 ? Math.min(meta.totalRows!, 100000) : 0;
  const { data, error } = await supabaseAdmin.from('import_batches').insert({
    owner_id: who.ownerId,
    owner_name: who.ownerId ? null : String(who.ownerName ?? '').trim().slice(0, 200) || null,
    created_by: uid,
    by_admin: who.byAdmin,
    source: String(who.source ?? '').trim().slice(0, 200) || null,
    file_name: String(meta.fileName ?? '').trim().slice(0, 255) || null,
    file_kind: kind,
    total_rows: total,
  }).select('id').single();
  if (error) { console.error('[import-boards] import record not started:', error.message); return null; }
  return (data as { id: string }).id;
}

/** Add this batch's saved boards to the import record's totals. */
async function addToBatch(id: string | null, inserted: number, updated: number) {
  if (!id || (!inserted && !updated)) return;
  const { data } = await supabaseAdmin.from('import_batches').select('inserted, updated').eq('id', id).single();
  const cur = data as { inserted: number; updated: number } | null;
  if (!cur) return;
  await supabaseAdmin.from('import_batches')
    .update({ inserted: cur.inserted + inserted, updated: cur.updated + updated }).eq('id', id);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorized();

  try {
    const { rows: sent, admin, updates: sentUpdates, importBatch } = (await req.json()) as { rows?: InsertRow[]; admin?: AdminImport; updates?: UpdateRow[]; importBatch?: ImportBatchMeta };
    const rows = Array.isArray(sent) ? sent : [];
    const updates = Array.isArray(sentUpdates) ? sentUpdates.filter(u => u && UUID.test(String(u.id)) && u.row) : [];
    if (rows.length === 0 && updates.length === 0) {
      return NextResponse.json({ error: 'No rows provided' }, { status: 400 });
    }

    if (admin) {
      // The role is checked here too, before an import record is opened.
      const { data: me } = await supabaseAdmin.from('profiles').select('role').eq('id', user.id).maybeSingle();
      if ((me as { role?: string } | null)?.role !== 'admin') {
        return NextResponse.json({ error: 'Only admins can import on behalf of others' }, { status: 403 });
      }
      const batchId = await resolveBatch(user.id, importBatch, { ownerId: admin.ownerId ?? null, ownerName: admin.ownerName, byAdmin: true, source: admin.source });
      const added = rows.length ? await adminImport(user.id, rows, admin, batchId) : NextResponse.json({ inserted: 0, ids: [] });
      const addedBody = await added.clone().json().catch(() => ({}));
      if (!updates.length || !added.ok) {
        await addToBatch(batchId, addedBody.inserted ?? 0, 0);
        return NextResponse.json({ ...addedBody, importBatchId: batchId }, { status: added.status });
      }
      const res = await updateBoards(user.id, updates, { admin });
      await addToBatch(batchId, addedBody.inserted ?? 0, res.updated);
      return NextResponse.json({ ...addedBody, ...res, importBatchId: batchId }, { status: res.error && !res.updated ? 500 : 200 });
    }

    // Stamp ownership from the auth session — never trust a client-sent owner_id.
    // A marketer or owner admin imports on behalf of their owner company
    // (migration 035); a marketer's rows are assigned to them.
    const { data: company } = await supabaseAdmin.rpc('owner_company_of', { p_uid: user.id });
    // Only a board owner or a member of an owner's team may import. Without
    // this, any signed-in account could create boards under its own name.
    const ownerId = company as string | null;
    if (!ownerId) {
      return NextResponse.json({ error: 'Only board owners and their teams can import boards' }, { status: 403 });
    }
    const { data: isAdmin } = ownerId === user.id ? { data: true } : await supabaseAdmin.rpc('is_owner_admin', { p_owner_id: ownerId, p_uid: user.id });
    const batchId = await resolveBatch(user.id, importBatch, { ownerId, byAdmin: false });
    const updated = updates.length ? await updateBoards(user.id, updates, { ownerId, ownerAdmin: !!isAdmin }) : { updated: 0 };
    if (!rows.length) {
      await addToBatch(batchId, 0, updated.updated);
      return NextResponse.json({ inserted: 0, ...updated, importBatchId: batchId }, { status: updated.error && !updated.updated ? 500 : 200 });
    }
    // Boards only show as "Partner verified" once our team has approved the
    // owner (migration 050). Before that, or if the check fails, they start pending.
    const { data: approval } = await supabaseAdmin.from('owner_approvals').select('owner_id').eq('owner_id', ownerId).maybeSingle();
    const approved = !!approval;

    const payload = rows.map(r => ({
      name: String(r.name).trim(),
      address: String(r.address ?? '').trim() || null,
      city: String(r.city ?? '').trim() || null,
      area: String(r.area ?? '').trim() || null,
      state: String(r.state ?? '').trim() || null,
      format: r.format,
      width: r.width ?? null,
      height: r.height ?? null,
      // moved into the private rate card by the database; null = quote on request
      asking_rate: Number(r.asking_rate) > 0 ? Number(r.asking_rate) : null,
      latitude: r.latitude ?? null,
      longitude: r.longitude ?? null,
      notes: String(r.notes ?? '').trim() || null,
      status: 'available',
      owner_id: ownerId,
      created_by: user.id,
      assigned_marketer_id: isAdmin ? null : user.id,
      face_count: 1,
      // unknown stays unknown — never default to "not illuminated"
      illuminated: typeof r.illuminated === 'boolean' ? r.illuminated : null,
      // This route runs as the service role, which the 042 trigger trusts to set this.
      verification_status: approved ? 'partner_verified' : 'pending',
      last_verified_at: approved ? new Date().toISOString() : null,
      ...(batchId ? { import_batch_id: batchId } : {}),
    }));

    const { ids, failed } = await insertEach(payload);
    const inserted = ids.filter(Boolean).length;
    await addToBatch(batchId, inserted, updated.updated);
    if (!inserted && failed.length) {
      return NextResponse.json({ inserted: 0, ...updated, failedRows: failed, error: failed[0].error, importBatchId: batchId }, { status: 500 });
    }
    return NextResponse.json({ inserted, ...updated, ...(failed.length ? { failedRows: failed } : {}), importBatchId: batchId });
  } catch (err) {
    console.error('[import-boards]', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

/**
 * Finish an import: record the rows that were not saved (with reasons) and the
 * final status. Only the person who started it may finish it, once.
 * Body: { importBatchId, failedRows: [{ row_no, name, city, reason }], cancelled? }
 */
export async function PATCH(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorized();
  try {
    const { importBatchId, failedRows, cancelled } = (await req.json()) as {
      importBatchId?: string; failedRows?: { row_no?: unknown; name?: unknown; city?: unknown; reason?: unknown }[]; cancelled?: boolean;
    };
    if (!importBatchId || !UUID.test(String(importBatchId))) return NextResponse.json({ error: 'Unknown import' }, { status: 400 });
    const { data: batch } = await supabaseAdmin.from('import_batches').select('id, inserted, updated')
      .eq('id', importBatchId).eq('created_by', user.id).eq('status', 'in_progress').maybeSingle();
    const b = batch as { id: string; inserted: number; updated: number } | null;
    if (!b) return NextResponse.json({ error: 'This import is not open' }, { status: 404 });

    const list = (Array.isArray(failedRows) ? failedRows : []).slice(0, 2000).map(f => ({
      row_no: Number.isFinite(Number(f?.row_no)) ? Number(f.row_no) : null,
      name: String(f?.name ?? '').slice(0, 200),
      city: String(f?.city ?? '').slice(0, 100),
      reason: String(f?.reason ?? '').slice(0, 400),
    }));
    const failedCount = Array.isArray(failedRows) ? failedRows.length : 0;
    const saved = b.inserted + b.updated;
    const status = cancelled ? 'cancelled' : !saved && failedCount ? 'failed' : failedCount ? 'partial' : 'completed';
    const { error } = await supabaseAdmin.from('import_batches').update({
      status, failed: failedCount, failed_rows: list, finished_at: new Date().toISOString(),
    }).eq('id', b.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, status });
  } catch (err) {
    console.error('[import-boards PATCH]', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

/**
 * Undo an import (migration 070 holds the rules): deletes the boards it created
 * that nobody has used since, keeps the rest with a reason, and removes the
 * deleted boards' uploaded photos. Body: { importBatchId }
 */
export async function DELETE(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorized();
  try {
    const { importBatchId } = (await req.json().catch(() => ({}))) as { importBatchId?: string };
    if (!importBatchId || !UUID.test(String(importBatchId))) return NextResponse.json({ error: 'Unknown import' }, { status: 400 });
    const { data, error } = await supabaseAdmin.rpc('rollback_import', { p_batch: importBatchId, p_actor: user.id });
    if (error) {
      const status = error.code === 'P0002' ? 404 : error.code === '42501' ? 403 : error.code === '55000' ? 409 : 500;
      return NextResponse.json({ error: status === 500 ? 'Could not undo this import. Please try again.' : error.message }, { status });
    }
    const res = data as { deleted: number; kept: { id: string; name: string; city: string | null; reason: string }[]; photos: string[] };
    // Photos only the deleted boards used. A failure here leaves an unused file, nothing worse.
    const paths = (res.photos ?? []).filter(u => u.startsWith(PHOTO_PREFIX)).map(u => decodeURIComponent(u.slice(PHOTO_PREFIX.length)));
    for (let i = 0; i < paths.length; i += 100) {
      const { error: rmErr } = await supabaseAdmin.storage.from('board-photos').remove(paths.slice(i, i + 100));
      if (rmErr) console.error('[import-boards DELETE] photo cleanup', rmErr.message);
    }
    return NextResponse.json({ deleted: res.deleted, kept: res.kept ?? [] });
  } catch (err) {
    console.error('[import-boards DELETE]', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

function boardFields(r: InsertRow) {
  return {
    name: String(r.name).trim(),
    address: String(r.address ?? '').trim() || null,
    city: String(r.city ?? '').trim() || null,
    area: String(r.area ?? '').trim() || null,
    state: String(r.state ?? '').trim() || null,
    format: r.format,
    width: r.width ?? null,
    height: r.height ?? null,
    asking_rate: Number(r.asking_rate) > 0 ? Number(r.asking_rate) : null,
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
    notes: String(r.notes ?? '').trim() || null,
    status: 'available',
    face_count: Number.isInteger(r.face_count) && r.face_count! >= 1 && r.face_count! <= 10 ? r.face_count : 1,
    illuminated: typeof r.illuminated === 'boolean' ? r.illuminated : null,
    photo_urls: (() => {
      const ok = Array.isArray(r.photo_urls) ? r.photo_urls.filter(u => typeof u === 'string' && u.startsWith(PHOTO_PREFIX)).slice(0, 5) : [];
      return ok.length ? ok : null;
    })(),
    available_from: typeof r.available_from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.available_from) ? r.available_from : null,
    contact_name: String(r.contact_name ?? '').trim().slice(0, 120) || null,
    contact_phone: String(r.contact_phone ?? '').trim().slice(0, 40) || null,
  };
}

// Admin import: our team loads inventory from a deck or list. The caller's
// role is checked here, not trusted from the client.
async function adminImport(uid: string, rows: InsertRow[], admin: AdminImport, batchId: string | null = null) {
  const { data: me } = await supabaseAdmin.from('profiles').select('role').eq('id', uid).maybeSingle();
  if ((me as { role?: string } | null)?.role !== 'admin') {
    return NextResponse.json({ error: 'Only admins can import on behalf of others' }, { status: 403 });
  }
  const source = String(admin.source ?? '').trim();
  if (!source) return NextResponse.json({ error: 'Say where these boards came from' }, { status: 400 });
  if (admin.verification !== 'pending' && admin.verification !== 'verified') {
    return NextResponse.json({ error: 'Invalid verification status' }, { status: 400 });
  }
  let ownerId: string | null = null;
  if (admin.ownerId) {
    const { data: owner } = await supabaseAdmin.from('profiles').select('id, role').eq('id', admin.ownerId).maybeSingle();
    if ((owner as { role?: string } | null)?.role !== 'owner') {
      return NextResponse.json({ error: 'That account is not a media owner' }, { status: 400 });
    }
    ownerId = admin.ownerId;
  }
  const payload = rows.map(r => ({
    ...boardFields(r),
    owner_id: ownerId,
    created_by: uid,
    assigned_marketer_id: null,
    source: source.slice(0, 200),
    verification_status: admin.verification,
    last_verified_at: admin.verification === 'verified' ? new Date().toISOString() : null,
    ...(batchId ? { import_batch_id: batchId } : {}),
  }));
  const { ids: idsInOrder, failed } = await insertEach(payload);
  if (!idsInOrder.some(Boolean) && failed.length) {
    return NextResponse.json({ inserted: 0, failedRows: failed, error: failed[0].error }, { status: 500 });
  }
  // Keep each saved id beside the row it came from (some rows may have failed).
  const saved = idsInOrder.map((id, i) => ({ id, row: rows[i] })).filter((s): s is { id: string; row: InsertRow } => !!s.id);
  const ids = saved.map(s => s.id);
  // Remember who owns boards whose owner has no account yet (admins only see this).
  const ownerName = ownerId ? '' : String(admin.ownerName ?? '').trim().slice(0, 200);
  if (ownerName && ids.length) {
    const { error: nameError } = await supabaseAdmin.from('board_owner_names').upsert(
      ids.map(id => ({ board_id: id, owner_name: ownerName, updated_by: uid, updated_at: new Date().toISOString() })),
    );
    if (nameError) console.error('[import-boards admin] owner name', nameError);
  }
  // The brand on each board now (admins only, migration 049).
  const brands = saved.map(({ id, row }) => {
    const brand = String(row?.current_brand ?? '').trim().slice(0, 120) || null;
    const end = String(row?.brand_ends_on ?? '').trim();
    const endsOn = /^\d{4}-\d{2}-\d{2}$/.test(end) && !Number.isNaN(Date.parse(end)) ? end : null;
    return brand || endsOn ? { board_id: id, brand, ends_on: endsOn, updated_by: uid, updated_at: new Date().toISOString() } : null;
  }).filter(Boolean);
  if (brands.length) {
    const { error: brandError } = await supabaseAdmin.from('board_current_brand').upsert(brands);
    if (brandError) console.error('[import-boards admin] current brand', brandError);
  }
  // Remember the sales contacts used, so they can be picked next time for this owner.
  const key = ownerContactKey(ownerId, ownerName);
  if (key && ids.length) {
    // One entry per name+phone, keeping the first valid email given for it.
    const byContact = new Map<string, { contact_name: string; contact_phone: string; email: string | null }>();
    for (const { row: r } of saved) {
      const c = cleanContact(r.contact_name, r.contact_phone);
      const email = cleanEmail(r.contact_email);
      if (!c.contact_name && !c.contact_phone && !email) continue;
      const k = `${c.contact_name}|${c.contact_phone}`;
      const had = byContact.get(k);
      if (!had) byContact.set(k, { ...c, email });
      else if (!had.email && email) had.email = email;
    }
    const now = new Date().toISOString();
    const all = [...byContact.values()].map(c => ({ ...c, owner_key: key, created_by: uid, last_used_at: now }));
    // Contacts without an email are saved without that column, so an email saved before is kept.
    const withEmail = all.filter(c => c.email);
    const noEmail = all.filter(c => !c.email).map(c => ({ contact_name: c.contact_name, contact_phone: c.contact_phone, owner_key: c.owner_key, created_by: c.created_by, last_used_at: c.last_used_at }));
    for (const batch of [withEmail, noEmail]) {
      if (!batch.length) continue;
      const { error: contactError } = await supabaseAdmin.from('owner_sales_contacts')
        .upsert(batch, { onConflict: 'owner_key,contact_name,contact_phone' });
      if (contactError) console.error('[import-boards admin] sales contacts', contactError);
    }
  }
  return NextResponse.json({ inserted: ids.length, ids, ...(failed.length ? { failedRows: failed } : {}) });
}

/**
 * Re-upload: replaces the details of boards already listed. An owner's team
 * may only update their own company's boards (a marketer only the boards
 * assigned to them); our team may update any. Status, owner and verification
 * are left as they are. A pin is replaced by the new one; with no new pin, a
 * pin that was only the city centre is removed rather than kept as if real.
 */
async function updateBoards(
  uid: string,
  updates: UpdateRow[],
  who: { admin: AdminImport } | { ownerId: string; ownerAdmin: boolean },
): Promise<{ updated: number; updateFailed?: string[]; error?: string }> {
  if ('admin' in who) {
    const { data: me } = await supabaseAdmin.from('profiles').select('role').eq('id', uid).maybeSingle();
    if ((me as { role?: string } | null)?.role !== 'admin') return { updated: 0, error: 'Only admins can update boards on behalf of others' };
  }
  const ids = [...new Set(updates.map(u => u.id))];
  const { data: found, error } = await supabaseAdmin.from('boards')
    .select('id, owner_id, assigned_marketer_id, latitude, longitude, city, photo_urls').in('id', ids);
  if (error) return { updated: 0, error: error.message };
  type Found = { id: string; owner_id: string | null; assigned_marketer_id: string | null; latitude: number | null; longitude: number | null; city: string | null; photo_urls: string[] | null };
  const boards = new Map(((found ?? []) as Found[]).map(b => [b.id, b]));
  const failed: string[] = [];
  let updated = 0;
  const source = 'admin' in who ? String(who.admin.source ?? '').trim().slice(0, 200) : '';
  const ownerName = 'admin' in who && !who.admin.ownerId ? String(who.admin.ownerName ?? '').trim().slice(0, 200) : '';

  for (const { id, row } of updates) {
    const b = boards.get(id);
    const allowed = b && ('admin' in who || (b.owner_id === who.ownerId && (who.ownerAdmin || b.assigned_marketer_id === uid)));
    if (!b || !allowed) { failed.push(id); continue; }
    const f = boardFields(row);
    const newPin = f.latitude != null && f.longitude != null;
    const oldPinFake = isCityCentrePin(b.latitude, b.longitude, b.city);
    // Photos the owner added from their link stay; the old import's photo is replaced.
    const keptPhotos = (b.photo_urls ?? []).filter(u => u.includes('/board-photos/owner-link/'));
    const patch: Record<string, unknown> = {
      name: f.name, address: f.address, city: f.city, area: f.area, state: f.state, format: f.format,
      width: f.width, height: f.height,
      ...(f.asking_rate ? { asking_rate: f.asking_rate } : {}),
      ...(f.notes ? { notes: f.notes } : {}),
      ...(f.illuminated !== null ? { illuminated: f.illuminated } : {}),
      ...(row.face_count ? { face_count: f.face_count } : {}),
      ...(f.contact_name || f.contact_phone ? { contact_name: f.contact_name, contact_phone: f.contact_phone } : {}),
      ...(newPin ? { latitude: f.latitude, longitude: f.longitude } : oldPinFake ? { latitude: null, longitude: null } : {}),
      ...(f.photo_urls ? { photo_urls: [...f.photo_urls, ...keptPhotos].slice(0, 5) } : {}),
      ...(source ? { source } : {}),
    };
    const { error: upError } = await supabaseAdmin.from('boards').update(patch).eq('id', id);
    if (upError) { console.error('[import-boards update]', upError); failed.push(id); continue; }
    updated++;
    if (ownerName) {
      await supabaseAdmin.from('board_owner_names').upsert({ board_id: id, owner_name: ownerName, updated_by: uid, updated_at: new Date().toISOString() });
    }
  }
  return failed.length ? { updated, updateFailed: failed, error: `${failed.length} board${failed.length === 1 ? '' : 's'} could not be updated` } : { updated };
}
