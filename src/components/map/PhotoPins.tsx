'use client';

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { Marker, useMap } from './engine';

export type PhotoPin = { id: string; lng: number; lat: number; name: string; photo?: string | null; digital?: boolean };

/** More than this on screen and the plain dots carry on alone. */
const MAX_ON_SCREEN = 60;
const isOurs = (src: string) => /^https:\/\/hqbnmwwurbqlrfebfqfe\.supabase\.co\/storage\/v1\/object\/public\//.test(src);

/**
 * Small billboards standing on the map, each showing the board's own photo.
 * Drawn for boards on screen that are not inside a cluster, plus any
 * highlighted board (so pointing at a card raises its board out of a cluster).
 * The dots of BoardPins stay underneath and mark the exact spot.
 */
export default function PhotoPins({ sourceId, pins, activeIds, hideId, passThrough, onPinClick, onPinHover }: {
  /** The clustered source drawn by BoardPins. */
  sourceId: string;
  pins: PhotoPin[];
  activeIds: string[];
  /** Board whose card is open on the map: the card already shows its photo. */
  hideId?: string | null;
  /** Let clicks reach the map (while an area is being drawn). */
  passThrough?: boolean;
  onPinClick: (id: string) => void;
  onPinHover?: (id: string | null) => void;
}) {
  const { current: mapRef } = useMap();
  const [visible, setVisible] = useState<string[]>([]);
  const byId = useMemo(() => new Map(pins.map(p => [p.id, p])), [pins]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;
    const read = () => {
      if (!map.getSource(sourceId)) return;
      const box = map.getBounds();
      if (!box) return;
      const ids = new Set<string>();
      for (const f of map.querySourceFeatures(sourceId, { filter: ['!', ['has', 'point_count']] })) {
        if (f.geometry.type !== 'Point' || !f.properties?.id) continue;
        if (box.contains(f.geometry.coordinates as [number, number])) ids.add(String(f.properties.id));
      }
      const next = ids.size > MAX_ON_SCREEN ? [] : [...ids].sort();
      setVisible(prev => (prev.join() === next.join() ? prev : next));
    };
    const onData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => { if (e.sourceId === sourceId && e.isSourceLoaded) read(); };
    read();
    map.on('moveend', read);
    map.on('sourcedata', onData);
    return () => { map.off('moveend', read); map.off('sourcedata', onData); };
  }, [mapRef, sourceId]);

  const active = new Set(activeIds);
  const shown = [...new Set([...visible, ...activeIds])].filter(id => id !== hideId && byId.has(id)).map(id => byId.get(id)!);

  return (
    <>
      {shown.map(p => {
        const on = active.has(p.id);
        return (
          <Marker key={p.id} longitude={p.lng} latitude={p.lat} anchor="bottom"
            // Southern boards stand in front of northern ones, like a real street.
            style={{ zIndex: on ? 1000 : Math.round((90 - p.lat) * 5), pointerEvents: passThrough ? 'none' : undefined }}
            onClick={e => { e.originalEvent.stopPropagation(); onPinClick(p.id); }}>
            <button type="button" className={`pp${on ? ' on' : ''}${p.digital ? ' led' : ''}`} aria-label={p.name} aria-pressed={on} data-photo-pin={p.id}
              onMouseEnter={() => onPinHover?.(p.id)} onMouseLeave={() => onPinHover?.(null)}>
              <span className="pp-face">
                {p.photo && <Image src={p.photo} alt="" width={68} height={46} quality={70} unoptimized={!isOurs(p.photo)} draggable={false} />}
              </span>
              <span className="pp-legs" aria-hidden="true" />
            </button>
          </Marker>
        );
      })}
      <style>{`
        .pp { display: flex; flex-direction: column; align-items: center; padding: 0; border: none; background: none; cursor: pointer; transform-origin: 50% 100%; transition: transform .18s cubic-bezier(.23,1,.32,1); animation: ppUp .26s cubic-bezier(.23,1,.32,1); touch-action: manipulation; }
        .pp-face { display: block; width: 68px; height: 46px; box-sizing: content-box; border: 3px solid #fff; border-radius: 4px; overflow: hidden; background: linear-gradient(#CFE3F2, #E8EFF5 62%, #D9C3B2); box-shadow: 0 0 0 1px rgba(10,24,54,.22), 0 5px 12px -3px rgba(10,24,54,.45); }
        .pp-face img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .pp.led .pp-face { border-color: #0A1836; }
        .pp-legs { width: 26px; height: 11px; border: solid #0A1836; border-width: 0 3px; box-sizing: border-box; }
        .pp:hover, .pp.on { transform: scale(1.14); }
        .pp.on .pp-face { border-color: #FFC21A; }
        .pp:focus-visible { outline: none; }
        .pp:focus-visible .pp-face { box-shadow: 0 0 0 3px #1B4F8A; }
        @keyframes ppUp { from { transform: scaleY(.2); opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .pp { animation: none; transition: none; } }
      `}</style>
    </>
  );
}
