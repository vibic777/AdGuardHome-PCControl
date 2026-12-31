import type { PCControlLocalGroupMember } from './pCControlLocalGroupMember';

export interface PCControlLocalGroup {
    name?: string;
    sid?: string;
    description?: string;
    members?: PCControlLocalGroupMember[];
    members_error?: string;
}
