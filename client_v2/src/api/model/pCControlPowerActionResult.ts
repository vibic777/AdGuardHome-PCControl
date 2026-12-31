export interface PCControlPowerActionResult {
    executed?: boolean;
    reason?: string;
    affected_sessions?: number[];
}
