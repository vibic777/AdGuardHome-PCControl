import type { PCControlFirewallRule } from './pCControlFirewallRule';

export interface PCControlFirewallInventory {
    rules?: PCControlFirewallRule[];
    collected_at?: string;
}
