import { For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';

import intl from 'panel/common/intl';
import { Button } from 'panel/common/ui/Button';
import { ConfirmDialog } from 'panel/common/ui/ConfirmDialog';
import { PlusButton } from 'panel/common/ui/PlusButton';
import { Table, type TableColumn } from 'panel/common/ui/Table';
import type { PCControlUserStatus } from 'panel/api/model';
import {
    cancelPCControlTimer,
    deletePCControlUser,
    pcControlState,
    resetPCControlCounter,
    resetPCControlTimer,
    setPCControlUserBlocked,
    refreshPCControlUsers,
    refreshPCControlAutologon,
} from 'panel/stores/pccontrol';

import { budgetSummary, formatDateTime, formatMinutes, timerSummary } from '../helpers';
import s from '../styles.module.pcss';
import { GrantDialog } from './GrantDialog';
import { TimerDialog } from './TimerDialog';
import { UserPolicyDialog } from './UserPolicyDialog';
import { TimerAdjustmentDialog } from './TimerAdjustmentDialog';

const periodText = (period?: string) => {
    if (period === 'week') {
        return intl.getMessage('pccontrol_period_week');
    }
    if (period === 'month') {
        return intl.getMessage('pccontrol_period_month');
    }
    if (period === 'year') {
        return intl.getMessage('pccontrol_period_year');
    }
    return intl.getMessage('pccontrol_period_day');
};

const scheduleReasonText = (reason?: string) => {
    if (reason === 'disabled') return intl.getMessage('pccontrol_schedule_reason_disabled');
    if (reason === 'policy_disabled') return intl.getMessage('pccontrol_schedule_reason_policy_disabled');
    if (reason === 'autologon_management_disabled') return intl.getMessage('pccontrol_schedule_reason_management_disabled');
    if (reason === 'overridden_by_priority') return intl.getMessage('pccontrol_schedule_reason_priority');
    if (reason === 'quota_exhausted') return intl.getMessage('pccontrol_schedule_reason_quota');
    return intl.getMessage('pccontrol_schedule_inactive');
};

export const UsersTab = () => {
    const [now, setNow] = createSignal(Date.now());
    const [dialogOpen, setDialogOpen] = createSignal(false);
    const [editingUser, setEditingUser] = createSignal<PCControlUserStatus>();
    const [timerUser, setTimerUser] = createSignal<PCControlUserStatus>();
    const [adjustingTimerUser, setAdjustingTimerUser] = createSignal<PCControlUserStatus>();
    const [timerAdjustmentDirection, setTimerAdjustmentDirection] = createSignal<'add' | 'subtract'>('add');
    const [grantUser, setGrantUser] = createSignal<PCControlUserStatus>();
    const [deletingUser, setDeletingUser] = createSignal<PCControlUserStatus>();
    const [cancellingUser, setCancellingUser] = createSignal<PCControlUserStatus>();
    const [confirmCancelAll, setConfirmCancelAll] = createSignal(false);

    onMount(() => {
        if (!pcControlState.usersLoaded) {
            void refreshPCControlUsers();
        }
        void refreshPCControlAutologon();
        const interval = window.setInterval(() => setNow(Date.now()), 15_000);
        onCleanup(() => window.clearInterval(interval));
    });

    const openAdd = () => {
        setEditingUser(undefined);
        setDialogOpen(true);
    };

    const openEdit = (user: PCControlUserStatus) => {
        setEditingUser(user);
        setDialogOpen(true);
    };

    const confirmDeleteUser = (user: PCControlUserStatus) => {
        void deletePCControlUser(user.policy?.id || '').then((ok) => {
            if (ok) {
                setDeletingUser(undefined);
            }
        });
    };

    const confirmCancelTimer = (user: PCControlUserStatus) => {
        void cancelPCControlTimer(user.policy?.id || '').then((ok) => {
            if (ok) {
                setCancellingUser(undefined);
            }
        });
    };

    const openTimerAdjustment = async (user: PCControlUserStatus, direction: 'add' | 'subtract') => {
        setTimerAdjustmentDirection(direction);
        await refreshPCControlUsers();
        const current = pcControlState.users.find((item) => item.policy?.id === user.policy?.id);
        setAdjustingTimerUser(current || user);
    };

    const columns = createMemo<TableColumn<PCControlUserStatus>[]>(() => [
        {
            key: 'username',
            header: { text: intl.getMessage('pccontrol_user_username') },
            accessor: (row) => row.policy?.username || '',
            render: (_value, row) => (
                <div>
                    <div>{row.policy?.username}</div>
                    <div class={`${s.muted} ${s.mono}`}>{row.policy?.id}</div>
                    <Show when={row.policy?.blocked}>
                        <div class={s.statusDanger}>
                            {intl.getMessage('pccontrol_user_blocked_badge')}
                        </div>
                    </Show>
                    <Show when={row.policy?.autologon_managed}>
                        <div class={s.muted}>
                            {intl.getMessage('pccontrol_user_autologon_active')}
                        </div>
                        <div class={pcControlState.autologon?.enabled ? s.statusGood : s.statusWarn}>
                            {pcControlState.autologon?.managed_user_id === row.policy?.id &&
                            pcControlState.autologon?.enabled
                                ? intl.getMessage('pccontrol_user_autologon_on')
                                : intl.getMessage('pccontrol_user_autologon_off')}
                        </div>
                    </Show>
                </div>
            ),
        },
        {
            key: 'enabled',
            header: { text: intl.getMessage('pccontrol_policy_enabled') },
            accessor: (row) =>
                row.policy?.enabled ? intl.getMessage('yes') : intl.getMessage('no'),
            width: 90,
        },
        {
            key: 'logins',
            header: { text: intl.getMessage('pccontrol_login_usage') },
            accessor: (row) => row.login_count ?? 0,
            render: (_value, row) => {
                return (
                    <div>
                        <Show when={(row.schedule_statuses || []).length > 0}>
                            <For each={row.schedule_statuses}>
                                {(scheduleStatus) => {
                                    const profile = row.policy?.autologon_schedules?.find(
                                        (item) => item.id === scheduleStatus.schedule_id,
                                    );
                                    return <div class={s.scheduleStatus}>
                                        <strong>{profile?.name || scheduleStatus.schedule_id}</strong>
                                        <div
                                            class={
                                                scheduleStatus.armed
                                                    ? s.statusGood
                                                    : scheduleStatus.allowed
                                                      ? s.statusWarn
                                                      : s.muted
                                            }
                                        >
                                            {scheduleStatus.armed
                                                ? intl.getMessage('pccontrol_schedule_armed')
                                                : scheduleStatus.allowed
                                                  ? intl.getMessage('pccontrol_schedule_ready')
                                                  : scheduleReasonText(scheduleStatus.reason)}
                                        </div>
                                        <For each={scheduleStatus.login_quotas}>
                                            {(quota) => (
                                                <div class={s.muted}>
                                                    {periodText(quota.period)}:{' '}
                                                    {quota.limit > 0
                                                        ? intl.getMessage(
                                                              'pccontrol_login_quota_summary',
                                                              {
                                                                  used: quota.used ?? 0,
                                                                  limit: quota.limit,
                                                                  remaining: quota.remaining ?? 0,
                                                              },
                                                          )
                                                        : intl.getMessage(
                                                              'pccontrol_login_quota_disabled',
                                                          )}
                                                </div>
                                            )}
                                        </For>
                                        <Show when={scheduleStatus.next_window && !scheduleStatus.active}>
                                            <div class={s.muted}>
                                                {intl.getMessage('pccontrol_schedule_next_window', {
                                                    time: formatDateTime(scheduleStatus.next_window),
                                                })}
                                            </div>
                                        </Show>
                                    </div>;
                                }}
                            </For>
                        </Show>
                        <Show
                            when={(row.schedule_statuses || []).length === 0 && (row.login_quotas || []).length > 0}
                            fallback={
                                <Show when={(row.schedule_statuses || []).length === 0}><div>{intl.getMessage('pccontrol_login_usage_summary', {
                                    used: row.login_count ?? 0,
                                    limit: (row.policy?.login_limit?.count ?? 0) || intl.getMessage('pccontrol_unlimited'),
                                    remaining: (row.login_remaining ?? -1) < 0 ? intl.getMessage('pccontrol_unlimited') : row.login_remaining,
                                })}</div></Show>
                            }
                        >
                            <For each={row.login_quotas}>
                                {(quota) => (
                                    <div>
                                        <span class={s.muted}>{periodText(quota.period)}</span>{' '}
                                        {quota.limit > 0
                                            ? intl.getMessage('pccontrol_login_quota_summary', {
                                                used: quota.used ?? 0,
                                                limit: quota.limit,
                                                remaining: quota.remaining ?? 0,
                                            })
                                            : intl.getMessage('pccontrol_login_quota_disabled')}
                                    </div>
                                )}
                            </For>
                        </Show>
                    </div>
                );
            },
        },
        {
            key: 'budget',
            header: { text: intl.getMessage('pccontrol_budget') },
            accessor: (row) => row.budget_used_seconds ?? 0,
            render: (_value, row) => {
                const b = budgetSummary(row);
                return (
                    <div>
                        <div>{b.line}</div>
                        <Show when={b.remaining}>
                            <div class={b.over ? s.statusDanger : s.muted}>{b.remaining}</div>
                        </Show>
                        <For
                            each={Object.entries(row.app_usage || {}).filter(([id]) =>
                                id.startsWith('schedule/'),
                            )}
                        >
                            {([id, usage]) => {
                                const [, scheduleID, groupID] = id.split('/');
                                const group = row.policy?.autologon_schedules
                                    ?.find((schedule) => schedule.id === scheduleID)
                                    ?.application_groups?.find((item) => item.id === groupID);
                                return (
                                    <div class={usage.limit_reached ? s.statusDanger : s.muted}>
                                        {group?.name || groupID}: {formatMinutes(
                                            Math.floor((usage.used_seconds || 0) / 60),
                                        )} / {formatMinutes(group?.daily_minutes || 0)}
                                    </div>
                                );
                            }}
                        </For>
                    </div>
                );
            },
        },
        {
            key: 'timer',
            header: { text: intl.getMessage('pccontrol_timer') },
            accessor: (row) => row.timer?.deadline || '',
            render: (_value, row) => (
                <div>
                        <div>{timerSummary(row.timer, now())}</div>
                    <Show when={row.timer?.reason}>
                        <div class={s.muted}>{row.timer?.reason}</div>
                    </Show>
                </div>
            ),
        },
        {
            key: 'sessions',
            header: { text: intl.getMessage('pccontrol_sessions') },
            accessor: (row) => (row.active_sessions || []).join(', ') || '—',
            width: 100,
        },
        {
            key: 'actions',
            header: { text: intl.getMessage('pccontrol_actions') },
            accessor: (row) => row.policy?.id || '',
            width: 320,
            render: (_value, row) => (
                <div class={s.rowActions}>
                    <Button
                        size="very-small"
                        variant={row.policy?.blocked ? 'secondary' : 'warning'}
                        disabled={pcControlState.actionProcessing}
                        onClick={() =>
                            void setPCControlUserBlocked(row.policy?.id || '', !row.policy?.blocked)
                        }
                    >
                        {row.policy?.blocked
                            ? intl.getMessage('pccontrol_user_unblock')
                            : intl.getMessage('pccontrol_user_block')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="primary"
                        disabled={pcControlState.actionProcessing}
                        title={intl.getMessage('pccontrol_timer_add_short')}
                        onClick={() => {
                            void openTimerAdjustment(row, 'add');
                        }}
                    >
                        {intl.getMessage('pccontrol_timer_add_short')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="warning"
                        disabled={pcControlState.actionProcessing}
                        title={intl.getMessage('pccontrol_timer_subtract_short')}
                        onClick={() => {
                            void openTimerAdjustment(row, 'subtract');
                        }}
                    >
                        {intl.getMessage('pccontrol_timer_subtract_short')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={
                            pcControlState.actionProcessing ||
                            !!row.timer?.deadline ||
                            !(row.policy?.daily_minutes ?? 0)
                        }
                        title={intl.getMessage('pccontrol_grant_hint')}
                        onClick={() => setGrantUser(row)}
                    >
                        {intl.getMessage('pccontrol_grant_short')}
                    </Button>
                    <Button size="very-small" variant="secondary" onClick={() => openEdit(row)}>
                        {intl.getMessage('pccontrol_edit')}
                    </Button>
                    <Button size="very-small" variant="warning" onClick={() => setTimerUser(row)}>
                        {intl.getMessage('pccontrol_timer_start')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => resetPCControlTimer(row.policy?.id || '')}
                    >
                        {intl.getMessage('pccontrol_timer_restart')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="secondary-danger"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setCancellingUser(row)}
                    >
                        {intl.getMessage('pccontrol_timer_cancel')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => resetPCControlCounter(row.policy?.id || '')}
                    >
                        {intl.getMessage('pccontrol_reset_counter')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="danger"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setDeletingUser(row)}
                    >
                        {intl.getMessage('pccontrol_delete')}
                    </Button>
                </div>
            ),
        },
    ]);

    return (
        <>
            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_users_title')}</h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_users_description')}
                        </div>
                    </div>
                    <Button
                        size="small"
                        variant="secondary"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setConfirmCancelAll(true)}
                    >
                        {intl.getMessage('pccontrol_cancel_all_timers')}
                    </Button>
                </div>

                <Show when={pcControlState.config?.dry_run}>
                    <div class={s.warningBox}>
                        {intl.getMessage('pccontrol_timer_dry_run_note')}
                    </div>
                </Show>

                <PlusButton onClick={openAdd}>{intl.getMessage('pccontrol_user_add')}</PlusButton>

                <div class={s.tableWrap}>
                    <Table
                        horizontalScroll
                        data={pcControlState.users}
                        columns={columns()}
                        pagination={false}
                        emptyTable={intl.getMessage('pccontrol_users_empty')}
                    />
                </div>
            </div>

            <Show when={dialogOpen()}>
                <UserPolicyDialog
                    policy={editingUser()?.policy}
                    onClose={() => setDialogOpen(false)}
                />
            </Show>

            <Show when={timerUser()}>
                {(user) => <TimerDialog user={user()} onClose={() => setTimerUser(undefined)} />}
            </Show>

            <Show when={grantUser()}>
                {(user) => <GrantDialog user={user()} onClose={() => setGrantUser(undefined)} />}
            </Show>

            <Show when={adjustingTimerUser()}>
                {(user) => (
                    <TimerAdjustmentDialog
                        user={user()}
                        initialDirection={timerAdjustmentDirection()}
                        onClose={() => setAdjustingTimerUser(undefined)}
                    />
                )}
            </Show>

            <Show when={deletingUser()}>
                {(user) => (
                    <ConfirmDialog
                        title={intl.getMessage('pccontrol_user_delete_title')}
                        text={intl.getMessage('pccontrol_user_delete_text', {
                            username: user().policy?.username || '',
                        })}
                        buttonText={intl.getMessage('pccontrol_delete')}
                        cancelText={intl.getMessage('cancel')}
                        buttonVariant="danger"
                        onClose={() => setDeletingUser(undefined)}
                        onConfirm={() => confirmDeleteUser(user())}
                    />
                )}
            </Show>

            <Show when={cancellingUser()}>
                {(user) => (
                    <ConfirmDialog
                        title={intl.getMessage('pccontrol_timer_cancel_title')}
                        text={intl.getMessage('pccontrol_timer_cancel_text', {
                            username: user().policy?.username || '',
                        })}
                        buttonText={intl.getMessage('pccontrol_timer_cancel')}
                        cancelText={intl.getMessage('cancel')}
                        buttonVariant="warning"
                        onClose={() => setCancellingUser(undefined)}
                        onConfirm={() => confirmCancelTimer(user())}
                    />
                )}
            </Show>

            <Show when={confirmCancelAll()}>
                <ConfirmDialog
                    title={intl.getMessage('pccontrol_cancel_all_timers_title')}
                    text={intl.getMessage('pccontrol_cancel_all_timers_text')}
                    buttonText={intl.getMessage('pccontrol_cancel_all_timers')}
                    cancelText={intl.getMessage('cancel')}
                    buttonVariant="warning"
                    onClose={() => setConfirmCancelAll(false)}
                    onConfirm={() => {
                        void cancelPCControlTimer().then((ok) => {
                            if (ok) setConfirmCancelAll(false);
                        });
                    }}
                />
            </Show>
        </>
    );
};
