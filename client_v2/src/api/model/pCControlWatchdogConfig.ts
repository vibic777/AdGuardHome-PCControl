export interface PCControlWatchdogConfig {
    enabled?: boolean;
    repair_interval_seconds?: number;
    main_task_name?: string;
    watchdog_task_name?: string;
}
