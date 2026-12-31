export interface WebUserPasswordUpdate {
    name: string;
    /** @minLength 8 */
    new_password: string;
}
