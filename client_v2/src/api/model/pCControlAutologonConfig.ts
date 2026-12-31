export interface PCControlAutologonConfig {
    enabled?: boolean;
    username?: string;
    /** Write-only password stored in the Winlogon registry key exactly like the standard Windows autologon does. */
    password?: string;
    /** Controlled-user policy whose quota manages the machine-wide AutoAdminLogon registry flag. */
    managed_user_id?: string;
    /** Arm, cancel, or resume quota control for a one-time automatic logon. */
    one_shot_action?: string;
}
