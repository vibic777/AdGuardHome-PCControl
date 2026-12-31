import { Show, createMemo, createSignal, onMount, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';

import intl from 'panel/common/intl';
import { PasswordInput } from 'panel/common/controls/Input/PasswordInput';
import { Button } from 'panel/common/ui/Button';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import { SettingRow } from 'panel/common/ui/SettingRow';
import { Table, type TableColumn } from 'panel/common/ui/Table';
import type { WebUsersListEntry } from 'panel/api/model';
import {
    mutatePCControlConfig,
    pcControlState,
    refreshWebUsers,
    updateWebUserPassword,
} from 'panel/stores/pccontrol';

import s from '../styles.module.pcss';
import { AutologonSection } from './AutologonSection';
import { WindowsAccountsSection } from './WindowsAccountsSection';

type PasswordDialogProps = {
    user: WebUsersListEntry;
    onClose: () => void;
};

const MIN_PASSWORD_RUNES = 8;

const PasswordDialog = (props: PasswordDialogProps) => {
    const [values, setValues] = createStore({ password: '', confirm: '' });
    const [error, setError] = createSignal('');

    const errorMessage = () => {
        if (error() === 'too_short') {
            return intl.getMessage('pccontrol_accounts_error_password_short', {
                count: MIN_PASSWORD_RUNES,
            });
        }
        if (error() === 'mismatch') {
            return intl.getMessage('pccontrol_accounts_error_password_mismatch');
        }
        return '';
    };

    const handleSubmit = async () => {
        if ([...values.password].length < MIN_PASSWORD_RUNES) {
            setError('too_short');
            return;
        }
        if (values.password !== values.confirm) {
            setError('mismatch');
            return;
        }
        setError('');
        const ok = await updateWebUserPassword(
            untrack(() => props.user.name) || '',
            values.password,
        );
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={intl.getMessage('pccontrol_accounts_password_title', {
                name: props.user.name || '',
            })}
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={pcControlState.actionProcessing}
            buttonText={intl.getMessage('save')}
        >
            <div class={s.dialogForm}>
                <Show when={error()}>
                    <div class={s.warningBox}>{errorMessage()}</div>
                </Show>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-user-password">
                        {intl.getMessage('pccontrol_accounts_new_password')}
                    </label>
                    <PasswordInput
                        id="pccontrol-user-password"
                        value={values.password}
                        onChange={(value) => setValues('password', value)}
                    />
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_accounts_password_hint', {
                            count: MIN_PASSWORD_RUNES,
                        })}
                    </div>
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-user-password-confirm">
                        {intl.getMessage('pccontrol_accounts_confirm_password')}
                    </label>
                    <PasswordInput
                        id="pccontrol-user-password-confirm"
                        value={values.confirm}
                        onChange={(value) => setValues('confirm', value)}
                    />
                </div>
            </div>
        </ConfigDialog>
    );
};

