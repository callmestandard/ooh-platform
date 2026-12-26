'use client';

/**
 * The public home page. In launch mode: a drive down the road that explains
 * the platform, a map of every board, a strip of real boards, a section for
 * media owners, and price questions. The bigger pre-launch page lives on in
 * components/home/FullHome.tsx and shows when MVP_MODE is off.
 */

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { getSession, getCurrentProfile } from '@/lib/auth';
import { MVP_MODE, roleHome } from '@/lib/mvp';
import { supabase } from '@/lib/supabase';
import { teamWhatsAppLink } from '@/lib/public-links';
import SiteHeader from '@/components/public/SiteHeader';
import RoadStrip from '@/components/public/RoadStrip';
import WhatsAppButton from '@/components/WhatsAppButton';
import PricingFaqList, { pricingFaqs } from '@/components/PricingFaq';
import TheDrive from '@/components/home/TheDrive';
import NightMap, { type HomeBoard } from '@/components/home/NightMap';
import BoardRail from '@/components/home/BoardRail';

const FullHome = dynamic(() => import('@/components/home/FullHome'));

const OWNER_STEPS = [
  ['List your locations', 'Add boards one by one with photos, or import your whole inventory from a spreadsheet.'],
  ['Answer real requests', 'Tell us whether a board is free and at what rate. Your rate stays private to our team.'],
  ['We handle the buyer', 'Our team quotes the buyer and, once they accept, confirms the booking with you.'],
];

const CONTACT_LINK = teamWhatsAppLink('Hi, I have a question about OOH Platform.');
const FOOTER: { title: string; links: [string, string][] }[] = [
  { title: 'Product', links: [['Find a board', '/marketplace'], ['Billboards by city', '/billboards'], ['List your boards', '/signup?role=owner'], ['Sign in', '/auth/login']] },
  { title: 'Learn', links: [['Prices explained', '/#prices'], ['Formats guide', '/formats'], ['Glossary', '/glossary']] },
  { title: 'Company', links: [...(CONTACT_LINK ? [['Contact us on WhatsApp', CONTACT_LINK] as [string, string]] : []), ['Terms of use', '/terms'], ['Privacy notice', '/privacy']] },
];

function LaunchHome() {
  const [boards, setBoards] = useState<HomeBoard[] | null>(null);
  useEffect(() => {
    supabase.from('boards')
      .select('id, name, city, state, area, format, width, height, latitude, longitude, photo_urls, verification_status')
      .eq('status', 'available').order('created_at', { ascending: false })
      .then(({ data }) => setBoards((data ?? []) as HomeBoard[]), () => setBoards([]));
  }, []);

  // On phones the chat button would sit on top of the drive's own buttons, so
  // it waits until the drive is over.
  const drive = useRef<HTMLDivElement>(null);
  const [driving, setDriving] = useState(true);
  useEffect(() => {
    const obs = new IntersectionObserver(([e]) => setDriving(e.isIntersecting));
    if (drive.current) obs.observe(drive.current);
    return () => obs.disconnect();
  }, []);

  return (
    <div className="hm" data-driving={driving}>
      <style>{CSS}</style>
      <SiteHeader />
      <main>
        <div ref={drive}><TheDrive /></div>
        <NightMap boards={boards} />
        <BoardRail boards={boards} />

        <section className="hm-owner">
          <div className="hm-wrap hm-owner-in">
            <div>
              <h2>Own billboards? List them free.</h2>
              <p>You always receive your full price. We never take a cut from media owners.</p>
              <Link href="/signup?role=owner" className="hm-btn">List your locations</Link>
            </div>
            <ol>
              {OWNER_STEPS.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}
            </ol>
          </div>
        </section>

        <section id="prices" className="hm-faq">
          <div className="hm-wrap hm-faq-in">
            <div className="hm-faq-head">
              <h2>What does a billboard cost?</h2>
              <p>Media owners set their own prices. Here is what to expect, and what else to budget for.</p>
              <Link href="/marketplace" className="hm-btn">Find a board</Link>
            </div>
            <PricingFaqList faqs={pricingFaqs()} ink="#0B2A52" muted="#45607F" line="#C9D9E8" accent="#1B4F8A" />
          </div>
        </section>
      </main>

      <footer className="hm-foot">
        <div className="hm-wrap hm-foot-in">
          <p className="hm-foot-line">Put your brand where Nigeria is looking.</p>
          {FOOTER.map(col => (
            <nav key={col.title} aria-label={col.title}>
              <h3>{col.title}</h3>
              {col.links.map(([l, href]) => href.startsWith('http')
                ? <a key={l} href={href} target="_blank" rel="noopener noreferrer">{l}</a>
                : <Link key={l} href={href}>{l}</Link>)}
            </nav>
          ))}
          <small>© 2026 OOH Platform. Built for Nigerian out-of-home.</small>
        </div>
        <RoadStrip height={150} />
      </footer>
      <WhatsAppButton />
    </div>
  );
}

