// Verifies that one bad row in an import batch doesn't lose the others.
// Creates a throwaway owner and admin, imports through the app's real API
// (owner import and admin import, each a batch of 5 with 1 bad row), checks
// what was saved, then deletes every test board and account — always, even
// if a check fails.
//
//   node scripts/verify-import-partial.mjs [base-url]   (default http://localhost:3100)
//
// Reads Supabase keys from .env.local.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const BASE = process.argv[2] || 'http://localhost:3100';
const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const TAG = 'qa-import';
const CITY = 'ZZ QA Import City';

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
  return { id: user.id, token: session.access_token };
}

const row = (n, extra = {}) => ({
  name: `[${TAG}] test board ${n}`, address: 'QA test - safe to delete', city: CITY, state: 'Lagos',
  format: 'billboard', width: 12, height: 6, asking_rate: null, latitude: null, longitude: null, notes: '', ...extra,
});
// Row 3 is bad: the database refuses a width that isn't a number.
const batch = (prefix, extra = i => ({})) => [1, 2, 3, 4, 5].map(i => row(`${prefix}-${i}`, i === 3 ? { width: 'not-a-number', ...extra(i) } : extra(i)));

async function post(token, body) {
  const res = await fetch(`${BASE}/api/import-boards`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function main() {
  const owner = await makeUser('owner', 'owner');
  const adm = await makeUser('admin', 'admin');

  // 1. Owner import
  let r = await post(owner.token, { rows: batch('own') });
  check('owner import: 4 of 5 saved', r.status === 200 && r.data.inserted === 4, `status ${r.status} ${JSON.stringify(r.data)}`);
  check('owner import: bad row reported by position, in plain words', r.data.failedRows?.length === 1 && r.data.failedRows[0].index === 2 && /number field/.test(r.data.failedRows[0].error), JSON.stringify(r.data.failedRows));
  let saved = must(await svc.from('boards').select('name, owner_id, verification_status, width').eq('city', CITY).like('name', '%own-%'), 'read owner boards');
  check('owner import: the right 4 boards are in the database', saved.length === 4 && !saved.some(b => b.name.endsWith('own-3')), saved.map(b => b.name.split(' ').pop()).join(','));
  check('owner import: boards belong to the owner and start pending', saved.every(b => b.owner_id === owner.id && b.verification_status === 'pending'));

  // 2. A batch where every row is good still goes in one call
  r = await post(owner.token, { rows: [row('good-1'), row('good-2')] });
  check('all-good batch: both saved, no failures listed', r.status === 200 && r.data.inserted === 2 && !r.data.failedRows, JSON.stringify(r.data));

  // 3. A batch where every row is bad saves nothing and says why
  r = await post(owner.token, { rows: [row('bad-1', { width: 'x' }), row('bad-2', { width: 'y' })] });
  check('all-bad batch: nothing saved, both rows reported', r.status === 500 && r.data.inserted === 0 && r.data.failedRows?.length === 2, JSON.stringify(r.data));

  // 4. Admin import with brands: each brand must land on its own board, not shift past the failed row
  r = await post(adm.token, {
    rows: batch('adm', i => ({ current_brand: `QA Brand ${i}` })),
    admin: { ownerId: null, ownerName: 'QA Import Owner', source: 'QA partial-import test', verification: 'pending' },
  });
  check('admin import: 4 of 5 saved', r.status === 200 && r.data.inserted === 4 && r.data.ids?.length === 4, `status ${r.status} ${JSON.stringify(r.data).slice(0, 90)}`);
  check('admin import: bad row reported', r.data.failedRows?.length === 1 && r.data.failedRows[0].index === 2, JSON.stringify(r.data.failedRows));
  const admBoards = must(await svc.from('boards').select('id, name').eq('city', CITY).like('name', '%adm-%'), 'read admin boards');
  const brands = must(await svc.from('board_current_brand').select('board_id, brand').in('board_id', admBoards.map(b => b.id)), 'read brands');
  const brandOf = Object.fromEntries(brands.map(b => [b.board_id, b.brand]));
  const aligned = admBoards.every(b => brandOf[b.id] === `QA Brand ${b.name.split('-').pop()}`);
  check('admin import: each brand is on its own board', admBoards.length === 4 && aligned, admBoards.map(b => `${b.name.split('-').pop()}=${brandOf[b.id]}`).join(' '));
  const names = must(await svc.from('board_owner_names').select('board_id').in('board_id', admBoards.map(b => b.id)), 'owner names');
  check('admin import: owner name saved on the 4 boards', names.length === 4);

  // 5. Import history (068). Skipped, with a note, if the table isn't there yet.
  const { error: noTable } = await svc.from('import_batches').select('id').limit(1);
  if (noTable) { check('import history: table present (068 applied)', false, noTable.message); return; }
  // Two batches of one import, then finish it.
  r = await post(owner.token, { rows: batch('hist'), importBatch: { fileName: 'qa-history.xlsx', fileKind: 'spreadsheet', totalRows: 7 } });
  const batchId = r.data.importBatchId;
  check('history: first batch opens an import record', !!batchId && r.data.inserted === 4, JSON.stringify(r.data).slice(0, 100));
  r = await post(owner.token, { rows: [row('hist-6'), row('hist-7')], importBatch: { id: batchId } });
  check('history: second batch joins the same record', r.data.importBatchId === batchId && r.data.inserted === 2, JSON.stringify(r.data).slice(0, 100));
  const stamped = must(await svc.from('boards').select('id').eq('import_batch_id', batchId), 'stamped boards');
  check('history: every saved board points to its import', stamped.length === 6, `${stamped.length} boards`);
  let rec = must(await svc.from('import_batches').select('*').eq('id', batchId).single(), 'record');
  check('history: running totals are right', rec.inserted === 6 && rec.status === 'in_progress' && rec.owner_id === owner.id && rec.total_rows === 7, `${rec.inserted} ${rec.status}`);

  // Someone else can't add to or finish this import.
  const other = await makeUser('owner2', 'owner');
  r = await post(other.token, { rows: [row('intruder')], importBatch: { id: batchId } });
  check("history: another owner's batch is not added to this import", r.data.importBatchId == null || r.data.importBatchId !== batchId, JSON.stringify(r.data).slice(0, 100));
  const patch = (token, body) => fetch(`${BASE}/api/import-boards`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).then(async x => ({ status: x.status, data: await x.json().catch(() => ({})) }));
  let p = await patch(other.token, { importBatchId: batchId, failedRows: [] });
  check('history: another owner cannot finish this import', p.status === 404, `status ${p.status}`);

  p = await patch(owner.token, { importBatchId: batchId, failedRows: [{ row_no: 3, name: 'test board hist-3', city: CITY, reason: 'a number field contains text' }] });
  rec = must(await svc.from('import_batches').select('*').eq('id', batchId).single(), 'record');
  check('history: finishing records failed rows and "partial"', p.status === 200 && rec.status === 'partial' && rec.failed === 1 && rec.failed_rows?.[0]?.row_no === 3 && !!rec.finished_at, `${rec.status} failed=${rec.failed}`);
  p = await patch(owner.token, { importBatchId: batchId, failedRows: [] });
  check('history: a finished import cannot be finished again', p.status === 404, `status ${p.status}`);

  // Who can read it.
  const signedIn = u => createClient(URL_, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${u.token}` } } });
  const asOwner = signedIn(owner), asOther = signedIn(other), asAdmin = signedIn(adm);
  const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
  const sees = async c => { const { data, error } = await c.from('import_batches').select('id, failed_rows').eq('id', batchId); return error ? `error ${error.code}` : data.length; };
  check('history: the owner sees their import', (await sees(asOwner)) === 1);
  check("history: another owner can't see it", (await sees(asOther)) === 0, String(await sees(asOther)));
  check('history: our team can see it', (await sees(asAdmin)) === 1);
  const anonSees = await sees(anon);
  check("history: a visitor can't see it", anonSees === 0 || String(anonSees).startsWith('error'), String(anonSees));
  const { error: writeErr } = await asOwner.from('import_batches').update({ status: 'completed' }).eq('id', batchId).select();
  rec = must(await svc.from('import_batches').select('status').eq('id', batchId).single(), 'record');
  check('history: owners cannot edit the record directly', rec.status === 'partial', writeErr?.message ?? 'no error, unchanged');
  const { data: col, error: colErr } = await anon.from('boards').select('import_batch_id').limit(1);
  check("history: visitors can't read which import made a board", !!colErr, colErr ? colErr.message : JSON.stringify(col));
}

async function cleanup() {
  const left = must(await svc.from('boards').select('id').eq('city', CITY), 'find test boards');
  const ids = left.map(b => b.id);
  if (ids.length) {
    await svc.from('board_current_brand').delete().in('board_id', ids);
    await svc.from('board_owner_names').delete().in('board_id', ids);
    must(await svc.from('boards').delete().in('id', ids), 'delete boards');
  }
  await svc.from('owner_sales_contacts').delete().like('owner_key', '%qa import owner%');
  if (users.length) await svc.from('import_batches').delete().in('created_by', users); // ignored if 068 isn't applied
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
