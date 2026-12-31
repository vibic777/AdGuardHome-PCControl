import type { PCControlExhaustedAction } from './pCControlExhaustedAction';
import type { PCControlLoginLimit } from './pCControlLoginLimit';
import type { PCControlShutdownRule } from './pCControlShutdownRule';
import type { PCControlAutologonSchedule } from './pCControlAutologonSchedule';

export interface PCControlUserPolicy {
    id?: string;
    username?: string;
    enabled?: boolean;
    /** PC Control manages Windows automatic logon for this account using its login quotas. */
    autologon_managed?: boolean;
    autologon_schedules?: PCControlAutologonSchedule[];
    /** Manually block the user: every active session is locked on each monitor scan while applications keep running. */
    blocked?: boolean;
    login_limit?: PCControlLoginLimit;
    shutdown?: PCControlShutdownRule;
    /** Daily active-session time budget in minutes.  Zero disables the budget.  Consumed time is persisted on every monitor scan, so an abrupt power loss costs at most one scan interval.  A locked or disconnected session does not consume the budget. */
    daily_minutes?: number;
    exhausted_action?: PCControlExhaustedAction;
    exhausted_grace_minutes?: number;
}
