// Remembers the board card a visitor just tapped, so the board's page can show
// its photo and name straight away instead of a spinner. Kept in memory only.

type Carried = { id: string; name: string; photo: string | null };
let last: Carried | null = null;

export function carryBoard(b: { id: string; name: string; photo_urls?: string[] | null }) {
  last = { id: b.id, name: b.name, photo: b.photo_urls?.[0] ?? null };
}

export function carriedBoard(id: string): Carried | null {
  return last?.id === id ? last : null;
}
