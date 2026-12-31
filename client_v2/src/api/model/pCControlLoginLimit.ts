import type { PCControlPeriod } from './pCControlPeriod';

export interface PCControlLoginLimit {
    count?: number;
    period?: PCControlPeriod;
    daily?: number;
    weekly?: number;
    monthly?: number;
    yearly?: number;
}
