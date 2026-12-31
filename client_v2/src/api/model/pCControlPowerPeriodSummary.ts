import type { PCControlPeriod } from './pCControlPeriod';

export interface PCControlPowerPeriodSummary {
    period?: PCControlPeriod;
    online_seconds?: number;
    offline_seconds?: number;
}
