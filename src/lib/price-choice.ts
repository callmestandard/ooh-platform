/**
 * Each media owner decides whether buyers see their prices (migration 071).
 * Not asked yet counts as "no": the database returns a price only for owners
 * who said yes, whatever this code does. Used on buyer pages while the site-wide
 * SHOW_PRICES switch (mvp.ts) is off.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';

/** true = show, false = keep private, null = not asked yet (hidden). */
export type PriceChoice = boolean | null;

export const PUBLIC_PRICE_NOTE = 'The owner’s price. Your quotation confirms the final price for your dates.';

/** Monthly prices owners agreed to show, by board id. Empty if the migration isn't run yet. */
export async function fetchPublicPrices(boardIds: string[], client: SupabaseClient = supabase): Promise<Record<string, number>> {
  const ids = [...new Set(boardIds.filter(Boolean))];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 500) chunks.push(ids.slice(i, i + 500));
  const out: Record<string, number> = {};
  await Promise.all(chunks.map(async chunk => {
    const { data, error } = await client.rpc('board_public_prices', { p_board_ids: chunk });
    if (error) return;
    for (const r of (data ?? []) as { board_id: string; monthly: number }[]) {
      if (Number(r.monthly) > 0) out[r.board_id] = Number(r.monthly);
    }
  }));
  return out;
}

/** The signed-in owner's own answer, or null if the setting isn't available (071 not run). */
export async function loadMyPriceChoice(): Promise<{ show: PriceChoice; canChange: boolean } | null> {
  const { data, error } = await supabase.rpc('my_price_choice');
  if (error || !data) return null;
  const d = data as { show: PriceChoice; can_change: boolean | null };
  return { show: d.show ?? null, canChange: !!d.can_change };
}

/** Saves the owner's answer. Returns an error message, or null when saved. */
export async function saveMyPriceChoice(show: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('set_my_price_choice', { p_show: show });
  return error?.message ?? null;
}

/** Admin: every owner's answer by owner key, or null if the setting isn't available (071 not run). */
export async function loadPriceChoices(): Promise<Record<string, boolean> | null> {
  const { data, error } = await supabase.from('owner_price_choices').select('owner_key, show_prices').limit(5000);
  if (error) return null;
  return Object.fromEntries((data as { owner_key: string; show_prices: boolean }[]).map(r => [r.owner_key, r.show_prices]));
}

/** Admin: records what an owner told us. Returns an error message, or null when saved. */
export async function saveOwnerPriceChoice(ownerKey: string, show: PriceChoice): Promise<string | null> {
  const { error } = await supabase.rpc('admin_set_price_choice', { p_owner_key: ownerKey, p_show: show });
  return error?.message ?? null;
}
