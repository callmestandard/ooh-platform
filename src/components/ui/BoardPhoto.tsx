'use client';

import { useState } from 'react';
import Image from 'next/image';

/** Photos we may resize: the ones in our own storage (see next.config.ts). */
const isOurs = (src: string) => /^https:\/\/hqbnmwwurbqlrfebfqfe\.supabase\.co\/storage\/v1\/object\/public\//.test(src);

/**
 * A board photo at the right size for the screen, filling its parent (which
 * needs a size and position: relative). It fades in once loaded, over a soft
 * placeholder, so cards never flash or jump.
 *
 * `sizes` is how wide the photo appears, e.g. "(max-width: 640px) 120px, 340px".
 */
export default function BoardPhoto({ src, alt, sizes, eager = false, fit = 'cover' }: {
  src: string; alt: string; sizes: string; eager?: boolean; fit?: 'cover' | 'contain';
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: '#E4ECF4', color: '#52667D', fontSize: '0.8125rem', fontWeight: 500 }}>Photo unavailable</span>;
  }
  return (
    <span style={{ position: 'absolute', inset: 0, background: 'linear-gradient(#CFE3F2, #E8EFF5 62%, #D9C3B2)' }}>
      <Image
        src={src} alt={alt} fill sizes={sizes} quality={70} unoptimized={!isOurs(src)}
        loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined}
        // A photo already in the browser's cache can finish before React is listening.
        ref={el => { if (el?.complete && el.naturalWidth) setReady(true); }}
        onLoad={() => setReady(true)} onError={() => setFailed(true)}
        style={{ objectFit: fit, opacity: ready ? 1 : 0, transition: 'opacity .35s ease' }}
      />
    </span>
  );
}
