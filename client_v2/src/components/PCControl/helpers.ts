import intl from 'panel/common/intl';

import type {
    PCControlApplicationAction,
    PCControlApplicationPolicy,
    PCControlExhaustedAction,
    PCControlNetworkChange,
    PCControlPowerActionRequest,
    PCControlPowerActionRequestAction,
    PCControlTimerState,
    PCControlUserPolicy,
} from 'panel/api/model';

export const DEFAULT_SHUTDOWN_COMMENT_TEMPLATE =
    '{{USER}}, {{CHANGE}} в {{DEADLINE}}. Осталось {{TIME}} минут.';

export const LEGACY_SHUTDOWN_COMMENT =
    'Время работы за компьютером закончилось. Компьютер будет выключен.';

export const userIDFromUsername = (username: string): string => {
    const normalized = username
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_.-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return normalized || 'user';
};

export type UserPolicyFormValues = {
    id: string;
    username: string;
    enabled: boolean;
    autologonManaged: boolean;
    loginDaily: string;
    loginWeekly: string;
    loginMonthly: string;
    loginYearly: string;
    shutdownEnabled: boolean;
    shutdownMinutes: string;
    shutdownComment: string;
    exhaustedAction: PCControlExhaustedAction;
    exhaustedGraceMinutes: string;
    blocked: boolean;
    dailyMinutes: string;
};

export const userPolicyFormValues = (policy?: PCControlUserPolicy): UserPolicyFormValues => {
    const legacyCount = policy?.login_limit?.count ?? 0;
    const legacyPeriod = policy?.login_limit?.period || 'day';
    return ({
    id: policy?.id || '',
    username: policy?.username || '',
    enabled: policy?.enabled ?? true,
    autologonManaged: policy?.autologon_managed ?? false,
    loginDaily: String(policy?.login_limit?.daily ?? (legacyPeriod === 'day' ? legacyCount : 0)),
    loginWeekly: String(policy?.login_limit?.weekly ?? (legacyPeriod === 'week' ? legacyCount : 0)),
    loginMonthly: String(policy?.login_limit?.monthly ?? (legacyPeriod === 'month' ? legacyCount : 0)),
    loginYearly: String(policy?.login_limit?.yearly ?? (legacyPeriod === 'year' ? legacyCount : 0)),
    shutdownEnabled: policy?.shutdown?.enabled ?? true,
    shutdownMinutes: String(policy?.shutdown?.minutes ?? 65),
    shutdownComment:
        !policy?.shutdown?.comment || policy.shutdown.comment === LEGACY_SHUTDOWN_COMMENT
            ? DEFAULT_SHUTDOWN_COMMENT_TEMPLATE
            : policy.shutdown.comment,
    exhaustedAction: policy?.exhausted_action || 'shutdown',
    exhaustedGraceMinutes: String(policy?.exhausted_grace_minutes ?? 5),
    blocked: policy?.blocked ?? false,
    dailyMinutes: String(policy?.daily_minutes ?? 0),
    });
};

const nonNegativeInteger = (value: string): number | undefined => {
    if (!/^\d+$/.test(value.trim())) {
        return undefined;
    }
    return Number(value.trim());
};

export const buildUserPolicy = (
    values: UserPolicyFormValues,
): { policy?: PCControlUserPolicy; error?: string } => {
    const username = values.username.trim();
    if (!username) {
        return { error: 'username_required' };
    }

    const loginDaily = nonNegativeInteger(values.loginDaily);
    const loginWeekly = nonNegativeInteger(values.loginWeekly);
    const loginMonthly = nonNegativeInteger(values.loginMonthly);
    const loginYearly = nonNegativeInteger(values.loginYearly);
    const shutdownMinutes = nonNegativeInteger(values.shutdownMinutes);
    const graceMinutes = nonNegativeInteger(values.exhaustedGraceMinutes);
    const dailyMinutes = nonNegativeInteger(values.dailyMinutes);

    if (
        loginDaily === undefined ||
        loginWeekly === undefined ||
        loginMonthly === undefined ||
        loginYearly === undefined ||
        shutdownMinutes === undefined ||
        graceMinutes === undefined ||
        dailyMinutes === undefined
    ) {
        return { error: 'numbers_invalid' };
    }

    if (dailyMinutes > 1440) {
        return { error: 'daily_minutes_range' };
    }

    const id = values.id.trim() || userIDFromUsername(username);

    return {
        policy: {
            id,
            username,
            enabled: values.enabled,
            autologon_managed: values.autologonManaged,
            blocked: values.blocked,
            login_limit: {
                count: 0,
                period: 'day',
                daily: loginDaily,
                weekly: loginWeekly,
                monthly: loginMonthly,
                yearly: loginYearly,
            },
            shutdown: {
                enabled: values.shutdownEnabled,
                minutes: shutdownMinutes,
                comment: values.shutdownComment.trim(),
            },
            exhausted_action: values.exhaustedAction,
            exhausted_grace_minutes: graceMinutes,
            daily_minutes: dailyMinutes,
        },
    };
};