export default function HomePage() {
  const router = useRouter();

  // Signed-in people go straight to their own area.
  useEffect(() => {
    getSession().then(session => {
      if (!session) return;
      getCurrentProfile().then(profile => { if (profile) router.replace(roleHome(profile.role)); });
    });
  }, [router]);

  return MVP_MODE ? <LaunchHome /> : <FullHome />;
}

const CSS = `
  .hm { font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; color: #0B2A52; background: #F3F8FC; }
  .hm-wrap { max-width: 1280px; margin: 0 auto; padding: 0 40px; }
  .hm-owner h2, .hm-faq h2, .hm-foot-line { font-family: var(--font-archivo), 'Arial Black', sans-serif; font-stretch: 112%; font-weight: 800; font-size: clamp(2rem, 3.6vw, 3.25rem); line-height: 1; letter-spacing: -.03em; color: inherit; margin: 0; text-wrap: balance; }
  .hm-btn { display: inline-flex; align-items: center; min-height: 54px; padding: 0 28px; border-radius: 10px; background: #0B2A52; color: #fff; font-size: 1.0625rem; font-weight: 700; text-decoration: none; transition: background .16s, transform .16s cubic-bezier(.23,1,.32,1); }
  .hm-btn:hover { background: #1B4F8A; } .hm-btn:active { transform: scale(.97); }

  /* Painted like a danfo: yellow with two black stripes. */
  .hm-owner { background: linear-gradient(#15181E, #15181E) 0 22px / 100% 9px no-repeat, linear-gradient(#15181E, #15181E) 0 40px / 100% 9px no-repeat, #FFC21A; padding: 130px 0 100px; color: #15181E; }
  .hm-owner-in { display: grid; grid-template-columns: 1fr 1fr; gap: 72px; align-items: start; }
  .hm-owner p { color: #2B2610; font-size: 1.125rem; margin: 18px 0 30px; max-width: 30em; }
  .hm-owner .hm-btn { background: #15181E; } .hm-owner .hm-btn:hover { background: #333944; }
  .hm-owner ol { margin: 0; padding: 0; list-style: none; }
  .hm-owner li { padding: 22px 0; border-top: 2px solid #15181E; }
  .hm-owner li h3 { font-size: 1.3125rem; font-weight: 700; margin: 0; color: #15181E; letter-spacing: -.01em; }
  .hm-owner li p { margin: 6px 0 0; font-size: 1.0625rem; }

  .hm-faq { padding: 110px 0; scroll-margin-top: 60px; }
  .hm-faq-in { display: grid; grid-template-columns: 5fr 7fr; gap: 72px; align-items: start; }
  .hm-faq-head { position: sticky; top: 110px; }
  .hm-faq-head p { font-size: 1.125rem; color: #45607F; margin: 18px 0 28px; max-width: 26em; }

  .hm-foot { position: relative; background: #0A1836; color: #fff; padding: 90px 0 200px; }
  .hm-foot-in { display: grid; grid-template-columns: 2.2fr 1fr 1fr 1fr; gap: 40px; }
  .hm-foot-line { max-width: 9em; }
  .hm-foot h3 { color: #fff; font-size: 1rem; font-weight: 700; margin: 0 0 10px; }
  .hm-foot nav a { display: block; padding: 7px 0; color: #C5D6EC; text-decoration: none; font-size: .9375rem; } .hm-foot nav a:hover { color: #FFC21A; }
  .hm-foot small { grid-column: 1 / -1; color: #A9BEDA; font-size: .875rem; margin-top: 12px; }

  @media (max-width: 860px) {
    .hm[data-driving=true] .wa-float { display: none; }
    .hm-wrap { padding: 0 20px; }
    .hm-owner { padding: 96px 0 64px; } .hm-owner-in, .hm-faq-in { grid-template-columns: minmax(0, 1fr); gap: 36px; }
    .hm-faq { padding: 64px 0; } .hm-faq-head { position: static; }
    .hm-foot { padding: 64px 0 190px; } .hm-foot-in { grid-template-columns: 1fr 1fr; gap: 32px 20px; } .hm-foot-line { grid-column: 1 / -1; }
  }
`;
