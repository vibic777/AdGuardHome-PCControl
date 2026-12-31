import { For, Show, createMemo, createSignal, onMount } from 'solid-js';
import { createStore } from 'solid-js/store';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { PasswordInput } from 'panel/common/controls/Input/PasswordInput';
import { Button } from 'panel/common/ui/Button';
import { ConfirmDialog } from 'panel/common/ui/ConfirmDialog';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import {
    pcControlState,
    refreshPCControlAccounts,
    refreshPCControlAutologon,
    setPCControlOneShotAutologon,
    setPCControlAutologon,
} from 'panel/stores/pccontrol';

import s from '../styles.module.pcss';

type DialogProps = {
    onClose: () => void;
    oneShot?: boolean;
};

const AutologonDialog = (props: DialogProps) => {
    const [values, setValues] = createStore({
        username: pcControlState.autologon?.username || '',
        password: '',
        passwordConfirm: '',
    });
    const [error, setError] = createSignal<'' | 'required' | 'mismatch'>('');
    const dialogTitle = createMemo(() =>
        props.oneShot
            ? intl.getMessage('pccontrol_autologon_once_title')
            : intl.getMessage('pccontrol_autologon_setup_title'),
    );
    const submitText = createMemo(() =>
        props.oneShot
            ? intl.getMessage('pccontrol_autologon_once_submit')
            : intl.getMessage('pccontrol_autologon_enable_button'),
    );

    onMount(() => {
        void refreshPCControlAccounts();
    });

    const handleSubmit = async () => {
        if (!values.username.trim() || !values.password) {
            setError('required');
            return;
        }
        if (values.password !== values.passwordConfirm) {
            setError('mismatch');
            return;
        }
        setError('');
        const ok = props.oneShot
            ? await setPCControlOneShotAutologon('arm', values.username.trim(), values.password)
            : await setPCControlAutologon(true, values.username.trim(), values.password);
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={dialogTitle()}
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={pcControlState.actionProcessing}
            buttonText={submitText()}
            buttonVariant="primary"
        >
            <div class={s.dialogForm}>
                <Show when={error()}>
                    <div class={`${s.fieldWide} ${s.dangerBox}`}>
                        {error() === 'mismatch'
                            ? intl.getMessage('pccontrol_autologon_error_mismatch')
                            : intl.getMessage('pccontrol_autologon_error_required')}
                    </div>
                </Show>

                <div class={`${s.field} ${s.fieldWide}`}>
                    <div class={s.warningBox}>
                        {intl.getMessage('pccontrol_autologon_security_hint')}
                    </div>
                    <Show when={props.oneShot}>
                        <div class={s.fieldHint}>
                            {intl.getMessage('pccontrol_autologon_once_dialog_hint')}
                        </div>
                    </Show>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-autologon-username">
                        {intl.getMessage('pccontrol_autologon_account_picker')}
                    </label>
                    <select
                        id="pccontrol-autologon-username"
                        class={s.select}
                        value={values.username}
                        disabled={pcControlState.accountsLoading}
                        onChange={(e) => setValues('username', e.currentTarget.value)}
                    >
                        <option value="">
                            {pcControlState.accountsLoading
                                ? intl.getMessage('pccontrol_autologon_accounts_loading')
                                : intl.getMessage('pccontrol_autologon_account_picker')}
                        </option>
                        <For each={(pcControlState.accounts || []).filter((account) => account.enabled)}>
                            {(account) => (
                                <option value={account.name}>
                                    {account.full_name
                                        ? `${account.full_name} (${account.name})`
                                        : account.name}
                                </option>
                            )}
                        </For>
                    </select>
                    <Show
                        when={
                            !pcControlState.accountsLoading &&
                            !(pcControlState.accounts || []).some((account) => account.enabled)
                        }
                    >
                        <div class={s.fieldHint}>
                            {intl.getMessage('pccontrol_autologon_no_enabled_accounts')}
                        </div>
                    </Show>
                    <label class={s.fieldLabel} for="pccontrol-autologon-username-manual">
                        {intl.getMessage('pccontrol_autologon_username')}
                    </label>
                    <Input
                        id="pccontrol-autologon-username-manual"
                        value={values.username}
                        onInput={(e) => setValues('username', e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_autologon_username_hint')}
                    </div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-autologon-password">
                        {intl.getMessage('pccontrol_autologon_password')}
                    </label>
                    <PasswordInput
                        id="pccontrol-autologon-password"
                        value={values.password}
                        onChange={(value) => setValues('password', value)}
                    />
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_autologon_password_hint')}
                    </div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-autologon-password-confirm">
                        {intl.getMessage('pccontrol_autologon_password_confirm')}
                    </label>
                    <PasswordInput
                        id="pccontrol-autologon-password-confirm"
                        value={values.passwordConfirm}
                        onChange={(value) => setValues('passwordConfirm', value)}
                    />
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_autologon_password_confirm_hint')}
                    </div>
                </div>
            </div>
        </ConfigDialog>
    );
};

export const AutologonSection = () => {
    const [dialogOpen, setDialogOpen] = createSignal(false);
    const [oneShotDialogOpen, setOneShotDialogOpen] = createSignal(false);
    const [disableConfirm, setDisableConfirm] = createSignal(false);

    onMount(() => {
        void refreshPCControlAutologon();
    });

    const info = () => pcControlState.autologon;

    const confirmDisable = () => {
        void setPCControlAutologon(false, '', '').then((ok) => {
            if (ok) {
                setDisableConfirm(false);
            }
        });
    };

    const runOneShotAction = (action: 'cancel' | 'resume') => {
        void setPCControlOneShotAutologon(action);
    };

    return (
        <div class={s.section}>
            <div class={s.sectionHeader}>
                <div>
                    <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_autologon_title')}</h2>
                    <div class={s.sectionDescription}>
                        {intl.getMessage('pccontrol_autologon_description')}
                    </div>
                </div>
            </div>

            <div class={s.statusGrid}>
                <div class={s.statusCard}>
                    <div class={s.statusLabel}>{intl.getMessage('pccontrol_autologon_status')}</div>
                    <div class={info()?.enabled ? s.statusWarn : s.muted}>
                        {info()?.enabled
                            ? intl.getMessage('pccontrol_autologon_enabled')
                            : intl.getMessage('pccontrol_autologon_disabled')}
                    </div>
                    <div class={s.muted}>
                        <Show
                            when={info()?.username}
                            fallback={intl.getMessage('pccontrol_autologon_no_account')}
                        >
                            <span class={s.mono}>
                                {info()?.domain ? `${info()?.domain}\\` : ''}
                                {info()?.username}
                            </span>
                        </Show>
                    </div>
                </div>
                <div class={s.statusCard}>
                    <div class={s.statusLabel}>{intl.getMessage('pccontrol_actions')}</div>
                    <div class={s.rowActions}>
                        <Button
                            size="very-small"
                            variant="secondary"
                            disabled={
                                pcControlState.actionProcessing ||
                                pcControlState.autologonLoading ||
                                !!info()?.managed_user_id ||
                                !!info()?.one_shot_pending
                            }
                            onClick={() => setDialogOpen(true)}
                        >
                            {info()?.enabled
                                ? intl.getMessage('pccontrol_autologon_change')
                                : intl.getMessage('pccontrol_autologon_setup')}
                        </Button>
                        <Show when={info()?.enabled}>
                            <Button
                                size="very-small"
                                variant="secondary-danger"
                                disabled={
                                    pcControlState.actionProcessing ||
                                    !!info()?.managed_user_id ||
                                    !!info()?.one_shot_pending
                                }
                                onClick={() => setDisableConfirm(true)}
                            >
                                {intl.getMessage('pccontrol_autologon_disable')}
                            </Button>
                        </Show>
                    </div>
                    <div class={s.muted}>{intl.getMessage('pccontrol_autologon_note')}</div>
                    <div class={s.rowActions}>
                        <Show when={info()?.one_shot_pending}>
                            <Button
                                size="very-small"
                                variant="secondary-danger"
                                disabled={pcControlState.actionProcessing || pcControlState.autologonLoading}
                                onClick={() => runOneShotAction('cancel')}
                            >
                                {intl.getMessage('pccontrol_autologon_once_cancel')}
                            </Button>
                        </Show>
                        <Show when={info()?.quota_paused && !info()?.one_shot_pending}>
                            <Button
                                size="very-small"
                                variant="primary"
                                disabled={pcControlState.actionProcessing || pcControlState.autologonLoading}
                                onClick={() => runOneShotAction('resume')}
                            >
                                {intl.getMessage('pccontrol_autologon_quota_resume')}
                            </Button>
                        </Show>
                        <Show when={!info()?.one_shot_pending && !info()?.quota_paused}>
                            <Button
                                size="very-small"
                                variant="secondary"
                                disabled={
                                    pcControlState.actionProcessing ||
                                    pcControlState.autologonLoading
                                }
                                onClick={() => setOneShotDialogOpen(true)}
                            >
                                {intl.getMessage('pccontrol_autologon_once_arm')}
                            </Button>
                        </Show>
                    </div>
                    <Show when={info()?.one_shot_pending}>
                        <div class={s.warningBox}>
                            {intl.getMessage('pccontrol_autologon_once_pending')}
                        </div>
                    </Show>
                    <Show when={info()?.quota_paused && !info()?.one_shot_pending}>
                        <div class={s.warningBox}>
                            {intl.getMessage('pccontrol_autologon_quota_paused')}
                        </div>
                    </Show>
                    <Show when={!!info()?.managed_user_id && !info()?.one_shot_pending && !info()?.quota_paused}>
                        <div class={s.fieldHint}>
                            {intl.getMessage('pccontrol_autologon_quota_pause')}
                        </div>
                    </Show>
                    <Show when={!!info()?.managed_user_id}>
                        <div class={s.warningBox}>
                            {intl.getMessage('pccontrol_autologon_managed_notice')}
                        </div>
                    </Show>
                </div>
            </div>

            <Show when={dialogOpen()}>
                <AutologonDialog onClose={() => setDialogOpen(false)} />
            </Show>

            <Show when={oneShotDialogOpen()}>
                <AutologonDialog oneShot onClose={() => setOneShotDialogOpen(false)} />
            </Show>

            <Show when={disableConfirm()}>
                <ConfirmDialog
                    title={intl.getMessage('pccontrol_autologon_disable_title')}
                    text={intl.getMessage('pccontrol_autologon_disable_text')}
                    buttonText={intl.getMessage('pccontrol_autologon_disable')}
                    cancelText={intl.getMessage('cancel')}
                    buttonVariant="warning"
                    onClose={() => setDisableConfirm(false)}
                    onConfirm={confirmDisable}
                />
            </Show>
        </div>
    );
};
