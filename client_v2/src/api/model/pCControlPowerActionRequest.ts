import type { PCControlPowerActionRequestAction } from './pCControlPowerActionRequestAction';

export interface PCControlPowerActionRequest {
    action: PCControlPowerActionRequestAction;
    /** Force running applications to close without forewarning users. */
    force?: boolean;
    /**
     * Delay before the action in seconds; zero means immediate.
     * @minimum 0
     * @maximum 315360000
     */
    timeout_seconds?: number;
    /** Comment shown by Windows during the timeout period. */
    comment?: string;
}
