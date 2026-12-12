// Checks the booking invoice PDFs (/api/invoice) show the right money:
//   - a booking made from a quotation: the buyer's invoice shows the buyer's
//     price, the owner's PDF shows the owner's own price, neither shows the
//     other's, and no percentage fee is added;
//   - an ordinary booking: the agreed price, no fee added;
//   - a quotation booking whose price record is missing is refused, not ₦0.
// Uses throwaway accounts and records tagged [qa-invoice], deleted at the end.
//
//   node scripts/verify-invoice-pdf.mjs http://localhost:3000
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const BASE = process.argv[2] ?? 'http://localhost:3000';
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };
const results = [];
const check = (name, ok, detail = '') => results.push({ result: ok ? 'PASS' : 'FAIL', check: name, detail: String(detail ?? '').slice(0, 90) });
const users = {}, tokens = {};
let boardId, campaignId, quotationId;
const bookingIds = [];

async function pdfText(who, bookingId, type) {
  const res = await fetch(`${BASE}/api/invoice?bookingId=${bookingId}&type=${type}`, { headers: { Authorization: `Bearer ${tokens[who]}` } });
  if (res.headers.get('content-type') !== 'application/pdf') return { status: res.status, text: await res.text() };
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()), useSystemFonts: true }).promise;
  let text = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const c = await (await doc.getPage(p)).getTextContent();
    text += c.items.map(i => i.str).join(' ') + '\n';
  }
  return { status: res.status, text };
}

try {
  for (const [key, role] of [['A', 'agency'], ['O', 'owner']]) {
    const email = `qa-invoice-${key.toLowerCase()}-${randomBytes(3).toString('hex')}@example.com`;
    const password = randomBytes(18).toString('base64url');
    const { user } = must(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role, full_name: `QA Invoice ${key}` } }), 'createUser');
    must(await admin.from('profiles').update({ role, company_name: `QA Invoice ${key} Ltd` }).eq('id', user.id), 'profile');
    users[key] = user.id;
    const c = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    tokens[key] = must(await c.auth.signInWithPassword({ email, password }), 'signIn').session.access_token;
  }
  boardId = must(await admin.from('boards').insert({ name: '[qa-invoice] board', format: 'billboard', address: 'QA test - safe to delete', city: 'ZZ QA Invoice City', state: 'Lagos', status: 'unavailable', owner_id: users.O }).select('id').single(), 'board').id;
  campaignId = must(await admin.from('campaigns').insert({ name: '[qa-invoice] campaign', client_name: 'QA Client', agency_id: users.A, status: 'draft' }).select('id').single(), 'campaign').id;
  const ref = `QA-INV-${randomBytes(3).toString('hex').toUpperCase()}`;
  quotationId = must(await admin.from('quotations').insert({ ref, agency_id: users.A, status: 'accepted', title: '[qa-invoice] quotation', is_test: true, campaign_id: campaignId }).select('id').single(), 'quotation').id;

  // Quotation booking: owner ₦1,000,000/mo, buyer ₦1,300,000/mo, 3 months.
  const qBooking = must(await admin.from('bookings').insert({ campaign_id: campaignId, board_id: boardId, status: 'agreed', start_date: '2030-01-01', end_date: '2030-03-31', duration_months: 3, quotation_id: quotationId, notes: '[qa-invoice]' }).select('id').single(), 'q booking').id;
  bookingIds.push(qBooking);
  must(await admin.from('booking_financials').insert({ booking_id: qBooking, quotation_id: quotationId, months: 3, owner_net_monthly: 1000000, pricing_mode: 'markup_fixed', pricing_value: 300000, sell_monthly: 1300000, owner_cost_total: 3000000, sell_total: 3900000, platform_revenue: 900000 }), 'financials');

  // Ordinary booking: agreed ₦900,000/mo, 2 months.
  const plain = must(await admin.from('bookings').insert({ campaign_id: campaignId, board_id: boardId, offered_rate: 900000, agreed_rate: 900000, status: 'agreed', start_date: '2030-05-01', end_date: '2030-06-30', duration_months: 2, notes: '[qa-invoice]' }).select('id').single(), 'plain booking').id;
  bookingIds.push(plain);

  let r = await pdfText('A', qBooking, 'agency');
  check('quotation, buyer invoice: shows buyer total 3,900,000', r.status === 200 && r.text.includes('3,900,000'), r.status);
  check('quotation, buyer invoice: owner price not shown', !r.text.includes('1,000,000') && !r.text.includes('3,000,000'));
  check('quotation, buyer invoice: quotation number shown', r.text.includes(ref));
  check('quotation, buyer invoice: no percentage / fee line', !r.text.includes('%') && !/service fee/i.test(r.text));

  r = await pdfText('O', qBooking, 'owner');
  check('quotation, owner PDF: shows owner payout 3,000,000', r.status === 200 && r.text.includes('3,000,000'), r.status);
  check('quotation, owner PDF: buyer price not shown', !r.text.includes('1,300,000') && !r.text.includes('3,900,000'));

  r = await pdfText('A', plain, 'agency');
  check('ordinary booking, buyer invoice: total 1,800,000, no fee', r.status === 200 && r.text.includes('1,800,000') && !r.text.includes('1,980,000') && !r.text.includes('%'), r.status);
  r = await pdfText('O', plain, 'owner');
  check('ordinary booking, owner PDF: payout 1,800,000', r.status === 200 && r.text.includes('1,800,000'), r.status);

  r = await pdfText('O', qBooking, 'agency');
  check('owner cannot pull the buyer invoice', r.status === 401 || r.status === 403, r.status);

  must(await admin.from('booking_financials').delete().eq('booking_id', qBooking), 'drop financials');
  r = await pdfText('A', qBooking, 'agency');
  check('quotation booking with no price record is refused (no ₦0 invoice)', r.status === 409, r.status);
} catch (e) {
  check('script ran', false, e.message);
} finally {
  for (const id of bookingIds) await admin.from('booking_financials').delete().eq('booking_id', id);
  if (bookingIds.length) await admin.from('bookings').delete().in('id', bookingIds);
  if (quotationId) await admin.from('quotations').delete().eq('id', quotationId);
  if (campaignId) await admin.from('campaigns').delete().eq('id', campaignId);
  if (boardId) await admin.from('boards').delete().eq('id', boardId);
  for (const id of Object.values(users)) await admin.auth.admin.deleteUser(id);
  const { count } = await admin.from('boards').select('id', { count: 'exact', head: true }).eq('name', '[qa-invoice] board');
  check('cleanup: no test records left', count === 0, count);
  console.table(results);
  process.exit(results.some(r => r.result === 'FAIL') ? 1 : 0);
}
