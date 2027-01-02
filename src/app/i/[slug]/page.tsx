import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadPublicLink } from '@/lib/inventory-server';
import { describeBoards, tokenFromSlug } from '@/lib/inventory';
import SharedInventory from '@/components/share/SharedInventory';

export const dynamic = 'force-dynamic';

// A media owner's boards under their own name and logo (072). Anyone with the
// link can open it; it is kept out of search engines.

const load = cache((slug: string) => loadPublicLink(tokenFromSlug(slug)));
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const link = await load((await params).slug);
  if (!link) return { title: 'Link not available', robots: { index: false } };
  const title = { absolute: `${link.brand.name}: ${link.title || 'Billboard locations'}` };
  const description = `${describeBoards(link.boards)}. See photos, sizes and locations, and ask for a quote.`;
  const image = link.brand.logoUrl ?? link.boards.find(b => b.photo)?.photo;
  return {
    title, description, robots: { index: false, follow: false },
    openGraph: { title: title.absolute, description, siteName: link.brand.name, type: 'website', ...(image ? { images: [{ url: image }] } : {}) },
  };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const link = await load(slug);
  if (!link) notFound();
  return <SharedInventory token={tokenFromSlug(slug)!} title={link.title} brand={link.brand} boards={link.boards} showPrices={link.showPrices} />;
}
