import type { PCControlPeriod } from './pCControlPeriod';

export interface PCControlLoginQuotaSummary {
    period?: PCControlPeriod;
    limit?: number;
    used?: number;
    remaining?: number;
}
