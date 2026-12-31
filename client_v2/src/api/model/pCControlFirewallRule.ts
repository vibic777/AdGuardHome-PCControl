export interface PCControlFirewallRule {
    id?: string;
    name?: string;
    grouping?: string;
    description?: string;
    direction?: string;
    action?: string;
    enabled?: boolean;
    profiles?: string;
    protocol?: string;
    local_ports?: string;
    remote_ports?: string;
    local_addresses?: string;
    remote_addresses?: string;
    program?: string;
}