export const AccountsTab = () => {
    const [passwordUser, setPasswordUser] = createSignal<WebUsersListEntry>();

    onMount(() => {
        void refreshWebUsers();
    });

    const wa = () => pcControlState.webUsersWindowsAuth;

    const statusText = (row: WebUsersListEntry) => {
        if (row.windows_backed && row.effective) {
            return intl.getMessage('pccontrol_accounts_status_fallback');
        }
        if (row.windows_backed) {
            return intl.getMessage('pccontrol_accounts_status_inert_no_fallback');
        }
        if (row.effective) {
            return intl.getMessage('pccontrol_accounts_status_active');
        }
        return intl.getMessage('pccontrol_accounts_status_inert_not_admin');
    };

    const columns = createMemo<TableColumn<WebUsersListEntry>[]>(() => [
        {
            key: 'name',
            header: { text: intl.getMessage('pccontrol_accounts_login') },
            accessor: (row) => row.name || '',
            render: (_value, row) => <span class={s.mono}>{row.name}</span>,
        },
        {
            key: 'status',
            header: { text: intl.getMessage('pccontrol_accounts_status') },
            accessor: statusText,
        },
        {
            key: 'actions',
            header: { text: intl.getMessage('pccontrol_actions') },
            accessor: (row) => row.name || '',
            width: 220,
            render: (_value, row) => (
                <div class={s.rowActions}>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setPasswordUser(row)}
                    >
                        {intl.getMessage('pccontrol_accounts_change_password')}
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
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_accounts_auth_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_accounts_auth_description')}
                        </div>
                    </div>
                </div>

                <div class={s.statusGrid}>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_accounts_windows_auth')}
                        </div>
                        <div class={wa()?.enabled ? s.statusOk : s.statusDanger}>
                            {wa()?.enabled ? intl.getMessage('yes') : intl.getMessage('no')}
                        </div>
                        <div class={s.muted}>
                            {intl.getMessage('pccontrol_accounts_windows_auth_hint')}
                        </div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_accounts_admin_only')}
                        </div>
                        <div class={wa()?.admin_only ? s.statusOk : s.statusWarn}>
                            {wa()?.admin_only ? intl.getMessage('yes') : intl.getMessage('no')}
                        </div>
                        <div class={s.muted}>
                            {intl.getMessage('pccontrol_accounts_admin_only_hint')}
                        </div>
                    </div>
                    <div class={s.statusCard}>
                        <div class={s.statusLabel}>
                            {intl.getMessage('pccontrol_accounts_allow_fallback')}
                        </div>
                        <div class={wa()?.allow_fallback ? s.statusOk : s.statusWarn}>
                            {wa()?.allow_fallback ? intl.getMessage('yes') : intl.getMessage('no')}
                        </div>
                        <div class={s.muted}>
                            {intl.getMessage('pccontrol_accounts_allow_fallback_hint')}
                        </div>
                    </div>
                </div>
                <SettingRow
                    id="pccontrol-accounts-windows-auth"
                    variant="switch"
                    title={intl.getMessage('pccontrol_accounts_windows_auth_toggle')}
                    description={intl.getMessage('pccontrol_accounts_windows_auth_toggle_hint')}
                    checked={!!wa()?.enabled}
                    disabled={pcControlState.saving || !wa()?.legacy_enabled}
                    onChange={(checked) =>
                        mutatePCControlConfig(
                            (current) => ({
                                ...current,
                                windows_auth: { ...current.windows_auth, enabled: checked },
                            }),
                            intl.getMessage('pccontrol_toast_windows_auth_saved'),
                        ).then((ok) => ok && refreshWebUsers())
                    }
                />
                <SettingRow
                    id="pccontrol-accounts-legacy-auth"
                    variant="switch"
                    title={intl.getMessage('pccontrol_accounts_legacy_auth_toggle')}
                    description={intl.getMessage('pccontrol_accounts_legacy_auth_toggle_hint')}
                    checked={!!wa()?.legacy_enabled}
                    disabled={pcControlState.saving || !wa()?.enabled}
                    onChange={(checked) =>
                        mutatePCControlConfig(
                            (current) => ({
                                ...current,
                                windows_auth: { ...current.windows_auth, legacy_enabled: checked },
                            }),
                            intl.getMessage('pccontrol_toast_windows_auth_saved'),
                        ).then((ok) => ok && refreshWebUsers())
                    }
                />
                <SettingRow
                    id="pccontrol-accounts-allow-fallback"
                    variant="switch"
                    title={intl.getMessage('pccontrol_accounts_allow_fallback_toggle')}
                    description={intl.getMessage('pccontrol_accounts_allow_fallback_toggle_hint')}
                    checked={!!wa()?.allow_fallback}
                    disabled={pcControlState.saving}
                    onChange={(checked) =>
                        mutatePCControlConfig(
                            (current) => ({
                                ...current,
                                windows_auth: {
                                    ...current.windows_auth,
                                    allow_fallback: checked,
                                },
                            }),
                            intl.getMessage('pccontrol_toast_windows_auth_saved'),
                        ).then((ok) => ok && refreshWebUsers())
                    }
                />
            </div>

            <AutologonSection />

            <WindowsAccountsSection />

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_accounts_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_accounts_description')}
                        </div>
                    </div>
                </div>

                <div class={s.tableWrap}>
                    <Table
                        horizontalScroll
                        data={pcControlState.webUsers}
                        columns={columns()}
                        pagination={false}
                        emptyTable={
                            pcControlState.webUsersLoading
                                ? intl.getMessage('pccontrol_accounts_loading')
                                : intl.getMessage('pccontrol_accounts_empty')
                        }
                    />
                </div>
            </div>

            <Show when={passwordUser()}>
                {(user) => (
                    <PasswordDialog user={user()} onClose={() => setPasswordUser(undefined)} />
                )}
            </Show>
        </>
    );
};
