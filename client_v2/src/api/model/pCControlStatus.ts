import type { PCControlSession } from './pCControlSession';
import type { PCControlSystemShutdownState } from './pCControlSystemShutdownState';
import type { PCControlUserStatus } from './pCControlUserStatus';
import type { PCControlWindowsAuthConfig } from './pCControlWindowsAuthConfig';
import type { PCControlPowerPeriodSummary } from './pCControlPowerPeriodSummary';

export interface PCControlStatus {
    enabled?: boolean;
    dry_run?: boolean;
    /** AdGuard Home build version reported by this custom PC Control build. */
    version?: string;
    windows_auth?: PCControlWindowsAuthConfig;
    users?: PCControlUserStatus[];
    system_shutdown?: PCControlSystemShutdownState;
    sessions?: PCControlSession[];
    now?: string;
    last_scan_at?: string;
    power_stats?: PCControlPowerPeriodSummary[];
    /** Current state of the one-shot manual power action safety latch. */
    power_disarmed?: boolean;
}
