import type { PCControlFirewallRule } from './pCControlFirewallRule';

export interface PCControlFirewallRuleChange {
    operation: 'create' | 'update' | 'delete';
    rule: PCControlFirewallRule;
    confirmed: boolean;
}
