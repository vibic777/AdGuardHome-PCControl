import { describe, expect, it } from 'vitest';

import {
    applicationPolicyFormValues,
    budgetSummary,
    formatMinutes,
    buildApplicationPolicy,
    buildNetworkChange,
    buildPowerActionRequest,
    buildUserPolicy,
    executableNameFromPath,
    formatDateTime,
    isNoisyProcessName,
    isTimedPowerAction,
    parseListInput,
    powerActionFormValues,
    userIDFromUsername,
    userPolicyFormValues,
} from 'panel/components/PCControl/helpers';
import { effectiveFontScale, effectiveWideLayout } from 'panel/components/PCControl/layoutMode';
import { DEFAULT_SHUTDOWN_COMMENT_TEMPLATE } from 'panel/components/PCControl/helpers';

describe('PC Control helpers', () => {
    it('builds a user policy with defaults generated from username', () => {
        const result = buildUserPolicy({
            ...userPolicyFormValues(),
            username: ' CHILDPC\\user ',
            loginDaily: '2',
            shutdownMinutes: '65',
            exhaustedGraceMinutes: '5',
        });

        expect(result.error).toBeUndefined();
        expect(result.policy).toEqual({
            id: 'childpc-user',
            blocked: false,
            username: 'CHILDPC\\user',
            enabled: true,
            autologon_managed: false,
            login_limit: {
                count: 0,
                period: 'day',
                daily: 2,
                weekly: 0,
                monthly: 0,
                yearly: 0,
            },
            shutdown: {
                enabled: true,
                minutes: 65,
                comment: DEFAULT_SHUTDOWN_COMMENT_TEMPLATE,
            },
            exhausted_action: 'shutdown',
            exhausted_grace_minutes: 5,
            daily_minutes: 0,
        });
    });

    it('preserves the blocked flag through the form roundtrip', () => {
        const values = userPolicyFormValues({
            id: 'child',
            username: 'CHILDPC\\user',
            enabled: true,
            blocked: true,
        } as never);
        expect(values.blocked).toBe(true);

        const result = buildUserPolicy({ ...values, username: 'CHILDPC\\user' });
        expect(result.policy?.blocked).toBe(true);
    });

    it('defaults the blocked flag to false for new policies', () => {
        const result = buildUserPolicy({ ...userPolicyFormValues(), username: 'user' });
        expect(result.policy?.blocked).toBe(false);
    });

    it('rejects a user policy without username', () => {
        const result = buildUserPolicy(userPolicyFormValues());
        expect(result.policy).toBeUndefined();
        expect(result.error).toBe('username_required');
    });

    it('rejects negative or fractional numeric fields', () => {
        const result = buildUserPolicy({
            ...userPolicyFormValues(),
            username: 'user',
            loginDaily: '1.5',
        });
        expect(result.policy).toBeUndefined();
        expect(result.error).toBe('numbers_invalid');
    });

    it('builds an application policy and preserves the selected scope', () => {
        const result = buildApplicationPolicy({
            ...applicationPolicyFormValues(),
            userID: 'child',
            displayName: 'Game',
            match: 'game.exe',
            action: 'time_limit',
            dailyMinutes: '60',
        });

        expect(result.error).toBeUndefined();
        expect(result.policy).toMatchObject({
            user_id: 'child',
            display_name: 'Game',
            match: 'game.exe',
            action: 'time_limit',
            daily_minutes: 60,
            enabled: true,
        });
    });

    it('extracts executable names from Windows and Unix-style paths', () => {
        expect(executableNameFromPath('C:\\Games\\game.exe')).toBe('game.exe');
        expect(executableNameFromPath('C:/Games/game.exe')).toBe('game.exe');
        expect(executableNameFromPath('game.exe')).toBe('game.exe');
        expect(executableNameFromPath('')).toBe('');
    });

    it('filters noisy infrastructure processes from application suggestions', () => {
        expect(isNoisyProcessName('runtimebroker.exe')).toBe(true);
        expect(isNoisyProcessName('C:\\Windows\\System32\\svchost.exe')).toBe(true);
        expect(isNoisyProcessName('game.exe')).toBe(false);
    });

    it('parses DNS lists from commas, semicolons, and lines', () => {
        expect(parseListInput('1.1.1.1, 8.8.8.8;9.9.9.9\n10.0.0.1')).toEqual([
            '1.1.1.1',
            '8.8.8.8',
            '9.9.9.9',
            '10.0.0.1',
        ]);
    });

    it('builds a DNS network change without touching IPv4', () => {
        const result = buildNetworkChange({
            interfaceIndex: '7',
            setDNS: true,
            dns: '1.1.1.1\n8.8.8.8',
            setGateway: false,
            gateway: '',
            setIPv4: false,
            ipv4: '',
            confirmIPChange: false,
            setDHCP: false,
            dhcpEnabled: false,
            confirmNetworkChange: false,
        });

        expect(result.error).toBeUndefined();
        expect(result.change).toEqual({
            interface_index: 7,
            set_dns: true,
            dns: ['1.1.1.1', '8.8.8.8'],
            set_gateway: false,
            set_ipv4: false,
            confirm_ip_change: false,
            set_dhcp: false,
            dhcp_enabled: false,
            confirm_network_change: false,
        });
    });

    it('requires an explicit value when IPv4 change is selected', () => {
        const result = buildNetworkChange({
            interfaceIndex: '7',
            setDNS: false,
            dns: '',
            setGateway: false,
            gateway: '',
            setIPv4: true,
            ipv4: '',
            confirmIPChange: true,
            setDHCP: false,
            dhcpEnabled: false,
            confirmNetworkChange: false,
        });

        expect(result.change).toBeUndefined();
        expect(result.error).toBe('ipv4_required');
    });

    it('normalizes usernames into stable policy ids', () => {
        expect(userIDFromUsername('CHILDPC\\user')).toBe('childpc-user');
        expect(userIDFromUsername('Child One')).toBe('child-one');
    });
});

