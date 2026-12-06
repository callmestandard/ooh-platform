'use client';

// The numbers on menu items: what is waiting for this person right now.
// Each one asks the same question its page answers, so the menu and the
// page agree. A count that can't be loaded is left out (no badge), never
// shown as 0 by mistake. Refreshed on page change, when the tab regains
// focus, and every 90 seconds while it is visible.

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { DemoRole } from '@/lib/constants';
import { followUp, FOLLOW_UP_STAGES, type FollowUpRequest } from '@/lib/request-followup';

export type NavCounts = Partial<Record<
  'ownerRequests' | 'buyerYourMove' | 'adminRequests' | 'adminQuotations' | 'adminChecking' | 'adminClaims',
  number
>>;

const n = (r: { count: number | null; error: unknown }) => (r.error ? undefined : r.count ?? 0);

async function ownerCounts(uid: string): Promise<NavCounts> {
  const { data: company } = await supabase.rpc('owner_company_of', { p_uid: uid });
  const ownerId = (company as string | null) ?? uid;
  // Requests sent to this owner, not yet answered, still open.
  const r = await supabase
    .from('availability_request_recipients')
    .select('id, request:availability_requests!inner(status)', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
    .is('responded_at', null)
    .eq('request.status', 'open');
  return { ownerRequests: n(r) };
}

async function buyerCounts(uid: string): Promise<NavCounts> {
  // Same as "need you" on My requests: a quotation to answer, or a deal to reply to.
  const r = await supabase
    .from('availability_requests')
    .select('id', { count: 'exact', head: true })
    .eq('agency_id', uid)
    .not('board_id', 'is', null)
    .in('stage', ['quote_received', 'negotiating']);
  return { buyerYourMove: n(r) };
}

async function adminCounts(): Promise<NavCounts> {
  const [reqs, drafts, replies, edits, claims] = await Promise.all([
    supabase.from('availability_requests')
      .select('stage, stage_updated_at, created_at, board:boards(owner_id), recipients:availability_request_recipients(owner_id)')
      .not('board_id', 'is', null).in('stage', FOLLOW_UP_STAGES).limit(1000),
    supabase.from('quotations').select('id', { count: 'exact', head: true }).eq('status', 'draft'),
    supabase.from('owner_link_replies').select('request_id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.rpc('admin_owner_board_edits'),
    supabase.from('board_claims').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ]);
  const checking = replies.error ? undefined : (replies.count ?? 0) + (edits.error ? 0 : ((edits.data as unknown[] | null)?.length ?? 0));
  return {
    adminRequests: reqs.error ? undefined : ((reqs.data ?? []) as unknown as FollowUpRequest[]).filter(r => followUp(r)).length,
    adminQuotations: n(drafts),
    adminChecking: checking,
    adminClaims: n(claims),
  };
}

export function useNavCounts(role: DemoRole, enabled: boolean, pathname: string): NavCounts {
  const [counts, setCounts] = useState<NavCounts>({});
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const bump = () => { if (document.visibilityState === 'visible') setTick(t => t + 1); };
    const timer = window.setInterval(bump, 90_000);
    window.addEventListener('focus', bump);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', bump); };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const next = role === 'owner' ? await ownerCounts(session.user.id)
          : role === 'agency' ? await buyerCounts(session.user.id)
          : role === 'admin' ? await adminCounts()
          : {};
        if (live) setCounts(next);
      } catch {
        // Counts are a convenience: leave the last ones shown.
      }
    })();
    return () => { live = false; };
  }, [role, enabled, pathname, tick]);

  return counts;
}
