import type { PCControlApplicationAction } from './pCControlApplicationAction';

export interface PCControlApplicationPolicy {
    id?: string;
    user_id?: string;
    display_name?: string;
    match?: string;
    action?: PCControlApplicationAction;
    daily_minutes?: number;
    enabled?: boolean;
}
