import type { PCControlLoginLimit } from './pCControlLoginLimit';
import type { PCControlScheduleApplicationGroup } from './pCControlScheduleApplicationGroup';

export interface PCControlAutologonSchedule {
    id?: string;
    name?: string;
    enabled?: boolean;
    priority?: number;
    highest_priority?: boolean;
    weekdays?: number[];
    dates?: string[];
    windows?: PCControlAutologonTimeWindow[];
    login_limit?: PCControlLoginLimit;
    application_groups?: PCControlScheduleApplicationGroup[];
}

export interface PCControlAutologonTimeWindow {
    start?: string;
    end?: string;
}