export type ApplicationPolicyFormValues = {
    id: string;
    userID: string;
    displayName: string;
    match: string;
    action: PCControlApplicationAction;
    dailyMinutes: string;
    enabled: boolean;
};

export const applicationPolicyFormValues = (
    policy?: PCControlApplicationPolicy,
): ApplicationPolicyFormValues => ({
    id: policy?.id || '',
    userID: policy?.user_id || '',
    displayName: policy?.display_name || '',
    match: policy?.match || '',
    action: policy?.action || 'deny',
    dailyMinutes: String(policy?.daily_minutes ?? 0),
    enabled: policy?.enabled ?? true,
});

export const buildApplicationPolicy = (
    values: ApplicationPolicyFormValues,
): { policy?: PCControlApplicationPolicy; error?: string } => {
    const match = values.match.trim();
    if (!match) {
        return { error: 'match_required' };
    }

    const dailyMinutes = nonNegativeInteger(values.dailyMinutes);
    if (dailyMinutes === undefined) {
        return { error: 'numbers_invalid' };
    }

    const displayName = values.displayName.trim() || match;
    const id = values.id.trim() || userIDFromUsername(`${values.userID || 'all'}-${match}`);

    return {
        policy: {
            id,
            user_id: values.userID,
            display_name: displayName,
            match,
            action: values.action,
            daily_minutes: dailyMinutes,
            enabled: values.enabled,
        },
    };
};

export const executableNameFromPath = (path?: string): string => {
    const normalized = (path || '').trim();
    if (!normalized) {
        return '';
    }
    const separatorIndex = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
    return normalized.slice(separatorIndex + 1);
};

const noisyProcessNames = new Set([
    'adguardhome.exe',
    'system',
    'registry',
    'smss.exe',
    'csrss.exe',
    'wininit.exe',
    'winlogon.exe',
    'services.exe',
    'lsass.exe',
    'svchost.exe',
    'dwm.exe',
    'explorer.exe',
    'taskhostw.exe',
    'sihost.exe',
    'ctfmon.exe',
    'securityhealth.exe',
    'applicationframehost.exe',
    'runtimebroker.exe',
    'searchhost.exe',
    'startmenuexperiencehost.exe',
    'shellexperiencehost.exe',
    'textinputhost.exe',
    'backgroundtaskhost.exe',
    'dllhost.exe',
    'smartscreen.exe',
]);

export const isNoisyProcessName = (name?: string): boolean =>
    noisyProcessNames.has(executableNameFromPath(name).toLowerCase());

export const parseListInput = (value: string): string[] =>
    value
        .split(/[\n,;]+/)
        .map((item) => item.trim())
        .filter(Boolean);

export const buildNetworkChange = (values: {
    interfaceIndex: string;
    setDNS: boolean;
    dns: string;
    setGateway: boolean;
    gateway: string;
    setIPv4: boolean;
    ipv4: string;
    confirmIPChange: boolean;
    setDHCP: boolean;
    dhcpEnabled: boolean;
    confirmNetworkChange: boolean;
}): { change?: PCControlNetworkChange; error?: string } => {
    const interfaceIndex = Number(values.interfaceIndex);
    if (!Number.isInteger(interfaceIndex) || interfaceIndex <= 0) {
        return { error: 'interface_required' };
    }

    const change: PCControlNetworkChange = {
        interface_index: interfaceIndex,
        set_dns: values.setDNS,
        set_gateway: values.setGateway,
        set_ipv4: values.setIPv4,
        confirm_ip_change: values.confirmIPChange,
        set_dhcp: values.setDHCP,
        dhcp_enabled: values.dhcpEnabled,
        confirm_network_change: values.confirmNetworkChange,
    };

    if (values.setDNS) {
        const dns = parseListInput(values.dns);
        if (dns.length === 0) {
            return { error: 'dns_required' };
        }
        change.dns = dns;
    }

    if (values.setGateway) {
        const gateway = values.gateway.trim();
        if (!gateway) {
            return { error: 'gateway_required' };
        }
        change.gateway = gateway;
    }

    if (values.setIPv4) {
        const ipv4 = parseListInput(values.ipv4);
        if (ipv4.length === 0) {
            return { error: 'ipv4_required' };
        }
        change.ipv4_addresses = ipv4;
    }

    if (values.setDHCP && !values.confirmNetworkChange) {
        return { error: 'dhcp_confirmation_required' };
    }

    if (!values.setDNS && !values.setGateway && !values.setIPv4) {
        return { error: 'nothing_to_apply' };
    }

    return { change };
};

