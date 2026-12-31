import { Show, createMemo, createSignal, onMount } from 'solid-js';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import { ConfirmDialog } from 'panel/common/ui/ConfirmDialog';
import { PlusButton } from 'panel/common/ui/PlusButton';
import { Table, type TableColumn } from 'panel/common/ui/Table';
import type { PCControlApplicationPolicy, PCControlProcessInfo } from 'panel/api/model';
import {
    pcControlState,
    refreshPCControlAppPolicies,
    refreshPCControlProcesses,
    savePCControlAppPolicies,
} from 'panel/stores/pccontrol';

import { formatDateTime } from '../helpers';
import s from '../styles.module.pcss';
import { ApplicationPolicyDialog } from './ApplicationPolicyDialog';

const actionText = (action?: string) => {
    if (action === 'allow') {
        return intl.getMessage('pccontrol_app_action_allow');
    }
    if (action === 'time_limit') {
        return intl.getMessage('pccontrol_app_action_time_limit');
    }
    return intl.getMessage('pccontrol_app_action_deny');
};

export const ApplicationsTab = () => {
    const [dialogOpen, setDialogOpen] = createSignal(false);
    const [editingPolicy, setEditingPolicy] = createSignal<PCControlApplicationPolicy>();
    const [deletingPolicy, setDeletingPolicy] = createSignal<PCControlApplicationPolicy>();
    const [processFilter, setProcessFilter] = createSignal('');

    onMount(() => {
        if (!pcControlState.appPoliciesLoaded) {
            void refreshPCControlAppPolicies();
        }
        void refreshPCControlProcesses();
    });

    const usersByID = createMemo(() => {
        const map = new Map<string, string>();
        pcControlState.users.forEach((user) => {
            if (user.policy?.id) {
                map.set(user.policy.id, user.policy.username || user.policy.id);
            }
        });
        return map;
    });

    const openAdd = () => {
        setEditingPolicy(undefined);
        setDialogOpen(true);
    };

    const openEdit = (policy: PCControlApplicationPolicy) => {
        setEditingPolicy(policy);
        setDialogOpen(true);
    };

    const savePolicy = async (policy: PCControlApplicationPolicy) => {
        const policies = [...pcControlState.appPolicies];
        const index = policies.findIndex((item) => item.id === policy.id);
        if (index >= 0) {
            policies[index] = policy;
        } else {
            policies.push(policy);
        }
        return savePCControlAppPolicies(policies);
    };

    const deletePolicy = async (policy: PCControlApplicationPolicy) =>
        savePCControlAppPolicies(
            pcControlState.appPolicies.filter((item) => item.id !== policy.id),
        );

    const confirmDeletePolicy = (policy: PCControlApplicationPolicy) => {
        void deletePolicy(policy).then((ok) => {
            if (ok) {
                setDeletingPolicy(undefined);
            }
        });
    };

    const policyColumns = createMemo<TableColumn<PCControlApplicationPolicy>[]>(() => [
        {
            key: 'display_name',
            header: { text: intl.getMessage('pccontrol_app_display_name') },
            accessor: 'display_name',
            render: (_value, row) => (
                <div>
                    <div>{row.display_name}</div>
                    <div class={`${s.muted} ${s.mono}`}>{row.match}</div>
                </div>
            ),
        },
        {
            key: 'user',
            header: { text: intl.getMessage('pccontrol_app_user') },
            accessor: (row) => row.user_id || '',
            render: (_value, row) =>
                row.user_id
                    ? usersByID().get(row.user_id) || row.user_id
                    : intl.getMessage('pccontrol_app_user_all'),
        },
        {
            key: 'action',
            header: { text: intl.getMessage('pccontrol_app_action') },
            accessor: (row) => actionText(row.action),
        },
        {
            key: 'daily_minutes',
            header: { text: intl.getMessage('pccontrol_app_daily_minutes') },
            accessor: (row) => (row.action === 'time_limit' ? String(row.daily_minutes ?? 0) : '—'),
            width: 120,
        },
        {
            key: 'enabled',
            header: { text: intl.getMessage('pccontrol_policy_enabled') },
            accessor: (row) => (row.enabled ? intl.getMessage('yes') : intl.getMessage('no')),
            width: 90,
        },
        {
            key: 'actions',
            header: { text: intl.getMessage('pccontrol_actions') },
            accessor: 'id',
            width: 160,
            render: (_value, row) => (
                <div class={s.rowActions}>
                    <Button size="very-small" variant="secondary" onClick={() => openEdit(row)}>
                        {intl.getMessage('pccontrol_edit')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="danger"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setDeletingPolicy(row)}
                    >
                        {intl.getMessage('pccontrol_delete')}
                    </Button>
                </div>
            ),
        },
    ]);

    const filteredProcesses = createMemo(() => {
        const filter = processFilter().trim().toLowerCase();
        if (!filter) {
            return pcControlState.processes;
        }
        return pcControlState.processes.filter((process) =>
            [process.name, process.path, process.account]
                .filter(Boolean)
                .some((value) => String(value).toLowerCase().includes(filter)),
        );
    });

    const processColumns = createMemo<TableColumn<PCControlProcessInfo>[]>(() => [
        {
            key: 'name',
            header: { text: intl.getMessage('pccontrol_process_name') },
            accessor: 'name',
            render: (_value, row) => (
                <div>
                    <div>{row.name}</div>
                    <div class={`${s.muted} ${s.mono}`}>{row.path}</div>
                </div>
            ),
        },
        {
            key: 'pid',
            header: { text: 'PID' },
            accessor: 'pid',
            width: 90,
        },
        {
            key: 'account',
            header: { text: intl.getMessage('pccontrol_process_account') },
            accessor: (row) => row.account || '—',
        },
        {
            key: 'started_at',
            header: { text: intl.getMessage('pccontrol_process_started') },
            accessor: 'started_at',
            width: 170,
            render: (value) => formatDateTime(value),
        },
        {
            key: 'session_id',
            header: { text: intl.getMessage('pccontrol_process_session') },
            accessor: 'session_id',
            width: 100,
        },
    ]);

    return (
        <>
            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_apps_title')}</h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_apps_description')}
                        </div>
                    </div>
                </div>

                <PlusButton onClick={openAdd}>{intl.getMessage('pccontrol_app_add')}</PlusButton>

                <div class={s.tableWrap}>
                    <Table
                        horizontalScroll
                        data={pcControlState.appPolicies}
                        columns={policyColumns()}
                        pagination={false}
                        emptyTable={intl.getMessage('pccontrol_apps_empty')}
                    />
                </div>
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_processes_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_processes_description')}
                        </div>
                    </div>
                    <Button size="small" variant="secondary" onClick={refreshPCControlProcesses}>
                        {intl.getMessage('pccontrol_refresh')}
                    </Button>
                </div>

                <div class={s.field}>
                    <Input
                        value={processFilter()}
                        onInput={(e) => setProcessFilter(e.currentTarget.value)}
                        placeholder={intl.getMessage('pccontrol_process_filter_placeholder')}
                        isClearable
                        onClear={() => setProcessFilter('')}
                    />
                </div>

                <div class={s.tableWrap}>
                    <Table
                        horizontalScroll
                        data={filteredProcesses()}
                        columns={processColumns()}
                        emptyTable={intl.getMessage('pccontrol_processes_empty')}
                    />
                </div>
            </div>

            <Show when={dialogOpen()}>
                <ApplicationPolicyDialog
                    policy={editingPolicy()}
                    processing={pcControlState.actionProcessing}
                    onSave={savePolicy}
                    onClose={() => setDialogOpen(false)}
                />
            </Show>

            <Show when={deletingPolicy()}>
                {(policy) => (
                    <ConfirmDialog
                        title={intl.getMessage('pccontrol_app_delete_title')}
                        text={intl.getMessage('pccontrol_app_delete_text', {
                            name: policy().display_name || policy().match || '',
                        })}
                        buttonText={intl.getMessage('pccontrol_delete')}
                        cancelText={intl.getMessage('cancel')}
                        buttonVariant="danger"
                        onClose={() => setDeletingPolicy(undefined)}
                        onConfirm={() => confirmDeletePolicy(policy())}
                    />
                )}
            </Show>
        </>
    );
};
