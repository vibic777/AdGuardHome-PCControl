import { createStore } from 'solid-js/store';
import { untrack } from 'solid-js';

import {
    pcControlApplicationUsage,
    pcControlAudit,
    pcControlGetAppPolicies,
    pcControlGetConfig,
    pcControlInstalledApps,
    pcControlNetwork,
    pcControlNetworkApply,
    pcControlNotificationSend,
    pcControlNotificationTest,
    pcControlSessions,
    pcControlPowerAction,
    pcControlPowerSafety,
    pcControlPutAppPolicies,
    pcControlResetUserCounter,
    pcControlRunningApps,
    pcControlStatus,
    pcControlTimerCancel,
    pcControlTimerReset,
    pcControlTimerStart,
    pcControlFirewall,
    pcControlFirewallApply,
    pcControlUpdateConfig,
    pcControlUpdateUser,
    pcControlAutologonGet,
    pcControlAutologonSet,
    pcControlAccounts,
    pcControlAccountGroups,
    pcControlAccountGroupSetMember,
    pcControlAccountSetEnabled,
    pcControlAccountSetPassword,
    pcControlUserBlock,
    pcControlUserGrant,
    pcControlUserTimerAdjust,
    pcControlUsers,
    pcControlWatchdogRepair,
    usersList,
    usersUpdatePassword,
} from 'panel/api/generated';
import intl from 'panel/common/intl';
import type {
    PCControlApplicationPolicy,
    PCControlLocalAccount,
    PCControlLocalGroup,
    PCControlAutologonInfo,
    PCControlFirewallInventory,
    PCControlFirewallRuleChange,
    PCControlApplicationUsageSummary,
    PCControlAuditEvent,
    PCControlConfig,
    PCControlInstalledApplication,
    PCControlNetworkChange,
    PCControlNetworkInventory,
    PcControlSessions200Item,
    PCControlPowerActionRequest,
    PCControlPowerActionResult,
    PCControlProcessInfo,
    PCControlStatus,
    PCControlTimerRequest,
    PCControlTimerAdjustmentRequest,
    PCControlUserPolicy,
    PCControlUserStatus,
    WebUsersListEntry,
    WebUsersWindowsAuth,
} from 'panel/api/model';
import { addErrorToast, addSuccessToast } from './toasts';

type PCControlState = {
    initialized: boolean;
    loading: boolean;
    saving: boolean;
    actionProcessing: boolean;
    status?: PCControlStatus;
    config?: PCControlConfig;
    users: PCControlUserStatus[];
    usersLoaded: boolean;
    appPolicies: PCControlApplicationPolicy[];
    appPoliciesLoaded: boolean;
    processes: PCControlProcessInfo[];
    installedApplications: PCControlInstalledApplication[];
    installedApplicationsLoaded: boolean;
    installedApplicationsLoading: boolean;
    applicationUsage: PCControlApplicationUsageSummary[];
    applicationUsageLoaded: boolean;
    network?: PCControlNetworkInventory;
    networkLoaded: boolean;
    audit: PCControlAuditEvent[];
    auditLoaded: boolean;
    firewall?: PCControlFirewallInventory;
    firewallLoading: boolean;
    webUsers: WebUsersListEntry[];
    webUsersWindowsAuth?: WebUsersWindowsAuth;
    webUsersLoading: boolean;
    webUsersLoaded: boolean;
    autologon?: PCControlAutologonInfo;
    autologonLoading: boolean;
    sessions: PcControlSessions200Item[];
    sessionsLoading: boolean;
    accounts: PCControlLocalAccount[];
    accountsLoading: boolean;
    accountsLoaded: boolean;
    groups: PCControlLocalGroup[];
    groupsLoading: boolean;
    groupsLoaded: boolean;
};

