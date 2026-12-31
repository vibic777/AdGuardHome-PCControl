export interface PCControlAutologonInfo {
    enabled?: boolean;
    username?: string;
    domain?: string;
    /** Whether a password is currently stored.  The password itself is never returned by the API. */
    password_set?: boolean;
    managed_user_id?: string;
    one_shot_pending?: boolean;
    quota_paused?: boolean;
}
