import type { PCControlTimerState } from './pCControlTimerState';
import type { PCControlUserPolicy } from './pCControlUserPolicy';
import type { PCControlUserStatusAppUsage } from './pCControlUserStatusAppUsage';
import type { PCControlLoginQuotaSummary } from './pCControlLoginQuotaSummary';
import type { PCControlAutologonScheduleStatus } from './pCControlAutologonScheduleStatus';

export interface PCControlUserStatus {
    policy?: PCControlUserPolicy;
    login_count?: number;
    login_remaining?: number;
    login_quotas?: PCControlLoginQuotaSummary[];
    schedule_statuses?: PCControlAutologonScheduleStatus[];
    period_start?: string;
    active_sessions?: number[];
    timer?: PCControlTimerState;
    app_usage?: PCControlUserStatusAppUsage;
    budget_date?: string;
    budget_used_seconds?: number;
    budget_bonus_minutes?: number;
    budget_total_minutes?: number;
    /** Remaining budget seconds for today, or -1 when no daily budget is configured. */
    budget_remaining_seconds?: number;
}
