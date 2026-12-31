export interface PCControlNetworkInterface {
    index?: number;
    alias?: string;
    description?: string;
    status?: string;
    mac?: string;
    dhcp?: boolean;
    ipv4?: string[];
    ipv6?: string[];
    dns?: string[];
    gateways?: string[];
}