export const formatDateTime = (value?: string): string => {
    if (!value) {
        return '—';
    }
    // Go's zero time serializes as year 1 and means "no value", not a date.
    if (value.startsWith('0001-')) {
        return '—';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    if (date.getFullYear() <= 1) {
        return '—';
    }
    return date.toLocaleString();
};

export const timerSummary = (timer?: PCControlTimerState, now = Date.now()): string => {
    if (!timer?.deadline) {
        return '—';
    }
    const deadline = formatDateTime(timer.deadline);
    const remainingSeconds = Math.ceil((new Date(timer.deadline).getTime() - now) / 1000);
    const remaining = remainingSeconds > 0
        ? intl.getMessage('pccontrol_timer_remaining', {
              time: formatMinutes(Math.ceil(remainingSeconds / 60)),
          })
        : intl.getMessage('pccontrol_timer_deadline_reached');
    return [deadline, remaining, timer.comment].filter(Boolean).join(' — ');
};

export const joinValues = (values?: string[]): string =>
    values && values.length > 0 ? values.join(', ') : '—';

export type PowerActionFormValues = {
    action: PCControlPowerActionRequestAction;
    force: boolean;
    timeoutMode: 'now' | 'custom';
    timeoutSeconds: string;
    useComment: boolean;
    comment: string;
};

export const powerActionFormValues = (): PowerActionFormValues => ({
    action: 'shutdown',
    force: false,
    timeoutMode: 'now',
    timeoutSeconds: '60',
    useComment: false,
    comment: '',
});

export const isTimedPowerAction = (action: PCControlPowerActionRequestAction): boolean =>
    ['shutdown', 'reboot', 'reboot_apps', 'reboot_recovery'].includes(action);

export const buildPowerActionRequest = (
    values: PowerActionFormValues,
): { request?: PCControlPowerActionRequest; error?: string } => {
    const timed = isTimedPowerAction(values.action);

    let timeoutSeconds = 0;
    if (timed && values.timeoutMode === 'custom') {
        const parsed = nonNegativeInteger(values.timeoutSeconds);
        if (parsed === undefined) {
            return { error: 'timeout_invalid' };
        }
        timeoutSeconds = parsed;
    }

    const comment = timed && values.useComment ? values.comment.trim() : '';

    return {
        request: {
            action: values.action,
            force: timed ? values.force : false,
            timeout_seconds: timeoutSeconds,
            comment,
        },
    };
};

// formatBudgetMinutes renders a minute count as a compact human-readable
// string like "1 ч 25 мин" / "1h 25m".
export const formatMinutes = (minutes: number): string => {
    if (minutes < 60) {
        return intl.getMessage('pccontrol_time_minutes_short', { count: minutes });
    }
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (m === 0) {
        return intl.getMessage('pccontrol_time_hours_short', { count: h });
    }
    return intl.getMessage('pccontrol_time_hours_minutes_short', { hours: h, minutes: m });
};

// budgetSummary describes the daily time budget state of one user for the
// users table: used/total plus remaining time.
export const budgetSummary = (user: {
    budget_used_seconds?: number;
    budget_total_minutes?: number;
    budget_remaining_seconds?: number;
}): { line: string; remaining: string; over: boolean } => {
    const total = user.budget_total_minutes ?? 0;
    if (total <= 0) {
        return { line: intl.getMessage('pccontrol_budget_unlimited'), remaining: '', over: false };
    }
    const usedMin = Math.floor((user.budget_used_seconds ?? 0) / 60);
    const remainSec = user.budget_remaining_seconds ?? 0;
    const over = remainSec <= 0;
    const remaining = over
        ? intl.getMessage('pccontrol_budget_exhausted_label')
        : intl.getMessage('pccontrol_budget_remaining', {
              time: formatMinutes(Math.ceil(remainSec / 60)),
          });
    return {
        line: `${formatMinutes(usedMin)} / ${formatMinutes(total)}`,
        remaining,
        over,
    };
};
