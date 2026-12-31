import { Show, createSignal, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import type { PCControlFirewallRule } from 'panel/api/model';

import s from '../styles.module.pcss';

type Props = {
    rule?: PCControlFirewallRule;
    processing: boolean;
    onSave: (rule: PCControlFirewallRule) => Promise<boolean>;
    onClose: () => void;
};

export const FirewallRuleDialog = (props: Props) => {
    const source = untrack(() => props.rule);
    const [values, setValues] = createStore({
        name: source?.name || '',
        description: source?.description || '',
        direction: source?.direction || 'in',
        action: source?.action || 'allow',
        enabled: source?.enabled ?? true,
        profiles: source?.profiles || '',
        protocol: source?.protocol || '',
        localPorts: source?.local_ports || '',
        remotePorts: source?.remote_ports || '',
        localAddresses: source?.local_addresses || '',
        remoteAddresses: source?.remote_addresses || '',
        program: source?.program || '',
    });
    const [error, setError] = createSignal(false);

    const handleSubmit = async () => {
        if (!values.name.trim()) {
            setError(true);
            return;
        }
        setError(false);
        const ok = await props.onSave({
            ...source,
            name: values.name.trim(),
            description: values.description.trim(),
            direction: values.direction,
            action: values.action,
            enabled: values.enabled,
            profiles: values.profiles.trim(),
            protocol: values.protocol,
            local_ports: values.localPorts.trim(),
            remote_ports: values.remotePorts.trim(),
            local_addresses: values.localAddresses.trim(),
            remote_addresses: values.remoteAddresses.trim(),
            program: values.program.trim(),
        });
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={intl.getMessage(source ? 'pccontrol_firewall_edit_title' : 'pccontrol_firewall_add_title')}
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={props.processing}
            buttonText={intl.getMessage('save')}
        >
            <div class={s.dialogForm}>
                <div class={s.warningBox}>{intl.getMessage('pccontrol_firewall_mutation_warning')}</div>
                <Show when={error()}>
                    <div class={s.dangerBox}>{intl.getMessage('pccontrol_firewall_name_required')}</div>
                </Show>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-rule-name">
                        {intl.getMessage('pccontrol_firewall_name')}
                    </label>
                    <Input
                        id="pccontrol-firewall-rule-name"
                        value={values.name}
                        onInput={(e) => setValues('name', e.currentTarget.value)}
                    />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-rule-description">
                        {intl.getMessage('pccontrol_firewall_rule_description')}
                    </label>
                    <Input
                        id="pccontrol-firewall-rule-description"
                        value={values.description}
                        onInput={(e) => setValues('description', e.currentTarget.value)}
                    />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-rule-direction">
                        {intl.getMessage('pccontrol_firewall_direction')}
                    </label>
                    <select
                        id="pccontrol-firewall-rule-direction"
                        class={s.select}
                        value={values.direction}
                        onChange={(e) => setValues('direction', e.currentTarget.value)}
                    >
                        <option value="in">{intl.getMessage('pccontrol_firewall_direction_in')}</option>
                        <option value="out">{intl.getMessage('pccontrol_firewall_direction_out')}</option>
                    </select>
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-rule-action">
                        {intl.getMessage('pccontrol_firewall_action')}
                    </label>
                    <select
                        id="pccontrol-firewall-rule-action"
                        class={s.select}
                        value={values.action}
                        onChange={(e) => setValues('action', e.currentTarget.value)}
                    >
                        <option value="allow">{intl.getMessage('pccontrol_firewall_action_allow')}</option>
                        <option value="block">{intl.getMessage('pccontrol_firewall_action_block')}</option>
                    </select>
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-rule-profiles">
                        {intl.getMessage('pccontrol_firewall_profiles')}
                    </label>
                    <Input
                        id="pccontrol-firewall-rule-profiles"
                        value={values.profiles}
                        placeholder="Domain,Private,Public"
                        onInput={(e) => setValues('profiles', e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_firewall_profiles_hint')}</div>
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-rule-protocol">
                        {intl.getMessage('pccontrol_firewall_protocol')}
                    </label>
                    <select
                        id="pccontrol-firewall-rule-protocol"
                        class={s.select}
                        value={values.protocol}
                        onChange={(e) => setValues('protocol', e.currentTarget.value)}
                    >
                        <option value="">Any</option>
                        <option value="TCP">TCP</option>
                        <option value="UDP">UDP</option>
                        <option value="ICMPv4">ICMPv4</option>
                        <option value="ICMPv6">ICMPv6</option>
                    </select>
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-local-ports">
                        {intl.getMessage('pccontrol_firewall_local_ports')}
                    </label>
                    <Input
                        id="pccontrol-firewall-local-ports"
                        value={values.localPorts}
                        onInput={(e) => setValues('localPorts', e.currentTarget.value)}
                    />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-remote-ports">
                        {intl.getMessage('pccontrol_firewall_remote_ports')}
                    </label>
                    <Input
                        id="pccontrol-firewall-remote-ports"
                        value={values.remotePorts}
                        onInput={(e) => setValues('remotePorts', e.currentTarget.value)}
                    />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-local-addresses">
                        {intl.getMessage('pccontrol_firewall_local_addresses')}
                    </label>
                    <Input
                        id="pccontrol-firewall-local-addresses"
                        value={values.localAddresses}
                        onInput={(e) => setValues('localAddresses', e.currentTarget.value)}
                    />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-remote-addresses">
                        {intl.getMessage('pccontrol_firewall_remote_addresses')}
                    </label>
                    <Input
                        id="pccontrol-firewall-remote-addresses"
                        value={values.remoteAddresses}
                        onInput={(e) => setValues('remoteAddresses', e.currentTarget.value)}
                    />
                </div>
                <div class={`${s.field} ${s.fieldWide}`}>
                    <label class={s.fieldLabel} for="pccontrol-firewall-program">
                        {intl.getMessage('pccontrol_firewall_program')}
                    </label>
                    <Input
                        id="pccontrol-firewall-program"
                        value={values.program}
                        onInput={(e) => setValues('program', e.currentTarget.value)}
                    />
                </div>
                <label class={`${s.checkboxRow} ${s.fieldWide}`} for="pccontrol-firewall-rule-enabled">
                    <input
                        id="pccontrol-firewall-rule-enabled"
                        type="checkbox"
                        checked={values.enabled}
                        onChange={(e) => setValues('enabled', e.currentTarget.checked)}
                    />
                    {intl.getMessage('pccontrol_firewall_enabled')}
                </label>
            </div>
        </ConfigDialog>
    );
};
