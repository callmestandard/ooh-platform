'use client';

// "Add boards": one place for the three ways boards get onto the platform
// (one at a time, from a file, or claiming ones already listed), so the menu
// needs one button instead of three items. Admins get the same page without
// claiming (/dashboard/admin/add-boards re-exports this one).
import Link from 'next/link';
import { useDashboardRole } from '@/components/layout/DashboardLayout';
import ImportHistory from '@/components/import/ImportHistory';

type Choice = { href: string; title: string; text: string; cta: string; icon: string; main?: boolean };

const ICON = {
  plus: 'M12 5v14M5 12h14',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  claim: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
};

export default function AddBoardsPage() {
  const role = useDashboardRole();
  const admin = role === 'admin';
  const base = admin ? '/dashboard/admin' : '/dashboard/owner';

  const choices: Choice[] = [
    { href: `${base}/post-board`, title: 'One board', icon: ICON.plus, cta: 'Start',
      text: admin ? "Fill in one board's details, photos and location, for any owner." : "Fill in a short form with the board's details, a photo and where it stands." },
    { href: `${base}/import-boards`, title: 'Many boards from a file', icon: ICON.upload, cta: 'Upload a file', main: true,
      text: 'Upload an Excel sheet, a CSV, or a sales deck (PDF or PowerPoint). You check each board before it is saved.' },
    ...(admin ? [] : [{ href: '/dashboard/owner/claim-boards', title: 'Boards already listed', icon: ICON.claim, cta: 'Find my boards',
      text: 'Some of your boards may already be on the marketplace. Claim them and they move into your account.' }]),
  ];

  return (
    <div style={{ maxWidth: 980, margin: '0 auto', padding: '8px 0 48px' }}>
      <h1 style={{ fontSize: '1.375rem', fontWeight: 800, color: '#0F172A', margin: '0 0 4px', letterSpacing: '-0.02em' }}>Add boards</h1>
      <p style={{ fontSize: '0.875rem', color: '#475569', margin: '0 0 20px' }}>
        {admin ? 'Add boards for an owner, one at a time or from their file.' : 'Choose how you want to add them. You can use more than one.'}
      </p>

      <div className={admin ? 'resp-grid-2' : 'resp-grid-3'} style={{ display: 'grid', gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))`, gap: 14 }}>
        {choices.map(c => (
          <Link key={c.href} href={c.href} style={{
            background: '#fff', border: c.main ? '2px solid #1B4F8A' : '1px solid #E2E8F0', borderRadius: 14,
            padding: c.main ? 19 : 20, textDecoration: 'none', color: '#0F172A', display: 'flex', flexDirection: 'column', gap: 8,
          }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#1B4F8A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={c.icon} /></svg>
            <span style={{ fontSize: '1rem', fontWeight: 700 }}>{c.title}</span>
            <span style={{ fontSize: '0.8125rem', color: '#475569', lineHeight: 1.5, flex: 1 }}>{c.text}</span>
            <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#1B4F8A' }}>{c.cta} →</span>
          </Link>
        ))}
      </div>

      <ImportHistory adminView={admin} />
    </div>
  );
}
