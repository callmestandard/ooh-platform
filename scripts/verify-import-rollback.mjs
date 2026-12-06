// Verifies undoing an import (migration 070, DELETE /api/import-boards).
// Creates throwaway owners and an admin, imports test boards through the app's
// real API, marks one as used (a booking), undoes the import and checks what
// was deleted and kept, who may undo, and when. Then deletes every test board,
// booking, photo, import record and account — always, even if a check fails.
//
//   node scripts/verify-import-rollback.mjs [base-url]   (default http://localhost:3000)
//
// Reads Supabase keys from .env.local.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const BASE = process.argv[2] || 'http://localhost:3000';
const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const TAG = 'qa-rollback';
const CITY = 'ZZ QA Rollback City';
const PHOTO_PATH = `qa-rollback/${randomBytes(4).toString('hex')}.jpg`;

const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };
const out = [];
const check = (name, ok, detail = '') => out.push({ result: ok ? 'PASS' : 'FAIL', check: name, detail: String(detail ?? '').slice(0, 110) });

const users = [];
async function makeUser(k, role) {
  const email = `${TAG}-${k}-${randomBytes(3).toString('hex')}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const { user } = must(await svc.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role: role === 'admin' ? 'agency' : role, full_name: `QA ${k}` } }), 'createUser');
  users.push(user.id);
  must(await svc.from('profiles').update({ role }).eq('id', user.id), 'profile role');
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { session } = must(await c.auth.signInWithPassword({ email, password }), 'signIn');
  return { id: user.id, token: session.access_token, client: createClient(URL_, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } }) };
}

const row = n => ({ name: `[${TAG}] board ${n}`, address: 'QA test - safe to delete', city: CITY, state: 'Lagos', format: 'billboard', width: 12, height: 6, asking_rate: null, latitude: null, longitude: null, notes: '' });

async function call(method, token, body) {
  const res = await fetch(`${BASE}/api/import-boards`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
// One finished import of the given rows; returns its id.
async function importRows(token, prefix, n, finish = true) {
  const r = await call('POST', token, { rows: Array.from({ length: n }, (_, i) => row(`${prefix}-${i + 1}`)), importBatch: { fileName: `${prefix}.xlsx`, fileKind: 'spreadsheet', totalRows: n } });
  if (r.status !== 200 || !r.data.importBatchId) throw new Error(`import ${prefix}: ${r.status} ${JSON.stringify(r.data)}`);
  if (finish) await call('PATCH', token, { importBatchId: r.data.importBatchId, failedRows: [] });
  return r.data.importBatchId;
}
const boardsOf = async batch => must(await svc.from('boards').select('id, name').eq('import_batch_id', batch), 'boards of batch');

async function main() {
  const { error: noFn } = await svc.from('import_batches').select('rollback_deleted').limit(1);
  if (noFn) { check('070 applied (undo columns present)', false, noFn.message); return; }

  const owner = await makeUser('owner', 'owner');
  const owner2 = await makeUser('owner2', 'owner');
  const adm = await makeUser('admin', 'admin');

  // A board the owner already had before the import: must never be touched.
  const pre = must(await svc.from('boards').insert({ ...row('pre-existing'), owner_id: owner.id, created_by: owner.id, status: 'available', face_count: 1, verification_status: 'pending' }).select('id').single(), 'pre-existing board');

  // Import A: 4 boards. Board 2 gets a booking (used), board 3 gets an uploaded photo.
  const A = await importRows(owner.token, 'a', 4);
  const aBoards = await boardsOf(A);
  check('setup: import A created 4 boards stamped with its id', aBoards.length === 4, aBoards.length);
  const used = aBoards.find(b => b.name.endsWith('a-2'));
  const withPhoto = aBoards.find(b => b.name.endsWith('a-3'));
  must(await svc.from('bookings').insert({ board_id: used.id, status: 'pending' }), 'booking on board a-2');
  must(await svc.storage.from('board-photos').upload(PHOTO_PATH, new Uint8Array([255, 216, 255, 217]), { contentType: 'image/jpeg' }), 'upload test photo');
  const photoUrl = svc.storage.from('board-photos').getPublicUrl(PHOTO_PATH).data.publicUrl;
  must(await svc.from('boards').update({ photo_urls: [photoUrl] }).eq('id', withPhoto.id), 'attach photo');

  // Who may undo, and when
  let r = await call('DELETE', null, { importBatchId: A });
  check('signed out: cannot undo', r.status === 401, `status ${r.status}`);
  r = await call('DELETE', owner2.token, { importBatchId: A });
  check('another owner cannot undo this import', r.status === 403, `status ${r.status} ${r.data.error ?? ''}`);
  check('...and nothing was deleted', (await boardsOf(A)).length === 4);
  const { error: rpcErr } = await owner.client.rpc('rollback_import', { p_batch: A, p_actor: owner.id });
  check('owners cannot call the undo function directly', !!rpcErr, rpcErr?.message ?? 'allowed');
  r = await call('DELETE', owner.token, { importBatchId: '00000000-0000-0000-0000-000000000000' });
  check('unknown import: 404', r.status === 404, `status ${r.status}`);

  const running = await importRows(owner.token, 'run', 1, false);
  r = await call('DELETE', owner.token, { importBatchId: running });
  check('an import still running cannot be undone', r.status === 409 && (await boardsOf(running)).length === 1, `status ${r.status} ${r.data.error ?? ''}`);

  const old = await importRows(owner.token, 'old', 1);
  must(await svc.from('import_batches').update({ created_at: new Date(Date.now() - 8 * 864e5).toISOString() }).eq('id', old), 'age import');
  r = await call('DELETE', owner.token, { importBatchId: old });
  check('an import older than 7 days cannot be undone', r.status === 409 && (await boardsOf(old)).length === 1, `status ${r.status} ${r.data.error ?? ''}`);

  // The owner undoes import A
  r = await call('DELETE', owner.token, { importBatchId: A });
  check('owner undoes their import: 3 deleted, 1 kept', r.status === 200 && r.data.deleted === 3 && r.data.kept?.length === 1, `status ${r.status} ${JSON.stringify(r.data).slice(0, 90)}`);
  check('the kept board is the booked one, with the reason', r.data.kept?.[0]?.id === used.id && /booking/.test(r.data.kept?.[0]?.reason), JSON.stringify(r.data.kept?.[0]));
  const left = await boardsOf(A);
  check('only the booked board is left in the database', left.length === 1 && left[0].id === used.id, left.map(b => b.name).join(','));
  const preStill = must(await svc.from('boards').select('id').eq('id', pre.id), 'pre-existing');
  check('a board the owner had before the import is untouched', preStill.length === 1);
  const rec = must(await svc.from('import_batches').select('status, rolled_back_by, rollback_deleted, rollback_kept').eq('id', A).single(), 'record');
  check('the import record says undone, by whom, and what was kept', rec.status === 'rolled_back' && rec.rolled_back_by === owner.id && rec.rollback_deleted === 3 && rec.rollback_kept?.length === 1, JSON.stringify(rec).slice(0, 110));
  const { data: files } = await svc.storage.from('board-photos').list('qa-rollback');
  check("the deleted board's photo was removed", !(files ?? []).some(f => PHOTO_PATH.endsWith(f.name)), (files ?? []).map(f => f.name).join(','));
  r = await call('DELETE', owner.token, { importBatchId: A });
  check('an import cannot be undone twice', r.status === 409, `status ${r.status} ${r.data.error ?? ''}`);
  const { data: seen } = await owner.client.from('import_batches').select('rollback_kept').eq('id', A);
  check('the owner can read what was kept', seen?.length === 1 && seen[0].rollback_kept?.length === 1);
  const { data: seen2 } = await owner2.client.from('import_batches').select('id').eq('id', A);
  check("another owner can't see it", (seen2 ?? []).length === 0);

  // Our team can undo an owner's import (here an interrupted one, started 2 hours ago)
  must(await svc.from('import_batches').update({ created_at: new Date(Date.now() - 2 * 36e5).toISOString() }).eq('id', running), 'age running import');
  r = await call('DELETE', adm.token, { importBatchId: running });
  check("our team can undo an owner's interrupted import", r.status === 200 && r.data.deleted === 1 && (await boardsOf(running)).length === 0, `status ${r.status} ${JSON.stringify(r.data)}`);
}

async function cleanup() {
  const leftBoards = must(await svc.from('boards').select('id').eq('city', CITY), 'find test boards');
  const ids = leftBoards.map(b => b.id);
  if (ids.length) {
    await svc.from('bookings').delete().in('board_id', ids);
    must(await svc.from('boards').delete().in('id', ids), 'delete boards');
  }
  await svc.storage.from('board-photos').remove([PHOTO_PATH]);
  if (users.length) await svc.from('import_batches').delete().in('created_by', users);
  for (const id of users) await svc.auth.admin.deleteUser(id);
  const still = must(await svc.from('boards').select('id').eq('city', CITY), 'recheck');
  check('cleanup: no test boards left', still.length === 0, `${still.length} left`);
  const gone = await Promise.all(users.map(async id => !!(await svc.auth.admin.getUserById(id)).error));
  check('cleanup: test accounts deleted', gone.every(Boolean), `${gone.filter(Boolean).length} of ${users.length} deleted`);
}

try { await main(); }
catch (e) { check('script ran', false, e.message); }
finally { await cleanup().catch(e => check('cleanup', false, e.message)); }
console.table(out);
process.exit(out.some(o => o.result === 'FAIL') ? 1 : 0);
