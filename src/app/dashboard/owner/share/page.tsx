import Link from 'next/link';
import ShareBoards from '@/components/share/ShareBoards';

export default function SharePage() {
  return (
    <div style={{ padding: 'clamp(16px, 3vw, 32px)', maxWidth: 1180, margin: '0 auto' }}>
      <Link href="/dashboard/owner" style={{ fontSize: '0.875rem', fontWeight: 600, color: '#1B4F8A', textDecoration: 'none' }}>← My boards</Link>
      <h1 style={{ fontSize: '1.625rem', fontWeight: 700, letterSpacing: '-0.02em', color: '#0F172A', margin: '10px 0 4px' }}>Share my boards</h1>
      <p style={{ color: '#526175', fontSize: '0.9375rem', lineHeight: 1.55, margin: '0 0 22px' }}>Send clients your boards with your own name and logo, as a link or a PDF.</p>
      <ShareBoards />
    </div>
  );
}
