import { Show, createMemo, createSignal, onMount } from 'solid-js';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import { ConfirmDialog } from 'panel/common/ui/ConfirmDialog';
import { PlusButton } from 'panel/common/ui/PlusButton';
import { SettingRow } from 'panel/common/ui/SettingRow';
import { Table, type TableColumn } from 'panel/common/ui/Table';
import type { PCControlFirewallRule } from 'panel/api/model';
import {
    applyPCControlFirewallRule,
    mutatePCControlConfig,
    pcControlState,
    refreshPCControlFirewall,
} from 'panel/stores/pccontrol';

import { formatDateTime } from '../helpers';
import { FirewallRuleDialog } from './FirewallRuleDialog';
import s from '../styles.module.pcss';

const matchesFilter = (rule: PCControlFirewallRule, filter: string) => {
    if (!filter) {
        return true;
    }
    const haystack = [
        rule.name,
        rule.grouping,
        rule.description,
        rule.program,
        rule.local_ports,
        rule.remote_ports,
        rule.local_addresses,
        rule.remote_addresses,
        rule.protocol,
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    return haystack.includes(filter.toLowerCase());
};

const readableRuleName = (value?: string): string => {
    if (!value?.startsWith('@{')) {
        return value || '—';
    }
    const packageName = value.match(/^@\{([^?]+)\?/i)?.[1]?.replace(/_\d+_.*/, '') || '';
    const resource = value.match(/\/Resources\/([^}]+)\}/i)?.[1] || '';
    const readableResource = resource.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Display Name/i, '');
    const readablePackage = packageName.replace(/^Microsoft\./, '').replace(/\./g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
    return [readablePackage, readableResource].filter(Boolean).join(' · ') || value;
};

