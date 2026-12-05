// Deletes the demo login accounts (emails ending @demo.com or
// @demo.oohplatform.com). Real accounts are never matched.
//
//   node scripts/_deldemo.mjs         → only lists what would be deleted
//   node scripts/_deldemo.mjs --yes   → deletes them (permanent)
//
// Reads Supabase keys from .env.local.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const DEMO = /@demo(\.oohplatform)?\.com$/i;
const go = process.argv.includes('--yes');

let users = [];
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) { console.error(error.message); process.exit(1); }
  users = users.concat(data.users);
  if (data.users.length < 1000) break;
}
const demo = users.filter(u => DEMO.test(u.email ?? ''));
console.log(`${demo.length} demo account(s) of ${users.length}:`);
demo.forEach(u => console.log('  -', u.email));

if (!go) {
  console.log('\nNothing deleted. Run again with --yes to delete these.');
  process.exit(0);
}
for (const u of demo) {
  const { error } = await admin.auth.admin.deleteUser(u.id);
  console.log(error ? `  ✗ ${u.email}: ${error.message}` : `  ✓ deleted ${u.email}`);
}
