import type { WebUsersListEntry } from './webUsersListEntry';
import type { WebUsersWindowsAuth } from './webUsersWindowsAuth';

export interface WebUsersListResponse {
    users?: WebUsersListEntry[];
    windows_auth?: WebUsersWindowsAuth;
}