const initialState: PCControlState = {
    initialized: false,
    loading: false,
    saving: false,
    actionProcessing: false,
    users: [],
    usersLoaded: false,
    appPolicies: [],
    appPoliciesLoaded: false,
    processes: [],
    installedApplications: [],
    installedApplicationsLoaded: false,
    installedApplicationsLoading: false,
    applicationUsage: [],
    applicationUsageLoaded: false,
    networkLoaded: false,
    audit: [],
    auditLoaded: false,
    firewallLoading: false,
    webUsers: [],
    webUsersLoading: false,
    webUsersLoaded: false,
    autologonLoading: false,
    accountsLoading: false,
    accounts: [],
    accountsLoaded: false,
    groups: [],
    groupsLoading: false,
    groupsLoaded: false,
    sessions: [],
    sessionsLoading: false,
};

const [state, setState] = createStore<PCControlState>(initialState);

export const pcControlState = untrack(() => state);

// Default notification templates mirror the backend constants in
// internal/pccontrol/config.go: the backend treats an empty template as
// "use the default", so the editor shows the effective text from the start.
export const DEFAULT_LOGIN_NOTIFICATION_TEMPLATE =
    '{{USER}}, компьютер выключится в {{DEADLINE}}. Осталось {{TIME}} минут.';
export const DEFAULT_WARNING_NOTIFICATION_TEMPLATE =
    'Внимание! До выключения компьютера осталось {{TIME}} минут. Сохрани всё, что нужно!';

export const normalizePCControlConfig = (config?: PCControlConfig): PCControlConfig => ({
    enabled: false,
    dry_run: false,
    ...config,
    windows_auth: {
        enabled: false,
        admin_only: true,
        allow_fallback: false,
        ...(config?.windows_auth || {}),
    },
    monitor: {
        enabled: true,
        scan_interval_seconds: 300,
        ...(config?.monitor || {}),
    },
    watchdog: {
        enabled: true,
        repair_interval_seconds: 1800,
        main_task_name: 'AdGuardHome',
        watchdog_task_name: 'AdGuardHomeWatchdog',
        ...(config?.watchdog || {}),
    },
    network: {
        enabled: true,
        allow_mutation: false,
        require_ip_confirmation: true,
        ...(config?.network || {}),
    },
    firewall: {
        allow_mutation: false,
        ...(config?.firewall || {}),
    },
    notifications: {
        enabled: true,
        login_template: DEFAULT_LOGIN_NOTIFICATION_TEMPLATE,
        warning_template: DEFAULT_WARNING_NOTIFICATION_TEMPLATE,
        warning_minutes: [10, 5],
        ...(config?.notifications || {}),
    },
    users: config?.users || [],
    applications: config?.applications || [],
});

const reportError = (error: unknown) => {
    addErrorToast({ error });
};