describe('PC Control power action builder', () => {
    it('marks only shutdown-family actions as timed', () => {
        expect(isTimedPowerAction('shutdown')).toBe(true);
        expect(isTimedPowerAction('reboot')).toBe(true);
        expect(isTimedPowerAction('reboot_apps')).toBe(true);
        expect(isTimedPowerAction('reboot_recovery')).toBe(true);
        expect(isTimedPowerAction('logoff')).toBe(false);
        expect(isTimedPowerAction('hibernate')).toBe(false);
        expect(isTimedPowerAction('abort')).toBe(false);
    });

    it('builds an immediate shutdown request by default', () => {
        const result = buildPowerActionRequest(powerActionFormValues());

        expect(result.error).toBeUndefined();
        expect(result.request).toEqual({
            action: 'shutdown',
            force: false,
            timeout_seconds: 0,
            comment: '',
        });
    });

    it('passes force, delay and comment for timed actions', () => {
        const result = buildPowerActionRequest({
            ...powerActionFormValues(),
            action: 'reboot',
            force: true,
            timeoutMode: 'custom',
            timeoutSeconds: '120',
            useComment: true,
            comment: '  Save your work  ',
        });

        expect(result.error).toBeUndefined();
        expect(result.request).toEqual({
            action: 'reboot',
            force: true,
            timeout_seconds: 120,
            comment: 'Save your work',
        });
    });

    it('rejects a non-numeric custom delay', () => {
        const result = buildPowerActionRequest({
            ...powerActionFormValues(),
            timeoutMode: 'custom',
            timeoutSeconds: '1.5',
        });

        expect(result.request).toBeUndefined();
        expect(result.error).toBe('timeout_invalid');
    });

    it('drops force, delay and comment for immediate actions', () => {
        const result = buildPowerActionRequest({
            ...powerActionFormValues(),
            action: 'abort',
            force: true,
            timeoutMode: 'custom',
            timeoutSeconds: '300',
            useComment: true,
            comment: 'ignored',
        });

        expect(result.error).toBeUndefined();
        expect(result.request).toEqual({
            action: 'abort',
            force: false,
            timeout_seconds: 0,
            comment: '',
        });
    });
});

