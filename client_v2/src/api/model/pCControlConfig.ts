import type { PCControlApplicationPolicy } from './pCControlApplicationPolicy';
import type { PCControlMonitorConfig } from './pCControlMonitorConfig';
import type { PCControlNetworkConfig } from './pCControlNetworkConfig';
import type { PCControlFirewallConfig } from './pCControlFirewallConfig';
import type { PCControlNotificationsConfig } from './pCControlNotificationsConfig';
import type { PCControlUserPolicy } from './pCControlUserPolicy';
import type { PCControlWatchdogConfig } from './pCControlWatchdogConfig';
import type { PCControlWindowsAuthConfig } from './pCControlWindowsAuthConfig';

export interface PCControlConfig {
    enabled?: boolean;
    dry_run?: boolean;
    windows_auth?: PCControlWindowsAuthConfig;
    monitor?: PCControlMonitorConfig;
    watchdog?: PCControlWatchdogConfig;
    network?: PCControlNetworkConfig;
    firewall?: PCControlFirewallConfig;
    notifications?: PCControlNotificationsConfig;
    users?: PCControlUserPolicy[];
    applications?: PCControlApplicationPolicy[];
}
