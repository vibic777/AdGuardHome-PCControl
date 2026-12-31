import { For, Show, createMemo, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import cn from 'clsx';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import { SettingRow } from 'panel/common/ui/SettingRow';
import { Table, type TableColumn } from 'panel/common/ui/Table';
import type { PCControlProcessInfo } from 'panel/api/model';
import {
    mutatePCControlConfig,
    pcControlState,
    refreshPCControl,
    repairPCControlWatchdog,
} from 'panel/stores/pccontrol';

import { MessageSenderSection } from './MessageSenderSection';
import { NotificationsSection } from './NotificationsSection';
import { formatDateTime } from '../helpers';
import s from '../styles.module.pcss';

const boolText = (value?: boolean) =>
    value ? intl.getMessage('pccontrol_state_on') : intl.getMessage('pccontrol_state_off');

const periodLabel = (period?: string) => {
    if (period === 'week') return intl.getMessage('pccontrol_period_week');
    if (period === 'month') return intl.getMessage('pccontrol_period_month');
    if (period === 'year') return intl.getMessage('pccontrol_period_year');
    return intl.getMessage('pccontrol_period_day');
};

const powerDuration = (seconds?: number) => {
    const totalMinutes = Math.floor(Math.max(0, seconds || 0) / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return hours > 0
        ? intl.getMessage('pccontrol_duration_hours_minutes', { hours, minutes })
        : intl.getMessage('pccontrol_duration_minutes_seconds', { minutes, seconds: 0 });
};

export const OverviewTab = () => {
    const config = createMemo(() => pcControlState.config);
    const status = createMemo(() => pcControlState.status);

    const [numbers, setNumbers] = createStore({
        scanInterval: String(pcControlState.config?.monitor?.scan_interval_seconds ?? 300),
        repairInterval: String(pcControlState.config?.watchdog?.repair_interval_seconds ?? 1800),
    });
    const [taskNames, setTaskNames] = createStore({
        main: pcControlState.config?.watchdog?.main_task_name || 'AdGuardHome',
        watchdog: pcControlState.config?.watchdog?.watchdog_task_name || 'AdGuardHomeWatchdog',
    });

    const updateConfig = (mutate: Parameters<typeof mutatePCControlConfig>[0], message: string) =>
        mutatePCControlConfig(mutate, message);

    const saveIntervals = () => {
        const scan = Number(untrack(() => numbers.scanInterval));
        const repair = Number(untrack(() => numbers.repairInterval));
        const mainTaskName = untrack(() => taskNames.main).trim() || 'AdGuardHome';
        const watchdogTaskName = untrack(() => taskNames.watchdog).trim() || 'AdGuardHomeWatchdog';
        if (!Number.isInteger(scan) || scan < 1 || !Number.isInteger(repair) || repair < 10) {
            return;
        }

        updateConfig(
            (current) => ({
                ...current,
                monitor: {
                    ...current.monitor,
                    scan_interval_seconds: scan,
                },
                watchdog: {
                    ...current.watchdog,
                    repair_interval_seconds: repair,
                    main_task_name: mainTaskName,
                    watchdog_task_name: watchdogTaskName,
                },
            }),
            intl.getMessage('pccontrol_toast_config_saved'),
        );
    };

    const systemShutdown = () => status()?.system_shutdown;
    const controlledSessions = createMemo(() => {
        const accounts = new Set(
            (status()?.users || [])
                .filter((user) => user.policy?.enabled)
                .map((user) => (user.policy?.username || '').toLowerCase()),
        );
        return (status()?.sessions || []).filter((session) => {
            if (!session.username) {
                return false;
            }
            const account = session.domain
                ? `${session.domain}\\${session.username}`.toLowerCase()
                : session.username.toLowerCase();
            return accounts.has(account) || accounts.has(session.username.toLowerCase());
        });
    });
    const activeProcessRows = createMemo(() => {
        const sessionIDs = new Set(controlledSessions().map((session) => session.id));
        return pcControlState.processes
            .filter((process) => sessionIDs.has(process.session_id))
            .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
            .slice(0, 10);
    });

    const processColumns = createMemo<TableColumn<PCControlProcessInfo>[]>(() => [
        {
            key: 'name',
            header: { text: intl.getMessage('pccontrol_process_name') },
            accessor: (row) => row.name || '',
            render: (_value, row) => (
                <div>
                    <div>{row.name}</div>
                    <div class={`${s.muted} ${s.mono}`}>{row.path || '—'}</div>
                </div>
            ),
        },
        {
            key: 'account',
            header: { text: intl.getMessage('pccontrol_process_account') },
            accessor: (row) => row.account || '—',
        },
        { key: 'pid', header: { text: 'PID' }, accessor: 'pid', width: 90 },
    ]);

    return (
        <>
            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_status_title')}</h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_status_description')}
                        </div>
                    </div>
                    <Button size="small" variant="secondary" onClick={refreshPCControl}>
                        {intl.getMessage('pccontrol_refresh')}
                    </Button>
                </div>

                <div class={s.statusGrid}>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_status_service')}
                        </div>
                        <div
                            class={cn(s.statusValue, {
                                [s.statusOk]: status()?.enabled,
                                [s.statusDanger]: !status()?.enabled,
                            })}
                        >
                            {boolText(status()?.enabled)}
                        </div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_status_version')}
                        </div>
                        <div class={`${s.statusValue} ${s.mono}`}>{status()?.version || '—'}</div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_status_dry_run')}
                        </div>
                        <div
                            class={cn(s.statusValue, {
                                [s.statusWarn]: status()?.dry_run,
                            })}
                        >
                            {boolText(status()?.dry_run)}
                        </div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_status_windows_auth')}
                        </div>
                        <div class={s.statusValue}>{boolText(status()?.windows_auth?.enabled)}</div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_status_shutdown')}
                        </div>
                        <div class={s.statusValue}>
                            {systemShutdown()?.deadline
                                ? formatDateTime(systemShutdown()?.deadline)
                                : '—'}
                        </div>
                        <Show when={systemShutdown()?.comment}>
                            <div class={s.muted}>{systemShutdown()?.comment}</div>
                        </Show>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>{intl.getMessage('pccontrol_status_time')}</div>
                        <div class={s.statusValue}>{formatDateTime(status()?.now)}</div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_status_last_scan')}
                        </div>
                        <div class={s.statusValue}>{formatDateTime(status()?.last_scan_at)}</div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_status_sessions')}
                        </div>
                        <Show
                            when={controlledSessions().length > 0}
                            fallback={<div class={s.muted}>{intl.getMessage('pccontrol_status_no_sessions')}</div>}
                        >
                            <For each={controlledSessions()}>
                                {(session) => (
                                    <div class={s.ifaceRow}>
                                        <span class={s.ifaceLabel}>
                                            {session.domain
                                                ? `${session.domain}\\${session.username}`
                                                : session.username}
                                        </span>
                                        <span class={s.ifaceValue}>
                                            {intl.getMessage(
                                                session.state === 0
                                                    ? 'pccontrol_session_active'
                                                    : session.state === 4
                                                      ? 'pccontrol_session_disconnected'
                                                      : 'pccontrol_session_connected',
                                            )}
                                        </span>
                                    </div>
                                )}
                            </For>
                        </Show>
                    </div>
                </div>

                <div class={s.sectionHeader}>
                    <div>
                        <h3 class={s.sectionTitle}>{intl.getMessage('pccontrol_power_stats_title')}</h3>
                        <div class={s.muted}>{intl.getMessage('pccontrol_power_stats_hint')}</div>
                    </div>
                </div>
                <div class={s.statusGrid}>
                    <For each={status()?.power_stats || []}>
                        {(item) => (
                            <div class={s.statusCard}>
                                <div class={s.statusLabel}>{periodLabel(item.period)}</div>
                                <div class={s.ifaceRow}>
                                    <span class={s.ifaceLabel}>{intl.getMessage('pccontrol_power_online')}</span>
                                    <span class={s.ifaceValue}>{powerDuration(item.online_seconds)}</span>
                                </div>
                                <div class={s.ifaceRow}>
                                    <span class={s.ifaceLabel}>{intl.getMessage('pccontrol_power_offline')}</span>
                                    <span class={s.ifaceValue}>{powerDuration(item.offline_seconds)}</span>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_status_processes')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_status_processes_hint', {
                                seconds: config()?.monitor?.scan_interval_seconds ?? 300,
                            })}
                        </div>
                    </div>
                </div>
                <div class={s.tableWrap}>
                    <Table
                        horizontalScroll
                        data={activeProcessRows()}
                        columns={processColumns()}
                        pagination={false}
                        emptyTable={intl.getMessage('pccontrol_status_processes_empty')}
                    />
                </div>
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_settings_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_settings_description')}
                        </div>
                    </div>
                </div>

                <SettingRow
                    id="pccontrol-enabled"
                    variant="switch"
                    title={intl.getMessage('pccontrol_setting_enabled')}
                    description={intl.getMessage('pccontrol_setting_enabled_desc')}
                    checked={!!config()?.enabled}
                    disabled={pcControlState.saving}
                    onChange={(checked) =>
                        updateConfig(
                            (current) => ({ ...current, enabled: checked }),
                            intl.getMessage('pccontrol_toast_config_saved'),
                        )
                    }
                />

                <SettingRow
                    id="pccontrol-dry-run"
                    variant="switch"
                    title={intl.getMessage('pccontrol_setting_dry_run')}
                    description={intl.getMessage('pccontrol_setting_dry_run_desc')}
                    checked={!!config()?.dry_run}
                    disabled={pcControlState.saving}
                    onChange={(checked) =>
                        updateConfig(
                            (current) => ({ ...current, dry_run: checked }),
                            intl.getMessage('pccontrol_toast_config_saved'),
                        )
                    }
                />

                <SettingRow
                    id="pccontrol-monitor-enabled"
                    variant="switch"
                    title={intl.getMessage('pccontrol_setting_monitor')}
                    description={intl.getMessage('pccontrol_setting_monitor_desc')}
                    checked={!!config()?.monitor?.enabled}
                    disabled={pcControlState.saving}
                    onChange={(checked) =>
                        updateConfig(
                            (current) => ({
                                ...current,
                                monitor: { ...current.monitor, enabled: checked },
                            }),
                            intl.getMessage('pccontrol_toast_config_saved'),
                        )
                    }
                />

                <SettingRow
                    id="pccontrol-watchdog-enabled"
                    variant="switch"
                    title={intl.getMessage('pccontrol_setting_watchdog')}
                    description={intl.getMessage('pccontrol_setting_watchdog_desc')}
                    checked={!!config()?.watchdog?.enabled}
                    disabled={pcControlState.saving}
                    onChange={(checked) =>
                        updateConfig(
                            (current) => ({
                                ...current,
                                watchdog: { ...current.watchdog, enabled: checked },
                            }),
                            intl.getMessage('pccontrol_toast_config_saved'),
                        )
                    }
                />

                <SettingRow
                    id="pccontrol-network-mutation"
                    variant="switch"
                    title={intl.getMessage('pccontrol_setting_network_mutation')}
                    description={intl.getMessage('pccontrol_setting_network_mutation_desc')}
                    checked={!!config()?.network?.allow_mutation}
                    disabled={pcControlState.saving}
                    onChange={(checked) =>
                        updateConfig(
                            (current) => ({
                                ...current,
                                network: { ...current.network, allow_mutation: checked },
                            }),
                            intl.getMessage('pccontrol_toast_config_saved'),
                        )
                    }
                />
            </div>

            <NotificationsSection />

            <MessageSenderSection />

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_windows_auth_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_windows_auth_description')}
                        </div>
                    </div>
                </div>

                <div class={s.warningBox}>
                    {intl.getMessage('pccontrol_windows_auth_always_on_note')}
                </div>

                <div class={s.ifaceRow}>
                    <span class={s.ifaceLabel}>
                        {intl.getMessage('pccontrol_status_windows_auth')}
                    </span>
                    <span class={s.ifaceValue}>
                        <span class={config()?.windows_auth?.enabled ? s.statusOk : s.statusDanger}>
                            {boolText(config()?.windows_auth?.enabled)}
                        </span>
                    </span>
                </div>

                <SettingRow
                    id="pccontrol-windows-auth-admin-only"
                    variant="switch"
                    title={intl.getMessage('pccontrol_setting_admin_only')}
                    description={intl.getMessage('pccontrol_setting_admin_only_desc')}
                    checked={!!config()?.windows_auth?.admin_only}
                    disabled={pcControlState.saving}
                    onChange={(checked) =>
                        updateConfig(
                            (current) => ({
                                ...current,
                                windows_auth: { ...current.windows_auth, admin_only: checked },
                            }),
                            intl.getMessage('pccontrol_toast_windows_auth_saved'),
                        )
                    }
                />
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_watchdog_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_watchdog_description')}
                        </div>
                    </div>
                    <Button
                        size="small"
                        variant="warning"
                        disabled={pcControlState.actionProcessing}
                        onClick={repairPCControlWatchdog}
                    >
                        {intl.getMessage('pccontrol_watchdog_repair')}
                    </Button>
                </div>

                <div class={s.formGrid}>
                    <div class={s.field}>
                        <label class={s.fieldLabel} for="pccontrol-scan-interval">
                            {intl.getMessage('pccontrol_scan_interval')}
                        </label>
                        <Input
                            id="pccontrol-scan-interval"
                            type="number"
                            min="1"
                            value={numbers.scanInterval}
                            onInput={(e) => setNumbers('scanInterval', e.currentTarget.value)}
                        />
                    </div>
                    <div class={s.field}>
                        <label class={s.fieldLabel} for="pccontrol-repair-interval">
                            {intl.getMessage('pccontrol_repair_interval')}
                        </label>
                        <Input
                            id="pccontrol-repair-interval"
                            type="number"
                            min="10"
                            value={numbers.repairInterval}
                            onInput={(e) => setNumbers('repairInterval', e.currentTarget.value)}
                        />
                    </div>
                    <div class={s.field}>
                        <label class={s.fieldLabel} for="pccontrol-main-task">
                            {intl.getMessage('pccontrol_main_task_name')}
                        </label>
                        <Input
                            id="pccontrol-main-task"
                            value={taskNames.main}
                            onInput={(e) => setTaskNames('main', e.currentTarget.value)}
                        />
                    </div>
                    <div class={s.field}>
                        <label class={s.fieldLabel} for="pccontrol-watchdog-task">
                            {intl.getMessage('pccontrol_watchdog_task_name')}
                        </label>
                        <Input
                            id="pccontrol-watchdog-task"
                            value={taskNames.watchdog}
                            onInput={(e) => setTaskNames('watchdog', e.currentTarget.value)}
                        />
                    </div>
                </div>

                <div class={s.actions}>
                    <Button
                        size="small"
                        variant="primary"
                        disabled={pcControlState.saving}
                        onClick={saveIntervals}
                    >
                        {intl.getMessage('save')}
                    </Button>
                </div>
            </div>
        </>
    );
};