describe('formatDateTime', () => {
    it('renders empty values as a dash', () => {
        expect(formatDateTime(undefined)).toBe('—');
        expect(formatDateTime('')).toBe('—');
    });

    it('renders Go zero time as a dash instead of year 1', () => {
        expect(formatDateTime('0001-01-01T00:00:00Z')).toBe('—');
    });

    it('formats real dates', () => {
        const result = formatDateTime('2026-12-27T10:00:00Z');
        expect(result).not.toBe('—');
        expect(result).toContain('2026');
    });
});

describe('PC Control layout preferences', () => {
    it('forces wide layout in desktop mode regardless of viewport', () => {
        expect(effectiveWideLayout('desktop', 500)).toBe(true);
        expect(effectiveWideLayout('mobile', 1600)).toBe(false);
    });

    it('follows viewport width in auto mode', () => {
        expect(effectiveWideLayout('auto', 1400)).toBe(true);
        expect(effectiveWideLayout('auto', 700)).toBe(false);
    });

    it('scales fonts by explicit choice', () => {
        expect(effectiveFontScale('small', true)).toBeCloseTo(0.85);
        expect(effectiveFontScale('normal', false)).toBe(1);
        expect(effectiveFontScale('large', true)).toBeCloseTo(1.2);
    });

    it('auto font follows the effective layout width', () => {
        expect(effectiveFontScale('auto', true)).toBe(1);
        expect(effectiveFontScale('auto', false)).toBeCloseTo(0.85);
    });

    it('carries daily minutes through the form roundtrip', () => {
        const values = userPolicyFormValues({
            id: 'child',
            username: 'CHILDPC\\user',
            enabled: true,
            daily_minutes: 120,
        } as never);
        expect(values.dailyMinutes).toBe('120');

        const result = buildUserPolicy({ ...values, username: 'CHILDPC\\user' });
        expect(result.error).toBeUndefined();
        expect(result.policy?.daily_minutes).toBe(120);
    });

    it('rejects daily minutes above 1440', () => {
        const result = buildUserPolicy({
            ...userPolicyFormValues(),
            username: 'CHILDPC\\user',
            dailyMinutes: '1500',
        });
        expect(result.policy).toBeUndefined();
        expect(result.error).toBe('daily_minutes_range');
    });

    it('rejects non-numeric daily minutes', () => {
        const result = buildUserPolicy({
            ...userPolicyFormValues(),
            username: 'CHILDPC\\user',
            dailyMinutes: 'abc',
        });
        expect(result.error).toBe('numbers_invalid');
    });

    it('formats minutes compactly', () => {
        expect(formatMinutes(45)).toBe('45 min');
        expect(formatMinutes(60)).toBe('1 h');
        expect(formatMinutes(85)).toBe('1 h 25 min');
    });

    it('summarizes the budget state', () => {
        expect(budgetSummary({ budget_total_minutes: 0 }).line).toBe('No daily limit configured');

        const active = budgetSummary({
            budget_total_minutes: 120,
            budget_used_seconds: 45 * 60,
            budget_remaining_seconds: 75 * 60,
        });
        expect(active.line).toBe('45 min / 2 h');
        expect(active.over).toBe(false);
        expect(active.remaining).toContain('1 h 15 min');

        const over = budgetSummary({
            budget_total_minutes: 60,
            budget_used_seconds: 65 * 60,
            budget_remaining_seconds: 0,
        });
        expect(over.over).toBe(true);
    });
});