export const refreshPCControlStatus = async () => {
    try {
        const status = await pcControlStatus();
        setState('status', status);
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControlConfig = async () => {
    try {
        const config = await pcControlGetConfig();
        setState('config', normalizePCControlConfig(config));
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControlUsers = async () => {
    try {
        const users = await pcControlUsers();
        setState({ users: users || [], usersLoaded: true });
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControlAppPolicies = async () => {
    try {
        const policies = await pcControlGetAppPolicies();
        setState({ appPolicies: policies || [], appPoliciesLoaded: true });
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControlProcesses = async () => {
    try {
        const processes = await pcControlRunningApps();
        setState('processes', processes || []);
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControlInstalledApps = async (force = false) => {
    if (!force && state.installedApplicationsLoaded) {
        return;
    }
    if (state.installedApplicationsLoading) {
        return;
    }

    setState('installedApplicationsLoading', true);
    try {
        const applications = await pcControlInstalledApps();
        setState({
            installedApplications: applications || [],
            installedApplicationsLoaded: true,
        });
    } catch (error) {
        reportError(error);
    } finally {
        setState('installedApplicationsLoading', false);
    }
};

export const refreshPCControlNetwork = async () => {
    if (state.config && state.config.network?.enabled === false) {
        setState('networkLoaded', true);
        return;
    }
    try {
        const network = await pcControlNetwork();
        setState({ network, networkLoaded: true });
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControlApplicationUsage = async () => {
    try {
        const usage = await pcControlApplicationUsage();
        setState({ applicationUsage: usage || [], applicationUsageLoaded: true });
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControlAudit = async (limit = 1000) => {
    try {
        const audit = await pcControlAudit({ limit });
        setState({ audit: (audit || []).slice().reverse(), auditLoaded: true });
    } catch (error) {
        reportError(error);
    }
};

export const refreshPCControl = async () => {
    setState('loading', true);
    await refreshPCControlConfig();
    await Promise.all([
        refreshPCControlStatus(),
        refreshPCControlUsers(),
        refreshPCControlProcesses(),
    ]);
    setState({ loading: false, initialized: true });
};

export const refreshPCControlOverview = async () => {
    if (state.loading || !state.initialized) {
        return;
    }
    await Promise.all([
        refreshPCControlStatus(),
        refreshPCControlUsers(),
        refreshPCControlProcesses(),
    ]);
};

export const savePCControlConfig = async (
    config: PCControlConfig,
    successMessage = intl.getMessage('pccontrol_toast_config_saved'),
): Promise<boolean> => {
    setState('saving', true);
    try {
        const saved = await pcControlUpdateConfig(normalizePCControlConfig(config));
        setState('config', normalizePCControlConfig(saved));
        addSuccessToast(successMessage);
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('saving', false);
    }
};

export const mutatePCControlConfig = async (
    mutate: (config: PCControlConfig) => PCControlConfig,
    successMessage?: string,
): Promise<boolean> => {
    const current = normalizePCControlConfig(state.config);
    // The store wraps nested objects in SolidJS proxies which structuredClone
    // cannot clone.  The configuration is plain JSON by construction, so a
    // JSON round trip is a lossless deep clone which also strips the proxies.
    const snapshot = JSON.parse(JSON.stringify(current)) as PCControlConfig;
    const next = normalizePCControlConfig(mutate(snapshot));
    return savePCControlConfig(next, successMessage);
};

export const savePCControlUser = async (policy: PCControlUserPolicy): Promise<boolean> => {
    if (!policy.id) {
        addErrorToast({ error: new Error(intl.getMessage('pccontrol_error_user_id_empty')) });
        return false;
    }

    setState('actionProcessing', true);
    try {
        const users = await pcControlUpdateUser(policy.id, policy);
        setState('users', users || []);
        await Promise.all([refreshPCControlConfig(), refreshPCControlStatus()]);
        addSuccessToast(intl.getMessage('pccontrol_toast_user_saved'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const deletePCControlUser = async (id: string): Promise<boolean> =>
    mutatePCControlConfig(
        (config) => ({
            ...config,
            users: (config.users || []).filter((user) => user.id !== id),
            applications: (config.applications || []).filter((rule) => rule.user_id !== id),
        }),
        intl.getMessage('pccontrol_toast_user_deleted'),
    );

export const resetPCControlCounter = async (id: string): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const users = await pcControlResetUserCounter(id);
        setState('users', users || []);
        addSuccessToast(intl.getMessage('pccontrol_toast_counter_reset'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

const runTimerAction = async (
    action: (request: PCControlTimerRequest) => Promise<PCControlStatus>,
    request: PCControlTimerRequest,
    successMessage: string,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const status = await action(request);
        setState('status', status);
        await refreshPCControlUsers();
        addSuccessToast(successMessage);
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const startPCControlTimer = async (request: PCControlTimerRequest): Promise<boolean> =>
    runTimerAction(pcControlTimerStart, request, intl.getMessage('pccontrol_toast_timer_started'));

export const resetPCControlTimer = async (userID: string): Promise<boolean> =>
    runTimerAction(
        pcControlTimerReset,
        { user_id: userID },
        intl.getMessage('pccontrol_toast_timer_restarted'),
    );

export const cancelPCControlTimer = async (userID?: string): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const status = await pcControlTimerCancel(userID ? { user_id: userID } : {});
        setState('status', status);
        await refreshPCControlUsers();
        addSuccessToast(
            userID
                ? intl.getMessage('pccontrol_toast_timer_cancelled')
                : intl.getMessage('pccontrol_toast_all_timers_cancelled'),
        );
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const savePCControlAppPolicies = async (
    policies: PCControlApplicationPolicy[],
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const saved = await pcControlPutAppPolicies(policies);
        setState({ appPolicies: saved || [], appPoliciesLoaded: true });
        await refreshPCControlConfig();
        addSuccessToast(intl.getMessage('pccontrol_toast_app_policies_saved'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const refreshPCControlSessions = async () => {
    setState('sessionsLoading', true);
    try {
        const sessions = await pcControlSessions();
        setState('sessions', sessions || []);
    } catch (error) {
        reportError(error);
    } finally {
        setState('sessionsLoading', false);
    }
};

export const sendPCControlSessionMessage = async (
    sessionId: number,
    text: string,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        await pcControlNotificationSend({ session_id: sessionId, text });
        addSuccessToast(intl.getMessage('pccontrol_toast_message_sent'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const testPCControlNotification = async (): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const result = await pcControlNotificationTest();
        addSuccessToast(
            intl
                .getMessage('pccontrol_toast_notification_test_sent')
                .replace('%1', String(result?.sent ?? 0)),
        );
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const applyPCControlNetworkChange = async (
    change: PCControlNetworkChange,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const network = await pcControlNetworkApply(change);
        setState('network', network);
        addSuccessToast(intl.getMessage('pccontrol_toast_network_applied'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const repairPCControlWatchdog = async (): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const status = await pcControlWatchdogRepair();
        setState('status', status);
        addSuccessToast(intl.getMessage('pccontrol_toast_watchdog_repaired'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const setPCControlPowerSafety = async (disarmed: boolean): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const result = await pcControlPowerSafety({ disarmed });
        await refreshPCControlStatus();
        if (result.disarmed) {
            addSuccessToast(intl.getMessage('pccontrol_toast_power_safety_disarmed'));
        } else {
            addSuccessToast(intl.getMessage('pccontrol_toast_power_safety_armed'));
        }
        return result.disarmed === disarmed;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const executePCControlPowerAction = async (
    request: PCControlPowerActionRequest,
): Promise<PCControlPowerActionResult | undefined> => {
    setState('actionProcessing', true);
    try {
        const result = await pcControlPowerAction(request);
        await refreshPCControlStatus();
        if (result.executed) {
            addSuccessToast(intl.getMessage('pccontrol_toast_power_executed'));
        } else {
            addSuccessToast(intl.getMessage('pccontrol_toast_power_simulated'));
        }
        return result;
    } catch (error) {
        reportError(error);
        return undefined;
    } finally {
        setState('actionProcessing', false);
    }
};

export const refreshPCControlFirewall = async (forceRefresh = false) => {
    setState('firewallLoading', true);
    try {
        const inventory = await pcControlFirewall(forceRefresh ? { refresh: '1' } : undefined);
        setState('firewall', inventory);
    } catch (error) {
        reportError(error);
    } finally {
        setState('firewallLoading', false);
    }
};

export const applyPCControlFirewallRule = async (
    change: PCControlFirewallRuleChange,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        await pcControlFirewallApply(change);
        await refreshPCControlFirewall(true);
        addSuccessToast(intl.getMessage('pccontrol_firewall_change_saved'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const setPCControlUserBlocked = async (id: string, blocked: boolean): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        await pcControlUserBlock(id, { blocked });
        await refreshPCControlUsers();
        addSuccessToast(
            intl.getMessage(
                blocked ? 'pccontrol_toast_user_blocked' : 'pccontrol_toast_user_unblocked',
            ),
        );
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const refreshWebUsers = async () => {
    setState('webUsersLoading', true);
    try {
        const resp = await usersList();
        setState({ webUsers: resp.users || [], webUsersLoaded: true });
        setState('webUsersWindowsAuth', resp.windows_auth);
    } catch (error) {
        reportError(error);
    } finally {
        setState('webUsersLoading', false);
    }
};

export const updateWebUserPassword = async (
    name: string,
    newPassword: string,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        await usersUpdatePassword({ name, new_password: newPassword });
        addSuccessToast(intl.getMessage('pccontrol_toast_password_updated'));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const grantPCControlTime = async (id: string, minutes: number): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        await pcControlUserGrant(id, { minutes });
        await refreshPCControlUsers();
        addSuccessToast(intl.getMessage('pccontrol_toast_time_granted', { count: minutes }));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const adjustPCControlTimer = async (
    id: string,
    minutesDelta: number,
    comment: string,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const request: PCControlTimerAdjustmentRequest = {
            minutes_delta: minutesDelta,
            comment,
        };
        const status = await pcControlUserTimerAdjust(id, request);
        setState('status', status);
        await refreshPCControlUsers();
        addSuccessToast(
            intl.getMessage(
                minutesDelta > 0
                    ? 'pccontrol_timer_adjusted_later'
                    : 'pccontrol_timer_adjusted_earlier',
                { count: Math.abs(minutesDelta) },
            ),
        );
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const refreshPCControlAutologon = async () => {
    setState('autologonLoading', true);
    try {
        const resp = await pcControlAutologonGet();
        setState('autologon', resp);
    } catch (error) {
        reportError(error);
    } finally {
        setState('autologonLoading', false);
    }
};

export const setPCControlAutologon = async (
    enabled: boolean,
    username: string,
    password: string,
    managedUserID = '',
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const resp = await pcControlAutologonSet({
            enabled,
            username,
            password,
            managed_user_id: managedUserID || undefined,
        });
        setState('autologon', resp);
        addSuccessToast(
            intl.getMessage(
                enabled
                    ? 'pccontrol_toast_autologon_enabled'
                    : 'pccontrol_toast_autologon_disabled',
            ),
        );
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const setPCControlOneShotAutologon = async (
    action: 'arm' | 'cancel' | 'resume',
    username = '',
    password = '',
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const resp = await pcControlAutologonSet({
            one_shot_action: action,
            username: username || undefined,
            password: password || undefined,
        });
        setState('autologon', resp);
        await refreshPCControlUsers();
        if (action === 'arm') {
            addSuccessToast(intl.getMessage('pccontrol_toast_autologon_once_armed'));
        } else if (action === 'cancel') {
            addSuccessToast(intl.getMessage('pccontrol_toast_autologon_once_cancelled'));
        } else {
            addSuccessToast(intl.getMessage('pccontrol_toast_autologon_quota_resumed'));
        }
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const refreshPCControlAccounts = async () => {
    setState('accountsLoading', true);
    try {
        const resp = await pcControlAccounts();
        setState({ accounts: resp, accountsLoaded: true });
    } catch (error) {
        reportError(error);
    } finally {
        setState('accountsLoading', false);
    }
};

export const refreshPCControlGroups = async () => {
    setState('groupsLoading', true);
    try {
        const groups = await pcControlAccountGroups();
        setState({ groups, groupsLoaded: true });
    } catch (error) {
        reportError(error);
    } finally {
        setState('groupsLoading', false);
    }
};

export const setPCControlAccountGroupMember = async (
    account: string,
    group: string,
    add: boolean,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const groups = await pcControlAccountGroupSetMember({ account, group, add });
        setState({ groups, groupsLoaded: true });
        await refreshPCControlAccounts();
        addSuccessToast(
            intl.getMessage(
                add
                    ? 'pccontrol_winaccounts_group_member_added'
                    : 'pccontrol_winaccounts_group_member_removed',
                { account, group },
            ),
        );
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const setPCControlAccountEnabled = async (
    name: string,
    enabled: boolean,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        const resp = await pcControlAccountSetEnabled({ name, enabled });
        setState('accounts', resp);
        addSuccessToast(
            intl.getMessage(
                enabled ? 'pccontrol_toast_account_enabled' : 'pccontrol_toast_account_disabled',
                { name },
            ),
        );
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};

export const setPCControlAccountPassword = async (
    name: string,
    password: string,
): Promise<boolean> => {
    setState('actionProcessing', true);
    try {
        await pcControlAccountSetPassword({ name, password });
        addSuccessToast(intl.getMessage('pccontrol_toast_account_password', { name }));
        return true;
    } catch (error) {
        reportError(error);
        return false;
    } finally {
        setState('actionProcessing', false);
    }
};
