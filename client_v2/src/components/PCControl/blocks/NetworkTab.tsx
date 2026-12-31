import { For, Show, createEffect, createMemo, createSignal, onMount } from 'solid-js';
import { createStore } from 'solid-js/store';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import type { PCControlNetworkInterface } from 'panel/api/model';
import {
    applyPCControlNetworkChange,
    pcControlState,
    refreshPCControlNetwork,
} from 'panel/stores/pccontrol';

import { buildNetworkChange } from '../helpers';
import s from '../styles.module.pcss';

type NetworkFormValues = {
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
};

const initialFormValues = (): NetworkFormValues => ({
    interfaceIndex: '',
    setDNS: false,
    dns: '',
    setGateway: false,
    gateway: '',
    setIPv4: false,
    ipv4: '',
    confirmIPChange: false,
    setDHCP: false,
    dhcpEnabled: false,
    confirmNetworkChange: false,
});

const nonempty = (values?: string[]) => (values || []).filter((item) => item && item.trim());

const IfaceValue = (props: { values?: string[] }) => {
    const items = () => nonempty(props.values);
    return (
        <Show when={items().length > 0} fallback={<span class={s.muted}>—</span>}>
            <For each={items()}>{(item) => <div>{item}</div>}</For>
        </Show>
    );
};

