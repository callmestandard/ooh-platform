import type { Metadata } from 'next';
import { fetchGuidePrices } from '@/lib/guide-prices';
import { createClient } from '@supabase/supabase-js';
import Link from 'next/link';
import { citySlug } from '@/lib/public-links';
import SiteHeader from '@/components/public/SiteHeader';
import RoadStrip from '@/components/public/RoadStrip';
import WhatsAppButton from '@/components/WhatsAppButton';
import ShortlistTray from '@/components/shortlist/ShortlistTray';
import { SHOW_PRICES } from '@/lib/mvp';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: { absolute: 'Billboard Advertising Locations in Nigeria, by City | OOH Platform' },
  description: 'Billboards for advertising across Nigerian cities, listed by their media owners. See photos and locations, then request a price and availability from the owner.',
  keywords: ['billboard advertising Nigeria', 'OOH advertising Nigeria', 'outdoor advertising Nigeria', 'billboard locations Nigeria', 'buy billboard space Nigeria'],
  alternates: {
    canonical: `${process.env.NEXT_PUBLIC_APP_URL || 'https://ooh-platform-xi.vercel.app'}/billboards`,
  },
  openGraph: {
    title: 'Billboard Advertising Locations in Nigeria — OOH Platform',
    description: 'Billboards across Nigerian cities, listed by their media owners.',
    type: 'website',
  },
};

// ── Helpers ────────────────────────────────────────────────────────────────

const toSlug = citySlug;

