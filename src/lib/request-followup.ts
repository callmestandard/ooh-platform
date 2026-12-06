import type { RequestStage } from '@/lib/availability-requests';

// Why a buyer's board request needs someone from our team, or null.
// Shared by the admin Requests page and the count on its menu item, so the
// two always agree.

const DAY = 86_400_000;

export type FollowUpRequest = {
  stage: RequestStage;
  stage_updated_at: string | null;
  created_at: string;
  board: { owner_id: string | null } | null;
  recipients: unknown[] | null;
};

/** The board's owner has an account here (or was sent the request). */
export const ownerOnPlatform = (r: Pick<FollowUpRequest, 'board' | 'recipients'>) =>
  !!r.board?.owner_id || (r.recipients?.length ?? 0) > 0;

export function followUp(r: FollowUpRequest): string | null {
  const since = Date.now() - new Date(r.stage_updated_at || r.created_at).getTime();
  switch (r.stage) {
    case 'requested': return !ownerOnPlatform(r) ? 'Owner not on the platform — call them' : since > 2 * DAY ? 'No owner reply for 2 days' : null;
    case 'owner_responded': return since > DAY ? 'Owner answered — send the buyer a quotation' : null;
    case 'quote_received': return since > 3 * DAY ? "Buyer hasn't answered the quotation in 3 days" : null;
    case 'negotiating': return since > 3 * DAY ? 'Negotiation quiet for 3 days' : null;
    case 'accepted': return 'Quotation accepted — check with the owner, then confirm the booking';
    case 'booking_in_progress': return 'Booking in progress — confirm when done';
    default: return null;
  }
}

/** Stages in which followUp can say something: the open part of the journey. */
export const FOLLOW_UP_STAGES: RequestStage[] = ['requested', 'owner_responded', 'quote_received', 'negotiating', 'accepted', 'booking_in_progress'];
