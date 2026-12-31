export interface PCControlNotificationsConfig {
    enabled?: boolean;
    /** Message shown in the controlled user's session at login while a shutdown timer runs.  The {{TIME}}, {{DEADLINE}} and {{USER}} macros are substituted with real values. */
    login_template?: string;
    /** Message shown when the remaining time crosses a warning threshold.  Supports the same macros as the login template. */
    warning_template?: string;
    /** Remaining-time thresholds in minutes, e.g. [10, 5]. */
    warning_minutes?: number[];
}
