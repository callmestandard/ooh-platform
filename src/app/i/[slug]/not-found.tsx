export default function NotFound() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#F6F8FB' }}>
      <div style={{ maxWidth: 420, textAlign: 'center' }}>
        <h1 style={{ fontSize: '1.375rem', fontWeight: 700, color: '#0F172A', margin: '0 0 8px' }}>This link is no longer available</h1>
        <p style={{ color: '#526175', lineHeight: 1.6, margin: 0 }}>The owner may have withdrawn it. Ask the person who sent it for a new one.</p>
      </div>
    </main>
  );
}