export const NetworkTab = () => {
    const [values, setValues] = createStore(initialFormValues());
    const [error, setError] = createSignal('');

    onMount(() => {
        if (!pcControlState.networkLoaded) {
            void refreshPCControlNetwork();
        }
    });

    const interfaces = createMemo(() => pcControlState.network?.interfaces || []);

    const selectedInterface = createMemo(() =>
        interfaces().find((item) => String(item.index) === values.interfaceIndex),
    );

    const fillFromInterface = (item?: PCControlNetworkInterface) => {
        if (!item) {
            return;
        }
        setValues({
            interfaceIndex: String(item.index || ''),
            dns: (item.dns || []).join('\n'),
            gateway: (item.gateways || [])[0] || '',
            ipv4: (item.ipv4 || []).join('\n'),
            setDHCP: false,
            dhcpEnabled: !!item.dhcp,
            confirmNetworkChange: false,
        });
    };

    createEffect(() => {
        if (!values.interfaceIndex && interfaces().length > 0) {
            fillFromInterface(interfaces()[0]);
        }
    });

    const errorMessage = () => {
        if (error() === 'interface_required') {
            return intl.getMessage('pccontrol_error_interface_required');
        }
        if (error() === 'dns_required') {
            return intl.getMessage('pccontrol_error_dns_required');
        }
        if (error() === 'gateway_required') {
            return intl.getMessage('pccontrol_error_gateway_required');
        }
        if (error() === 'ipv4_required') {
            return intl.getMessage('pccontrol_error_ipv4_required');
        }
        if (error() === 'nothing_to_apply') {
            return intl.getMessage('pccontrol_error_nothing_to_apply');
        }
        if (error() === 'dhcp_confirmation_required') {
            return intl.getMessage('pccontrol_network_dhcp_confirmation_required');
        }
        return '';
    };

    const handleApply = async () => {
        const result = buildNetworkChange(values);
        if (!result.change) {
            setError(result.error || 'nothing_to_apply');
            return;
        }

        setError('');
        await applyPCControlNetworkChange(result.change);
    };

    const mutationAllowed = () => !!pcControlState.config?.network?.allow_mutation;

    return (
        <>
            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_network_title')}</h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_network_description')}
                        </div>
                    </div>
                    <Button size="small" variant="secondary" onClick={refreshPCControlNetwork}>
                        {intl.getMessage('pccontrol_refresh')}
                    </Button>
                </div>

                <Show
                    when={interfaces().length > 0}
                    fallback={
                        <div class={s.muted}>{intl.getMessage('pccontrol_network_empty')}</div>
                    }
                >
                    <div class={s.ifaceGrid}>
                        <For each={interfaces()}>
                            {(item) => (
                                <div class={s.ifaceCard}>
                                    <div class={s.ifaceHeader}>
                                        <div class={s.ifaceName}>
                                            {item.alias}
                                            <span class={s.muted}> ({item.index})</span>
                                            <div class={s.ifaceDesc}>{item.description}</div>
                                        </div>
                                        <span
                                            class={`${s.ifaceStatus} ${
                                                String(item.status).toLowerCase() === 'up'
                                                    ? s.statusOk
                                                    : s.muted
                                            }`}
                                        >
                                            {item.status}
                                        </span>
                                    </div>

                                    <div class={s.ifaceRow}>
                                        <span class={s.ifaceLabel}>
                                            {intl.getMessage('pccontrol_network_ipv4_addresses')}
                                        </span>
                                        <span class={s.ifaceValue}>
                                            <IfaceValue values={item.ipv4} />
                                        </span>
                                    </div>
                                    <div class={s.ifaceRow}>
                                        <span class={s.ifaceLabel}>
                                            {intl.getMessage('pccontrol_network_ipv6_addresses')}
                                        </span>
                                        <span class={s.ifaceValue}>
                                            <IfaceValue values={item.ipv6} />
                                        </span>
                                    </div>
                                    <div class={s.ifaceRow}>
                                        <span class={s.ifaceLabel}>DNS</span>
                                        <span class={s.ifaceValue}>
                                            <IfaceValue values={item.dns} />
                                        </span>
                                    </div>
                                    <div class={s.ifaceRow}>
                                        <span class={s.ifaceLabel}>
                                            {intl.getMessage('pccontrol_network_gateway')}
                                        </span>
                                        <span class={s.ifaceValue}>
                                            <IfaceValue values={item.gateways} />
                                        </span>
                                    </div>
                                    <div class={s.ifaceRow}>
                                        <span class={s.ifaceLabel}>DHCP</span>
                                        <span class={s.ifaceValue}>
                                            {item.dhcp
                                                ? intl.getMessage('yes')
                                                : intl.getMessage('no')}
                                        </span>
                                    </div>
                                </div>
                            )}
                        </For>
                    </div>
                </Show>
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_network_change_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_network_change_description')}
                        </div>
                    </div>
                </div>

                <Show when={!mutationAllowed()}>
                    <div class={s.warningBox}>
                        {intl.getMessage('pccontrol_network_mutation_disabled')}
                    </div>
                </Show>

                <Show when={pcControlState.config?.dry_run}>
                    <div class={s.warningBox}>{intl.getMessage('pccontrol_dry_run_notice')}</div>
                </Show>

                <Show when={error()}>
                    <div class={s.dangerBox}>{errorMessage()}</div>
                </Show>

                <div class={s.formStack}>
                    <div class={`${s.field} ${s.fieldNarrow}`}>
                        <label class={s.fieldLabel} for="pccontrol-network-interface">
                            {intl.getMessage('pccontrol_network_interface')}
                        </label>
                        <select
                            id="pccontrol-network-interface"
                            class={s.select}
                            value={values.interfaceIndex}
                            onChange={(e) => {
                                setValues('interfaceIndex', e.currentTarget.value);
                                fillFromInterface(
                                    interfaces().find(
                                        (item) => String(item.index) === e.currentTarget.value,
                                    ),
                                );
                            }}
                        >
                            <For each={interfaces()}>
                                {(item) => (
                                    <option value={String(item.index || '')}>
                                        {item.alias} ({item.index})
                                    </option>
                                )}
                            </For>
                        </select>
                    </div>

                    <div class={s.subGroup}>
                        <label class={s.checkboxRow} for="pccontrol-set-dhcp">
                            <input
                                id="pccontrol-set-dhcp"
                                type="checkbox"
                                checked={values.setDHCP}
                                onChange={(e) => setValues('setDHCP', e.currentTarget.checked)}
                            />
                            {intl.getMessage('pccontrol_network_set_dhcp')}
                        </label>
                        <div class={s.subGroupBody}>
                            <label class={s.checkboxRow} for="pccontrol-dhcp-enabled">
                                <input
                                    id="pccontrol-dhcp-enabled"
                                    type="checkbox"
                                    checked={values.dhcpEnabled}
                                    disabled={!values.setDHCP}
                                    onChange={(e) => setValues('dhcpEnabled', e.currentTarget.checked)}
                                />
                                {intl.getMessage('pccontrol_network_dhcp_enabled')}
                            </label>
                            <label class={s.checkboxRow} for="pccontrol-confirm-network-change">
                                <input
                                    id="pccontrol-confirm-network-change"
                                    type="checkbox"
                                    checked={values.confirmNetworkChange}
                                    disabled={!values.setDHCP}
                                    onChange={(e) =>
                                        setValues('confirmNetworkChange', e.currentTarget.checked)
                                    }
                                />
                                {intl.getMessage('pccontrol_network_confirm_dhcp')}
                            </label>
                            <Show when={values.setDHCP}>
                                <div class={s.warningBox}>
                                    {intl.getMessage('pccontrol_network_dhcp_warning')}
                                </div>
                            </Show>
                        </div>
                    </div>

                    <div class={s.subGroup}>
                        <label class={s.checkboxRow} for="pccontrol-set-dns">
                            <input
                                id="pccontrol-set-dns"
                                type="checkbox"
                                checked={values.setDNS}
                                onChange={(e) => setValues('setDNS', e.currentTarget.checked)}
                            />
                            {intl.getMessage('pccontrol_network_set_dns')}
                        </label>
                        <div class={s.subGroupBody}>
                            <div class={`${s.field} ${s.fieldWide}`}>
                                <textarea
                                    id="pccontrol-network-dns"
                                    class={s.textarea}
                                    value={values.dns}
                                    onInput={(e) => setValues('dns', e.currentTarget.value)}
                                    disabled={!values.setDNS}
                                />
                                <div class={s.fieldHint}>
                                    {intl.getMessage('pccontrol_network_dns_hint')}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class={s.subGroup}>
                        <label class={s.checkboxRow} for="pccontrol-set-gateway">
                            <input
                                id="pccontrol-set-gateway"
                                type="checkbox"
                                checked={values.setGateway}
                                onChange={(e) => setValues('setGateway', e.currentTarget.checked)}
                            />
                            {intl.getMessage('pccontrol_network_set_gateway')}
                        </label>
                        <div class={s.subGroupBody}>
                            <div class={s.field}>
                                <Input
                                    id="pccontrol-network-gateway"
                                    value={values.gateway}
                                    disabled={!values.setGateway}
                                    onInput={(e) => setValues('gateway', e.currentTarget.value)}
                                />
                            </div>
                        </div>
                    </div>

                    <div class={s.subGroup}>
                        <label class={s.checkboxRow} for="pccontrol-set-ipv4">
                            <input
                                id="pccontrol-set-ipv4"
                                type="checkbox"
                                checked={values.setIPv4}
                                onChange={(e) => setValues('setIPv4', e.currentTarget.checked)}
                            />
                            {intl.getMessage('pccontrol_network_set_ipv4')}
                        </label>
                        <div class={s.subGroupBody}>
                            <div class={s.field}>
                                <textarea
                                    id="pccontrol-network-ipv4"
                                    class={s.textarea}
                                    value={values.ipv4}
                                    disabled={!values.setIPv4}
                                    onInput={(e) => setValues('ipv4', e.currentTarget.value)}
                                />
                                <div class={s.fieldHint}>
                                    {intl.getMessage('pccontrol_network_ipv4_hint')}
                                </div>
                            </div>
                            <label
                                class={s.checkboxRow}
                                for="pccontrol-confirm-ip"
                                style={{ 'margin-top': '8px' }}
                            >
                                <input
                                    id="pccontrol-confirm-ip"
                                    type="checkbox"
                                    checked={values.confirmIPChange}
                                    disabled={!values.setIPv4}
                                    onChange={(e) =>
                                        setValues('confirmIPChange', e.currentTarget.checked)
                                    }
                                />
                                {intl.getMessage('pccontrol_network_confirm_ip')}
                            </label>
                            <Show when={values.setIPv4}>
                                <div
                                    class={s.dangerBox}
                                    style={{ 'margin-top': '8px', 'margin-bottom': '0' }}
                                >
                                    {intl.getMessage('pccontrol_network_ip_warning')}
                                </div>
                            </Show>
                        </div>
                    </div>
                </div>

                <div class={s.actions}>
                    <Button
                        variant="warning"
                        size="small"
                        disabled={
                            pcControlState.actionProcessing ||
                            !mutationAllowed() ||
                            !selectedInterface()
                        }
                        onClick={handleApply}
                    >
                        {intl.getMessage('pccontrol_network_apply')}
                    </Button>
                </div>
            </div>
        </>
    );
};
