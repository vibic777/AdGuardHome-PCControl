export interface WebUsersListEntry {
    name?: string;
    /** The login currently resolves to a Windows-backed sign-in; the legacy password only acts as the fallback for such logins. */
    windows_backed?: boolean;
    /** The legacy password can actually sign in under the current authentication configuration. */
    effective?: boolean;
}
