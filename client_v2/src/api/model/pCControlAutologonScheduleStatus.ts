import type { PCControlLoginQuotaSummary } from './pCControlLoginQuotaSummary';

export interface PCControlAutologonScheduleStatus {
    schedule_id?: string;
    active?: boolean;
    allowed?: boolean;
    armed?: boolean;
    reason?: string;
    window_ends?: string;
    next_window?: string;
    login_quotas?: PCControlLoginQuotaSummary[];
}