export const FirewallTab = () => {
    const [filter, setFilter] = createSignal('');
    const [direction, setDirection] = createSignal('');
    const [action, setAction] = createSignal('');
    const [enabled, setEnabled] = createSignal('');
    const [editingRule, setEditingRule] = createSignal<PCControlFirewallRule>();
    const [deletingRule, setDeletingRule] = createSignal<PCControlFirewallRule>();
    const [pendingEnable, setPendingEnable] = createSignal<(() => void) | undefined>();

    const mutationAllowed = () => !!pcControlState.config?.firewall?.allow_mutation;
    const runWhenEnabled = (action: () => void) => {
        if (mutationAllowed()) {
            action();
        } else {
            setPendingEnable(() => action);
        }
    };

    onMount(() => {
        if (!pcControlState.firewall) {
            void refreshPCControlFirewall();
        }
    });

    const filteredRules = createMemo(() => {
        const rules = pcControlState.firewall?.rules || [];
        return rules.filter(
            (rule) =>
                matchesFilter(rule, filter().trim()) &&
                (!direction() || rule.direction === direction()) &&
                (!action() || rule.action === action()) &&
                (!enabled() || String(rule.enabled) === enabled()),
        );
    });

    const columns = createMemo<TableColumn<PCControlFirewallRule>[]>(() => [
        {
            key: 'name',
            header: { text: intl.getMessage('pccontrol_firewall_name') },
            accessor: (row) => row.name || '',
            render: (_value, row) => (
                <div class={s.cellBreak}>
                    <div>{readableRuleName(row.name)}</div>
                    <Show when={row.grouping && row.grouping !== row.name}>
                        <div class={s.muted}>{row.grouping}</div>
                    </Show>
                </div>
            ),
        },
        {
            key: 'direction',
            header: { text: intl.getMessage('pccontrol_firewall_direction') },
            accessor: (row) => row.direction || '',
            width: 130,
            render: (_value, row) =>
                row.direction === 'in'
                    ? intl.getMessage('pccontrol_firewall_direction_in')
                    : intl.getMessage('pccontrol_firewall_direction_out'),
        },
        {
            key: 'action',
            header: { text: intl.getMessage('pccontrol_firewall_action') },
            accessor: (row) => row.action || '',
            width: 100,
            render: (_value, row) =>
                row.action === 'allow'
                    ? intl.getMessage('pccontrol_firewall_action_allow')
                    : intl.getMessage('pccontrol_firewall_action_block'),
        },
        {
            key: 'enabled',
            header: { text: intl.getMessage('pccontrol_firewall_enabled') },
            accessor: (row) => (row.enabled ? intl.getMessage('yes') : intl.getMessage('no')),
            width: 90,
        },
        {
            key: 'protocol',
            header: { text: intl.getMessage('pccontrol_firewall_protocol') },
            accessor: (row) => [row.protocol, row.local_ports, row.remote_ports, row.local_addresses, row.remote_addresses].filter(Boolean).join(' '),
            render: (_value, row) => (
                <div class={s.cellBreak}>
                    <div>{row.protocol || '—'}</div>
                    <Show when={row.local_ports || row.remote_ports}>
                        <div class={`${s.muted} ${s.mono}`}>{[row.local_ports && `L: ${row.local_ports}`, row.remote_ports && `R: ${row.remote_ports}`].filter(Boolean).join(' · ')}</div>
                    </Show>
                    <Show when={row.local_addresses || row.remote_addresses}>
                        <div class={`${s.muted} ${s.mono}`}>{[row.local_addresses && `L: ${row.local_addresses}`, row.remote_addresses && `R: ${row.remote_addresses}`].filter(Boolean).join(' · ')}</div>
                    </Show>
                </div>
            ),
        },
        {
            key: 'program',
            header: { text: intl.getMessage('pccontrol_firewall_program') },
            accessor: (row) => row.program || '',
            render: (_value, row) => <span class={s.mono}>{row.program || '—'}</span>,
        },
        {
            key: 'profiles',
            header: { text: intl.getMessage('pccontrol_firewall_profiles') },
            accessor: (row) => row.profiles || '',
            width: 130,
            render: (_value, row) => row.profiles || '—',
        },
        {
            key: 'actions',
            header: { text: intl.getMessage('pccontrol_actions') },
            accessor: (row) => row.id || row.name || '',
            width: 170,
            render: (_value, row) => (
                <div class={s.rowActions}>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => runWhenEnabled(() => setEditingRule(row))}
                    >
                        {intl.getMessage('pccontrol_edit')}
                    </Button>
                    <Button
                        size="very-small"
                        variant="danger"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => runWhenEnabled(() => setDeletingRule(row))}
                    >
                        {intl.getMessage('pccontrol_delete')}
                    </Button>
                </div>
            ),
        },
    ]);

    return (
        <div class={s.section}>
            <div class={s.sectionHeader}>
                <div>
                    <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_firewall_title')}</h2>
                    <div class={s.sectionDescription}>
                        {intl.getMessage('pccontrol_firewall_description')}
                    </div>
                    <Show when={pcControlState.firewall?.collected_at}>
                        <div class={s.muted}>
                            {intl.getMessage('pccontrol_firewall_collected', {
                                date: formatDateTime(pcControlState.firewall?.collected_at),
                            })}
                        </div>
                    </Show>
                </div>
                <Button
                    size="small"
                    variant="secondary"
                    disabled={pcControlState.firewallLoading}
                    onClick={() => void refreshPCControlFirewall(true)}
                >
                    {intl.getMessage('pccontrol_firewall_refresh')}
                </Button>
            </div>

            <SettingRow
                id="pccontrol-firewall-allow-mutation"
                variant="switch"
                title={intl.getMessage('pccontrol_firewall_allow_mutation')}
                description={intl.getMessage('pccontrol_firewall_allow_mutation_hint')}
                checked={mutationAllowed()}
                disabled={pcControlState.saving}
                onChange={(checked) =>
                    mutatePCControlConfig(
                        (current) => ({
                            ...current,
                            firewall: { ...current.firewall, allow_mutation: checked },
                        }),
                        intl.getMessage('pccontrol_toast_config_saved'),
                    )
                }
            />
            <Show when={!mutationAllowed()}>
                <div class={s.warningBox}>
                    {intl.getMessage('pccontrol_firewall_mutation_disabled')}
                </div>
            </Show>

            <div class={s.actions}>
                <PlusButton
                    disabled={pcControlState.actionProcessing}
                    onClick={() => runWhenEnabled(() => setEditingRule({ direction: 'in', action: 'allow', enabled: true }))}
                >
                    {intl.getMessage('pccontrol_firewall_add')}
                </PlusButton>
            </div>

            <div class={`${s.formGrid} ${s.firewallFilters}`}>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-filter">
                        {intl.getMessage('pccontrol_firewall_filter')}
                    </label>
                    <Input
                        id="pccontrol-firewall-filter"
                        value={filter()}
                        onInput={(e) => setFilter(e.currentTarget.value)}
                    />
                </div>
                <div class={`${s.field} ${s.fieldNarrow}`}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-direction">
                        {intl.getMessage('pccontrol_firewall_direction')}
                    </label>
                    <select
                        id="pccontrol-firewall-direction"
                        class={s.select}
                        value={direction()}
                        onChange={(e) => setDirection(e.currentTarget.value)}
                    >
                        <option value="">{intl.getMessage('pccontrol_filter_all')}</option>
                        <option value="in">
                            {intl.getMessage('pccontrol_firewall_direction_in')}
                        </option>
                        <option value="out">
                            {intl.getMessage('pccontrol_firewall_direction_out')}
                        </option>
                    </select>
                </div>
                <div class={`${s.field} ${s.fieldNarrow}`}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-action">
                        {intl.getMessage('pccontrol_firewall_action')}
                    </label>
                    <select
                        id="pccontrol-firewall-action"
                        class={s.select}
                        value={action()}
                        onChange={(e) => setAction(e.currentTarget.value)}
                    >
                        <option value="">{intl.getMessage('pccontrol_filter_all')}</option>
                        <option value="allow">
                            {intl.getMessage('pccontrol_firewall_action_allow')}
                        </option>
                        <option value="block">
                            {intl.getMessage('pccontrol_firewall_action_block')}
                        </option>
                    </select>
                </div>
                <div class={`${s.field} ${s.fieldNarrow}`}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-enabled">
                        {intl.getMessage('pccontrol_firewall_enabled')}
                    </label>
                    <select
                        id="pccontrol-firewall-enabled"
                        class={s.select}
                        value={enabled()}
                        onChange={(e) => setEnabled(e.currentTarget.value)}
                    >
                        <option value="">{intl.getMessage('pccontrol_filter_all')}</option>
                        <option value="true">{intl.getMessage('yes')}</option>
                        <option value="false">{intl.getMessage('no')}</option>
                    </select>
                </div>
            </div>

            <div class={s.tableWrap}>
                <Table
                        horizontalScroll
                    data={filteredRules()}
                    columns={columns()}
                    pagination
                    pageSize={20}
                    emptyTable={
                        pcControlState.firewallLoading
                            ? intl.getMessage('pccontrol_firewall_loading')
                            : intl.getMessage('pccontrol_firewall_empty')
                    }
                />
            </div>

            <Show when={editingRule()}>
                {(rule) => (
                    <FirewallRuleDialog
                        rule={rule().id ? rule() : undefined}
                        processing={pcControlState.actionProcessing}
                        onClose={() => setEditingRule(undefined)}
                        onSave={(updated) =>
                            applyPCControlFirewallRule({
                                operation: rule().id ? 'update' : 'create',
                                rule: updated,
                                confirmed: true,
                            })
                        }
                    />
                )}
            </Show>

            <Show when={deletingRule()}>
                {(rule) => (
                    <ConfirmDialog
                        title={intl.getMessage('pccontrol_firewall_delete_title')}
                        text={intl.getMessage('pccontrol_firewall_delete_text', {
                            name: readableRuleName(rule().name),
                        })}
                        buttonText={intl.getMessage('pccontrol_delete')}
                        cancelText={intl.getMessage('cancel')}
                        buttonVariant="danger"
                        onClose={() => setDeletingRule(undefined)}
                        onConfirm={() => {
                            void applyPCControlFirewallRule({
                                operation: 'delete',
                                rule: rule(),
                                confirmed: true,
                            }).then((ok) => ok && setDeletingRule(undefined));
                        }}
                    />
                )}
            </Show>

            <Show when={pendingEnable()}>
                {(action) => (
                    <ConfirmDialog
                        title={intl.getMessage('pccontrol_firewall_enable_confirm_title')}
                        text={intl.getMessage('pccontrol_firewall_enable_confirm_text')}
                        buttonText={intl.getMessage('pccontrol_firewall_allow_mutation')}
                        cancelText={intl.getMessage('cancel')}
                        buttonVariant="warning"
                        onClose={() => setPendingEnable(undefined)}
                        onConfirm={() => {
                            void mutatePCControlConfig(
                                (current) => ({
                                    ...current,
                                    firewall: { ...current.firewall, allow_mutation: true },
                                }),
                                intl.getMessage('pccontrol_toast_config_saved'),
                            ).then((ok) => {
                                setPendingEnable(undefined);
                                if (ok) action()();
                            });
                        }}
                    />
                )}
            </Show>
        </div>
    );
};
