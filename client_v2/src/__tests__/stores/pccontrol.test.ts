import { describe, expect, it, vi } from 'vitest';

import {
    DEFAULT_LOGIN_NOTIFICATION_TEMPLATE,
    DEFAULT_WARNING_NOTIFICATION_TEMPLATE,
    normalizePCControlConfig,
} from 'panel/stores/pccontrol';

describe('normalizePCControlConfig', () => {
    it('fills safe defaults for an empty config', () => {
        expect(normalizePCControlConfig()).toEqual({
            enabled: false,
            dry_run: false,
            windows_auth: {
                enabled: false,
                admin_only: true,
                allow_fallback: false,
            },
            monitor: {
                enabled: true,
                scan_interval_seconds: 300,
            },
            watchdog: {
                enabled: true,
                repair_interval_seconds: 1800,
                main_task_name: 'AdGuardHome',
                watchdog_task_name: 'AdGuardHomeWatchdog',
            },
            network: {
                enabled: true,
                allow_mutation: false,
                require_ip_confirmation: true,
            },
            firewall: {
                allow_mutation: false,
            },
            notifications: {
                enabled: true,
                login_template: DEFAULT_LOGIN_NOTIFICATION_TEMPLATE,
                warning_template: DEFAULT_WARNING_NOTIFICATION_TEMPLATE,
                warning_minutes: [10, 5],
            },
            users: [],
            applications: [],
        });
    });

    it('preserves explicit nested values and policy arrays', () => {
        const config = normalizePCControlConfig({
            enabled: true,
            monitor: {
                enabled: false,
                scan_interval_seconds: 10,
            },
            network: {
                enabled: true,
                allow_mutation: true,
                require_ip_confirmation: false,
            },
            users: [
                {
                    id: 'child',
                    username: 'CHILDPC\\user',
                },
            ],
            applications: [
                {
                    id: 'game',
                    match: 'game.exe',
                },
            ],
        });

        expect(config.enabled).toBe(true);
        expect(config.monitor).toEqual({
            enabled: false,
            scan_interval_seconds: 10,
        });
        expect(config.network?.allow_mutation).toBe(true);
        expect(config.users).toHaveLength(1);
        expect(config.applications).toHaveLength(1);
    });
});

const apiMocks = vi.hoisted(() => ({
    pcControlGetConfig: vi.fn(),
    pcControlUpdateConfig: vi.fn(),
}));

vi.mock('panel/api/generated', () => ({
    pcControlGetConfig: apiMocks.pcControlGetConfig,
    pcControlUpdateConfig: apiMocks.pcControlUpdateConfig,
}));

vi.mock('panel/stores/toasts', () => ({
    addErrorToast: vi.fn(),
    addSuccessToast: vi.fn(),
}));

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

describe('mutatePCControlConfig', () => {
    it('saves mutations of a store-proxied config without DataCloneError', async () => {
        const { mutatePCControlConfig, refreshPCControlConfig } = await import(
            'panel/stores/pccontrol'
        );

        apiMocks.pcControlGetConfig.mockResolvedValue({
            enabled: true,
            dry_run: true,
            windows_auth: { enabled: true, admin_only: true, allow_fallback: false },
            monitor: { enabled: true, scan_interval_seconds: 300 },
            watchdog: {
                enabled: true,
                repair_interval_seconds: 1800,
                main_task_name: 'AdGuardHome',
                watchdog_task_name: 'AdGuardHomeWatchdog',
            },
            network: { enabled: true, allow_mutation: false, require_ip_confirmation: true },
            users: [
                {
                    id: 'childpc-user',
                    username: 'CHILDPC\\user',
                    enabled: true,
                    blocked: false,
                    login_limit: { count: 0, period: 'day' },
                    shutdown: { enabled: true, minutes: 125, comment: 'test' },
                    daily_minutes: 0,
                    exhausted_action: 'lock',
                    exhausted_grace_minutes: 1,
                },
            ],
            applications: [],
        });
        apiMocks.pcControlUpdateConfig.mockImplementation(async (config: unknown) => config);

        // Loading through the real store wraps nested objects in SolidJS
        // proxies; mutating the configuration must still reach the API.
        await refreshPCControlConfig();

        const ok = await mutatePCControlConfig((config) => ({
            ...config,
            dry_run: false,
        }));

        expect(ok).toBe(true);
        expect(apiMocks.pcControlUpdateConfig).toHaveBeenCalledTimes(1);
        const sent = apiMocks.pcControlUpdateConfig.mock.calls[0][0] as {
            dry_run?: boolean;
            users?: unknown[];
            windows_auth?: { enabled?: boolean };
        };
        expect(sent.dry_run).toBe(false);
        expect(sent.users).toHaveLength(1);
        expect(sent.windows_auth?.enabled).toBe(true);
    });
});
