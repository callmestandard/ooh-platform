import Link from 'next/link';
import ShareBoards from '@/components/share/ShareBoards';

export default async function AdminSharePage({ searchParams }: { searchParams: Promise<{ owner?: string | string[] }> }) {
  const { owner } = await searchParams;
  const key = Array.isArray(owner) ? owner[0] : owner;
  return (
    <div style={{ padding: 'clamp(16px, 3vw, 32px)', maxWidth: 1180, margin: '0 auto' }}>
      <Link href="/dashboard/admin/owners" style={{ fontSize: '0.875rem', fontWeight: 600, color: '#1B4F8A', textDecoration: 'none' }}>← Media owners</Link>
      <h1 style={{ fontSize: '1.625rem', fontWeight: 700, letterSpacing: '-0.02em', color: '#0F172A', margin: '10px 0 4px' }}>Share an owner’s boards</h1>
      <p style={{ color: '#526175', fontSize: '0.9375rem', lineHeight: 1.55, margin: '0 0 22px' }}>Make a link or PDF with the owner’s own name and logo, then send it to them.</p>
      {key ? <ShareBoards key={key} ownerKey={key} /> : <p style={{ color: '#526175' }}>Open an owner on the Media owners page first.</p>}
    </div>
  );
}
