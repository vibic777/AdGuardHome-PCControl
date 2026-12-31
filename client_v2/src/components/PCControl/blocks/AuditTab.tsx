import { createMemo, createSignal, onMount } from 'solid-js';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import { Table, type TableColumn } from 'panel/common/ui/Table';
import type { PCControlApplicationUsageSummary, PCControlAuditEvent, PCControlPeriod } from 'panel/api/model';
import {
    pcControlState,
    refreshPCControlApplicationUsage,
    refreshPCControlAudit,
} from 'panel/stores/pccontrol';

import { formatDateTime } from '../helpers';
import s from '../styles.module.pcss';

const fieldString = (row: PCControlAuditEvent, key: string): string => {
    const value = row.fields?.[key];
    return typeof value === 'string' ? value : '';
};

const fieldNumber = (row: PCControlAuditEvent, key: string): number | undefined => {
    const value = row.fields?.[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
};

const formatDuration = (seconds?: number): string => {
    const totalSeconds = Math.max(0, Math.floor(seconds || 0));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const restSeconds = totalSeconds % 60;

    if (hours > 0) {
        return intl.getMessage('pccontrol_duration_hours_minutes', { hours, minutes });
    }
    if (minutes > 0) {
        return intl.getMessage('pccontrol_duration_minutes_seconds', {
            minutes,
            seconds: restSeconds,
        });
    }
    return intl.getMessage('pccontrol_duration_seconds', { seconds: restSeconds });
};

export const AuditTab = () => {
    const [filter, setFilter] = createSignal('');
    const [usagePeriod, setUsagePeriod] = createSignal<PCControlPeriod>('day');

    onMount(() => {
        if (!pcControlState.auditLoaded) {
            void refreshPCControlAudit();
        }
        if (!pcControlState.applicationUsageLoaded) {
            void refreshPCControlApplicationUsage();
        }
    });

    const filteredEvents = createMemo(() => {
        const needle = filter().trim().toLowerCase();
        if (!needle) {
            return pcControlState.audit;
        }
        return pcControlState.audit.filter((event) =>
            [
                event.type,
                event.actor,
                event.user_id,
                event.message,
                fieldString(event, 'name'),
                fieldString(event, 'path'),
            ]
                .filter(Boolean)
                .some((value) => String(value).toLowerCase().includes(needle)),
        );
    });

    const topApplications = createMemo(() => {
        const now = new Date();
        let start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (usagePeriod() === 'week') {
            const mondayOffset = (start.getDay() + 6) % 7;
            start.setDate(start.getDate() - mondayOffset);
        } else if (usagePeriod() === 'month') {
            start = new Date(now.getFullYear(), now.getMonth(), 1);
        } else if (usagePeriod() === 'year') {
            start = new Date(now.getFullYear(), 0, 1);
        }
        const startDate = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
        const grouped = new Map<string, PCControlApplicationUsageSummary>();
        for (const item of pcControlState.applicationUsage) {
            if (item.date && item.date < startDate) {
                continue;
            }
            const key = (item.name || '').toLowerCase();
            const current = grouped.get(key);
            if (current) {
                current.total_seconds = (current.total_seconds || 0) + (item.total_seconds || 0);
                current.run_count = (current.run_count || 0) + (item.run_count || 0);
                if ((item.last_finished_at || '') > (current.last_finished_at || '')) {
                    current.last_finished_at = item.last_finished_at;
                }
            } else {
                grouped.set(key, { ...item });
            }
        }
        return [...grouped.values()]
            .sort((a, b) => (b.total_seconds || 0) - (a.total_seconds || 0))
            .slice(0, 10);
    });

    const refresh = async () => {
        await Promise.all([refreshPCControlAudit(), refreshPCControlApplicationUsage()]);
    };

    const auditMessage = (row: PCControlAuditEvent): string => {
        if (row.type === 'application_started') {
            return intl.getMessage('pccontrol_audit_event_application_started');
        }
        if (row.type === 'application_finished') {
            return intl.getMessage('pccontrol_audit_event_application_finished');
        }
        return row.message || '—';
    };

    const auditDetails = (row: PCControlAuditEvent): string => {
        if (row.type === 'application_started' || row.type === 'application_finished') {
            const parts: string[] = [];
            const path = fieldString(row, 'path');
            const pid = fieldNumber(row, 'pid');
            const startedAt = fieldString(row, 'started_at');
            const finishedAt = fieldString(row, 'finished_at');
            const durationSeconds = fieldNumber(row, 'duration_seconds');

            if (path) {
                parts.push(intl.getMessage('pccontrol_audit_details_path', { path }));
            }
            if (pid !== undefined) {
                parts.push(`PID ${pid}`);
            }
            if (startedAt) {
                parts.push(
                    intl.getMessage('pccontrol_audit_details_started', {
                        time: formatDateTime(startedAt),
                    }),
                );
            }
            if (finishedAt) {
                parts.push(
                    intl.getMessage('pccontrol_audit_details_finished', {
                        time: formatDateTime(finishedAt),
                    }),
                );
            }
            if (durationSeconds !== undefined) {
                parts.push(
                    intl.getMessage('pccontrol_audit_details_duration', {
                        duration: formatDuration(durationSeconds),
                    }),
                );
            }

            return parts.join(' • ');
        }

        return row.fields && Object.keys(row.fields).length > 0 ? JSON.stringify(row.fields) : '';
    };

    const usageColumns = createMemo<TableColumn<PCControlApplicationUsageSummary>[]>(() => [
        {
            key: 'name',
            header: { text: intl.getMessage('pccontrol_usage_application') },
            accessor: 'name',
            render: (value) => <span class={s.mono}>{value}</span>,
        },
        {
            key: 'run_count',
            header: { text: intl.getMessage('pccontrol_usage_runs') },
            accessor: 'run_count',
            width: 90,
        },
        {
            key: 'total_seconds',
            header: { text: intl.getMessage('pccontrol_usage_total') },
            accessor: 'total_seconds',
            width: 130,
            render: (value) => formatDuration(value),
        },
        {
            key: 'last_finished_at',
            header: { text: intl.getMessage('pccontrol_usage_last_finished') },
            accessor: 'last_finished_at',
            width: 180,
            render: (value) => formatDateTime(value),
        },
    ]);

    const columns = createMemo<TableColumn<PCControlAuditEvent>[]>(() => [
        {
            key: 'time',
            header: { text: intl.getMessage('pccontrol_audit_time') },
            accessor: 'time',
            width: 180,
            render: (value) => formatDateTime(value),
        },
        {
            key: 'type',
            header: { text: intl.getMessage('pccontrol_audit_type') },
            accessor: 'type',
            width: 190,
            render: (value) => <span class={s.mono}>{value}</span>,
        },
        {
            key: 'actor',
            header: { text: intl.getMessage('pccontrol_audit_actor') },
            accessor: (row) => row.actor || '—',
            width: 140,
        },
        {
            key: 'user_id',
            header: { text: intl.getMessage('pccontrol_audit_user') },
            accessor: (row) => row.user_id || '—',
            width: 110,
        },
        {
            key: 'message',
            header: { text: intl.getMessage('pccontrol_audit_message') },
            accessor: 'message',
            render: (_value, row) => {
                const applicationName = fieldString(row, 'name');
                const details = auditDetails(row);
                return (
                    <div>
                        <div>
                            {auditMessage(row)}
                            {applicationName ? ` — ${applicationName}` : ''}
                        </div>
                        {details && <div class={`${s.muted} ${s.mono}`}>{details}</div>}
                    </div>
                );
            },
        },
    ]);

    return (
        <div>
            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_usage_title')}</h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_usage_description')}
                        </div>
                    <div class={s.muted}>{intl.getMessage('pccontrol_usage_top10_hint')}</div>
                    </div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-usage-period">
                        {intl.getMessage('pccontrol_login_period')}
                    </label>
                    <select
                        id="pccontrol-usage-period"
                        class={s.select}
                        value={usagePeriod()}
                        onChange={(event) => setUsagePeriod(event.currentTarget.value as PCControlPeriod)}
                    >
                        <option value="day">{intl.getMessage('pccontrol_period_day')}</option>
                        <option value="week">{intl.getMessage('pccontrol_period_week')}</option>
                        <option value="month">{intl.getMessage('pccontrol_period_month')}</option>
                        <option value="year">{intl.getMessage('pccontrol_period_year')}</option>
                    </select>
                </div>
                <div class={s.tableWrap}>
                    <Table
                        horizontalScroll
                        data={topApplications()}
                        columns={usageColumns()}
                        emptyTable={intl.getMessage('pccontrol_usage_empty')}
                    />
                </div>
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_audit_title')}</h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_audit_description')}
                        </div>
                    </div>
                    <Button size="small" variant="secondary" onClick={() => refresh()}>
                        {intl.getMessage('pccontrol_refresh')}
                    </Button>
                </div>

                <div class={s.field}>
                    <Input
                        value={filter()}
                        onInput={(e) => setFilter(e.currentTarget.value)}
                        placeholder={intl.getMessage('pccontrol_audit_filter_placeholder')}
                        isClearable
                        onClear={() => setFilter('')}
                    />
                </div>

                <div class={s.tableWrap}>
                    <Table
                        horizontalScroll
                        data={filteredEvents()}
                        columns={columns()}
                        emptyTable={intl.getMessage('pccontrol_audit_empty')}
                    />
                </div>
            </div>
        </div>
    );
};
