// "Share my boards" (migration 072): types and small helpers used by the
// server, the public page and the dashboard.

export type Brand = { name: string; logoUrl: string | null; color: string; phone: string | null; email: string | null; website: string | null };

export type SharedBoard = {
  id: string; name: string; place: string; address: string | null; city: string | null; format: string;
  size: string | null; faces: number | null; lit: boolean | null; photo: string | null; map: string | null; monthly: number | null;
};

export type Scope = 'all' | 'city' | 'boards';
export type Selection = { scope: Scope; city?: string | null; boardIds?: string[] | null; showPrices: boolean; title?: string | null };

export type InventoryLink = {
  id: string; token: string; title: string | null; scope: Scope; city: string | null; board_ids: string[] | null; show_prices: boolean;
  created_at: string; revoked_at: string | null; open_count: number; last_opened_at: string | null;
};
export type InventoryRequest = {
  id: string; board_name: string | null; name: string; company: string | null; contact: string; message: string | null; status: 'new' | 'handled'; created_at: string;
};

export const DEFAULT_COLOR = '#1B4F8A';
export const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;

/** "Ọ̀ṣun" → "Osun", for links and file names. */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slugOf = (s: string) => plain(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');

/** "/i/abiok-<token>": the owner's name is for people to read; only the token counts. */
export const inventoryPath = (name: string, token: string) => `/i/${slugOf(name) ? `${slugOf(name)}-` : ''}${token}`;
export const tokenFromSlug = (slug: string) => slug.match(/(?:^|-)([0-9a-f]{32})$/)?.[1] ?? null;

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Readable text on top of the brand colour. */
export const inkOn = (hex: string) => (1.05 / (luminance(hex) + 0.05) >= 4.5 ? '#FFFFFF' : '#0F172A');
/** The brand colour for text and lines on white, or dark navy when it is too pale to read. */
export const onWhite = (hex: string) => (inkOn(hex) === '#FFFFFF' ? hex : '#0F172A');

export function describeBoards(boards: { city: string | null }[]) {
  const cities = [...new Set(boards.map(b => b.city).filter((c): c is string => !!c))];
  const n = `${boards.length} board${boards.length === 1 ? '' : 's'}`;
  if (!cities.length) return n;
  return cities.length <= 3 ? `${n} in ${cities.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : `${n} in ${cities.length} cities`;
}
