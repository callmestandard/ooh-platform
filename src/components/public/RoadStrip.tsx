/**
 * A low skyline with a danfo driving across it, for the bottom of page
 * headers. Drawn in SVG and moved with CSS, so it costs almost nothing. It
 * fills the width of its parent, which needs position: relative.
 */
const ROOFS: [number, number, number][] = [
  // x, width, height
  [0, 70, 34], [74, 46, 52], [124, 88, 28], [216, 40, 70], [260, 74, 42], [338, 54, 30], [396, 36, 86], [436, 82, 38], [522, 60, 56],
  [586, 90, 26], [680, 44, 64], [728, 72, 36], [804, 50, 78], [858, 86, 32], [948, 42, 58], [994, 76, 40], [1074, 58, 30], [1136, 38, 72], [1178, 84, 36], [1266, 60, 50], [1330, 90, 28], [1424, 46, 66],
];

export default function RoadStrip({ tone = 'night', height = 120 }: { tone?: 'night' | 'day'; height?: number }) {
  const night = tone === 'night';
  const back = night ? '#16386B' : '#B4D3EA', front = night ? '#0F2A54' : '#8FB9D9', win = night ? '#FFD48A' : '#DDF0FA';
  return (
    <div className="rs" aria-hidden="true" style={{ height }}>
      <style>{`
        .rs { position: absolute; left: 0; right: 0; bottom: 0; overflow: hidden; pointer-events: none; }
        .rs-sky { position: absolute; left: 0; bottom: 20px; width: max(100%, 1470px); height: calc(100% - 20px); }
        .rs-road { position: absolute; left: 0; right: 0; bottom: 0; height: 20px; background: repeating-linear-gradient(90deg, #F5F2E8 0 34px, transparent 34px 80px) 0 12px / 100% 2px no-repeat, #2B303A; }
        .rs-bus { position: absolute; bottom: 7px; left: 0; width: 74px; animation: rsDrive 26s linear -7s infinite; }
        .rs-two { animation-duration: 34s; animation-delay: -24s; }
        @keyframes rsDrive { from { transform: translateX(-90px); } to { transform: translateX(100vw); } }
        @media (prefers-reduced-motion: reduce) { .rs-bus { animation: none; transform: translateX(62vw); } .rs-two { transform: translateX(24vw); } }
        @media print { .rs { display: none; } }
      `}</style>
      <svg className="rs-sky" viewBox="0 0 1470 100" preserveAspectRatio="xMidYMax slice">
        {ROOFS.map(([x, w, h]) => <rect key={`b${x}`} x={(x + 640) % 1430} y={100 - h * 1.12} width={w} height={h * 1.12} fill={back} />)}
        {ROOFS.map(([x, w, h]) => <rect key={x} x={x} y={100 - h * 0.72} width={w} height={h * 0.72} fill={front} />)}
        {ROOFS.flatMap(([x, w, h], i) => Array.from({ length: Math.floor(w / 18) }, (_, k) => (
          (i * 7 + k * 5) % 3 ? <rect key={`${x}-${k}`} x={x + 7 + k * 17} y={100 - h * 0.72 + 8} width="6" height="7" fill={win} opacity=".85" /> : null
        )))}
        {/* One lit billboard over the roofs */}
        <rect x="1090" y="40" width="4" height="60" fill="#2B323D" />
        <rect x="1052" y="8" width="80" height="38" fill="#FFC21A" stroke="#2B323D" strokeWidth="3" />
      </svg>
      <div className="rs-road" />
      {['rs-bus', 'rs-bus rs-two'].map(c => (
        <svg key={c} className={c} viewBox="0 0 74 34">
          <path d="M4 28V9a5 5 0 0 1 5-5h50q4 0 6 4l5 10v10z" fill="#FFC21A" />
          <path d="M9 8h12v8H9zM24 8h12v8H24zM39 8h12v8H39zM54 8h5q2 0 3 2l3 6H54z" fill="#28323F" />
          <path d="M4 19.5h66M4 23h66" stroke="#15181E" strokeWidth="1.8" />
          <circle cx="18" cy="28" r="5" fill="#15181E" /><circle cx="56" cy="28" r="5" fill="#15181E" />
          <circle cx="18" cy="28" r="2" fill="#9AA5B4" /><circle cx="56" cy="28" r="2" fill="#9AA5B4" />
        </svg>
      ))}
    </div>
  );
}
