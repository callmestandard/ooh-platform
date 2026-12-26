import Link from 'next/link';
import SiteHeader from '@/components/public/SiteHeader';
import RoadStrip from '@/components/public/RoadStrip';

type Props = {
  eyebrow: string;
  title: string;
  intro: string;
  children: React.ReactNode;
};

/** Shared chrome (nav, hero, footer) for the public educational pages. */
export default function ContentPageShell({ eyebrow, title, intro, children }: Props) {
  return (
    <div style={{ minHeight: '100vh', background: '#F8FAFC', fontFamily: "'Inter', sans-serif", color: '#0F172A' }}>
      <SiteHeader />

      <header style={{ position: 'relative', background: 'linear-gradient(#0A1836, #1B4F8A 78%, #3A72B0)', padding: '52px 24px 160px' }}>
        <RoadStrip />
        <div style={{ maxWidth: 820, margin: '0 auto', position: 'relative' }}>
          <p style={{ color: '#BFDBFE', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', margin: '0 0 12px' }}>{eyebrow}</p>
          <h1 style={{ color: '#fff', fontFamily: "var(--font-archivo), 'Arial Black', sans-serif", fontStretch: '112%', fontSize: 'clamp(2rem, 4.4vw, 3.25rem)', fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.02, margin: '0 0 14px' }}>{title}</h1>
          <p style={{ color: '#CBD5E1', fontSize: '1rem', lineHeight: 1.6, margin: 0, maxWidth: 640 }}>{intro}</p>
        </div>
      </header>

      <main style={{ maxWidth: 820, margin: '0 auto', padding: '36px 24px 64px' }}>{children}</main>

      <footer style={{ borderTop: '1px solid #E2E8F0', padding: '24px', textAlign: 'center', fontSize: '0.8125rem', color: '#94A3B8' }}>
        <Link href="/formats" style={{ color: '#64748B', textDecoration: 'none', margin: '0 10px' }}>Formats guide</Link>
        <Link href="/glossary" style={{ color: '#64748B', textDecoration: 'none', margin: '0 10px' }}>Glossary</Link>
        <Link href="/terms" style={{ color: '#64748B', textDecoration: 'none', margin: '0 10px' }}>Terms</Link>
        <Link href="/privacy" style={{ color: '#64748B', textDecoration: 'none', margin: '0 10px' }}>Privacy</Link>
        <Link href="/" style={{ color: '#64748B', textDecoration: 'none', margin: '0 10px' }}>Home</Link>
      </footer>
    </div>
  );
}