function fmtRate(n: number) {

  if (!n) return 'on request'; // rates are private unless the owner opens them (migration 035)
  if (n >= 1_000_000) return '₦' + (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return '₦' + Math.round(n / 1_000) + 'K';
  return '₦' + n.toLocaleString('en-NG');
}

const FORMAT_LABELS: Record<string, string> = {
  billboard: 'Billboard', unipole: 'Unipole', gantry: 'Gantry',
  bridge_panel: 'Bridge Panel', wall_drape: 'Wall Drape', digital: 'Digital', led: 'LED',
};

// ── Data ───────────────────────────────────────────────────────────────────

type CityRow = {
  city:     string;
  state:    string;
  count:    number;
  minRate:  number;
  maxRate:  number;
  formats:  string[];
};

async function fetchCities(): Promise<CityRow[]> {
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
  const { data, error } = await db
    .from('boards')
    .select('id, city, state, format')
    .eq('status', 'available')
    .not('city', 'is', null);

  // Fail loudly, so visitors keep the last good page instead of "0 boards".
  if (error) throw new Error(`Could not load cities: ${error.message}`);
  if (!data?.length) return [];
  // Exact rates are private; ranges come from the public guide prices (migration 051).
  const guides = SHOW_PRICES ? await fetchGuidePrices((data as { id: string }[]).map(r => r.id), db) : {};

  const map: Record<string, { state: string; count: number; lows: number[]; highs: number[]; formats: Set<string> }> = {};
  for (const row of data as { id: string; city: string; state: string | null; format: string }[]) {
    if (!row.city) continue;
    if (!map[row.city]) map[row.city] = { state: row.state ?? '', count: 0, lows: [], highs: [], formats: new Set() };
    map[row.city].count++; // every board counts, priced or not
    const g = guides[row.id];
    if (g) { map[row.city].lows.push(g.low); map[row.city].highs.push(g.high); }
    if (row.format)      map[row.city].formats.add(row.format);
  }

  return Object.entries(map)
    .map(([city, { state, count, lows, highs, formats }]) => ({
      city,
      state:   state === 'FCT' ? 'Abuja (FCT)' : state,
      count,
      minRate: lows.length ? Math.min(...lows) : 0,
      maxRate: highs.length ? Math.max(...highs) : 0,
      formats: [...formats],
    }))
    .sort((a, b) => b.count - a.count);
}

// ── Page ───────────────────────────────────────────────────────────────────

export default async function BillboardsIndexPage() {
  const cities = await fetchCities();
  const totalBoards = cities.reduce((s, c) => s + c.count, 0);
  const totalCities = cities.length;

  return (
    <>
      <style>{`
        .city-card { transition: border-color .18s, transform .16s cubic-bezier(.23,1,.32,1); }
        .city-card:hover { border-color: #1B4F8A !important; }
        .city-card:active { transform: scale(.985); }
        .city-card:hover .city-card-cta { color: #1B4F8A !important; }
        @media (max-width: 900px) {
          .idx-city-grid { grid-template-columns: repeat(2, 1fr) !important; }
        }
        @media (max-width: 560px) {
          .idx-city-grid { grid-template-columns: 1fr !important; }
          .idx-hero-h1   { font-size: 1.75rem !important; }
          .idx-nav-owner { display: none !important; }
        }
      `}</style>

      {/* ── NAV ── */}
      <SiteHeader active="cities" />

      {/* ── HERO ── */}
      <div style={{
        position: 'relative', background: 'linear-gradient(#0A1836, #1B4F8A 78%, #3A72B0)',
        padding: '60px 24px 180px',
      }}>
        <RoadStrip height={132} />
        <div style={{ maxWidth: 800, margin: '0 auto', textAlign: 'center', position: 'relative' }}>
          <div style={{
            color: '#FFC21A', fontSize: '1rem', fontWeight: 600, marginBottom: 14,
          }}>
            {totalBoards} board{totalBoards !== 1 ? 's' : ''} in {totalCities} cit{totalCities !== 1 ? 'ies' : 'y'}
          </div>
          <h1 className="idx-hero-h1" style={{
            color: '#fff', fontFamily: "var(--font-archivo), 'Arial Black', sans-serif", fontStretch: '112%', fontSize: 'clamp(2rem, 4.4vw, 3.25rem)', fontWeight: 800,
            letterSpacing: '-0.03em', lineHeight: 1.02, margin: '0 0 16px', textWrap: 'balance',
          }}>
            Billboard &amp; OOH Advertising<br />Locations in Nigeria
          </h1>
          <p style={{
            color: '#DCE8F6', fontSize: '1.0625rem', lineHeight: 1.65,
            margin: '0 0 32px', maxWidth: 560, marginLeft: 'auto', marginRight: 'auto',
          }}>
            Billboards across Nigeria. Pick a city, see each board&apos;s photos and location, and request a quotation.
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link href="/marketplace" style={{
              background: '#fff', color: '#1B4F8A', textDecoration: 'none',
              padding: '13px 28px', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 700,
              boxShadow: '0 10px 24px -10px rgba(0,0,0,0.45)',
            }}>
              Browse all boards →
            </Link>
            <Link href="/marketplace?view=map" style={{
              background: 'rgba(255,255,255,0.08)', color: '#CBD5E1', textDecoration: 'none',
              padding: '13px 28px', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 600,
              border: '1px solid rgba(255,255,255,0.12)',
            }}>
              See them on a map
            </Link>
          </div>
        </div>
      </div>

      {/* ── CITY GRID ── */}
      <div style={{ background: '#F8FAFC', minHeight: '50vh' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto', padding: '56px 24px 80px' }}>

          {cities.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '80px 0', color: '#94A3B8' }}>
              <div style={{ fontSize: '2.5rem', marginBottom: 16 }}>🏙️</div>
              <p style={{ fontSize: '1rem' }}>No locations available yet. Check back soon.</p>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 28, flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px', letterSpacing: '-0.02em' }}>
                    Browse by City
                  </h2>
                  <p style={{ color: '#64748B', fontSize: '0.875rem', margin: 0 }}>
                    {totalCities} cit{totalCities !== 1 ? 'ies' : 'y'} · {totalBoards} board{totalBoards !== 1 ? 's' : ''}
                  </p>
                </div>
              </div>

              <div className="idx-city-grid" style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 20,
              }}>
                {cities.map((c, i) => (
                  <Link
                    key={c.city}
                    href={`/billboards/${toSlug(c.city)}`}
                    className="city-card"
                    style={{
                      display: 'block', textDecoration: 'none',
                      background: '#fff', borderRadius: 14,
                      border: '1px solid #E2E8F0',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Colour bar — ranked by city size */}
                    <div style={{
                      height: 4,
                      background: i === 0
                        ? 'linear-gradient(90deg, #1B4F8A, #3B82F6)'
                        : i < 3
                          ? 'linear-gradient(90deg, #7C3AED, #A78BFA)'
                          : i < 10
                            ? 'linear-gradient(90deg, #059669, #34D399)'
                            : '#E2E8F0',
                    }} />

                    <div style={{ padding: '18px 20px 20px' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
                        <div>
                          <h3 style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px', letterSpacing: '-0.02em' }}>
                            {c.city}
                          </h3>
                          <span style={{ color: '#64748B', fontSize: '0.8125rem' }}>
                            {c.count} board{c.count !== 1 ? 's' : ''}{c.state && c.state !== c.city ? ` · ${c.state}` : ''}
                          </span>
                        </div>
                        <span style={{
                          fontSize: '0.6875rem', fontWeight: 700, padding: '3px 8px', borderRadius: 5,
                          background: '#F0FDF4', color: '#15803D',
                        }}>
                          Available
                        </span>
                      </div>

                      {/* Rate range */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                        {c.minRate ? (
                          <>
                            <span style={{ color: '#475569', fontSize: '0.8125rem' }}>From</span>
                            <span style={{ color: '#0F172A', fontWeight: 700, fontSize: '0.9375rem' }}>{fmtRate(c.minRate)}</span>
                            <span style={{ color: '#94A3B8', fontSize: '0.8125rem' }}>to {fmtRate(c.maxRate)}/mo · guide</span>
                          </>
                        ) : (
                          <span style={{ color: '#475569', fontSize: '0.8125rem' }}>Prices set by owners, on request</span>
                        )}
                      </div>

                      {/* Format pills */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 16 }}>
                        {c.formats.slice(0, 4).map(fmt => (
                          <span key={fmt} style={{
                            fontSize: '0.6875rem', fontWeight: 500,
                            padding: '2px 7px', borderRadius: 4,
                            background: '#F1F5F9', color: '#475569',
                          }}>
                            {FORMAT_LABELS[fmt] || fmt}
                          </span>
                        ))}
                        {c.formats.length > 4 && (
                          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', padding: '2px 4px' }}>
                            +{c.formats.length - 4} more
                          </span>
                        )}
                      </div>

                      <div className="city-card-cta" style={{ color: '#94A3B8', fontSize: '0.8125rem', fontWeight: 600, transition: 'color 0.15s' }}>
                        View all boards →
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── FOOTER ── */}
      <footer style={{
        background: '#0F172A', padding: '40px 24px 28px',
        borderTop: '1px solid rgba(255,255,255,0.06)',
      }}>
        <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
          <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 24, height: 24, borderRadius: 6, background: 'linear-gradient(135deg, #1B4F8A, #3B82F6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ color: '#fff', fontSize: 12, fontWeight: 800 }}>O</span>
            </div>
            <span style={{ color: '#94A3B8', fontWeight: 600, fontSize: '0.875rem' }}>OOH Platform</span>
          </Link>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            {[['Find a board', '/marketplace'], ['Prices explained', '/#prices'], ['List your boards', '/signup?role=owner'], ['Sign in', '/auth/login'], ['Terms', '/terms'], ['Privacy', '/privacy']].map(([label, href]) => (
              <Link key={href} href={href} style={{ color: '#64748B', textDecoration: 'none', fontSize: '0.8125rem' }}>{label}</Link>
            ))}
          </div>
          <span style={{ color: '#475569', fontSize: '0.8125rem' }}>© 2026 OOH Platform</span>
        </div>
      </footer>
      <WhatsAppButton message="Hi, I'm looking for billboards in Nigeria. Can you help?" />
      <ShortlistTray />
    </>
  );
}
