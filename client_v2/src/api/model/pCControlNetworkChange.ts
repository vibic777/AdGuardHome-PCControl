export interface PCControlNetworkChange {
    interface_index?: number;
    set_dns?: boolean;
    dns?: string[];
    set_gateway?: boolean;
    gateway?: string;
    set_ipv4?: boolean;
    ipv4_addresses?: string[];
    confirm_ip_change?: boolean;
    set_dhcp?: boolean;
    dhcp_enabled?: boolean;
    confirm_network_change?: boolean;
}
