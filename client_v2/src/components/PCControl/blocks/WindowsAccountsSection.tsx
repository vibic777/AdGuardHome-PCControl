import { Show, createMemo, createSignal, onMount, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';

import intl from 'panel/common/intl';
import { PasswordInput } from 'panel/common/controls/Input/PasswordInput';
import { Button } from 'panel/common/ui/Button';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import { Table, type TableColumn } from 'panel/common/ui/Table';
import type { PCControlLocalAccount } from 'panel/api/model';
import {
    pcControlState,
    refreshPCControlAccounts,
    refreshPCControlGroups,
    setPCControlAccountEnabled,
    setPCControlAccountPassword,
} from 'panel/stores/pccontrol';

import s from '../styles.module.pcss';
import { GroupMembershipDialog } from './GroupMembershipDialog';

type WindowsPasswordDialogProps = {
    account: PCControlLocalAccount;
    onClose: () => void;
};

const WindowsPasswordDialog = (props: WindowsPasswordDialogProps) => {
    const [values, setValues] = createStore({ password: '', confirm: '' });
    const [error, setError] = createSignal('');

    const errorMessage = () => {
        if (error() === 'empty') {
            return intl.getMessage('pccontrol_winaccounts_error_password_empty');
        }
        if (error() === 'mismatch') {
            return intl.getMessage('pccontrol_accounts_error_password_mismatch');
        }
        return '';
    };

    const handleSubmit = async () => {
        if (!values.password) {
            setError('empty');
            return;
        }
        if (values.password !== values.confirm) {
            setError('mismatch');
            return;
        }
        setError('');
        const ok = await setPCControlAccountPassword(
            untrack(() => props.account.name) || '',
            values.password,
        );
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={intl.getMessage('pccontrol_winaccounts_password_title', {
                name: props.account.name || '',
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
                    <label class={s.fieldLabel} for="pccontrol-winaccount-password">
                        {intl.getMessage('pccontrol_accounts_new_password')}
                    </label>
                    <PasswordInput
                        id="pccontrol-winaccount-password"
                        value={values.password}
                        onChange={(value) => setValues('password', value)}
                    />
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_winaccounts_password_hint')}
                    </div>
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-winaccount-password-confirm">
                        {intl.getMessage('pccontrol_accounts_confirm_password')}
                    </label>
                    <PasswordInput
                        id="pccontrol-winaccount-password-confirm"
                        value={values.confirm}
                        onChange={(value) => setValues('confirm', value)}
                    />
                </div>
            </div>
        </ConfigDialog>
    );
};

type ToggleDialogProps = {
    account: PCControlLocalAccount;
    onClose: () => void;
};

const ToggleDialog = (props: ToggleDialogProps) => {
    const enabling = () => !props.account.enabled;

    const handleSubmit = async () => {
        const ok = await setPCControlAccountEnabled(
            untrack(() => props.account.name) || '',
            enabling(),
        );
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={intl.getMessage(
                enabling()
                    ? 'pccontrol_winaccounts_enable_title'
                    : 'pccontrol_winaccounts_disable_title',
                { name: props.account.name || '' },
            )}
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={pcControlState.actionProcessing}
            buttonText={intl.getMessage(
                enabling()
                    ? 'pccontrol_winaccounts_enable_button'
                    : 'pccontrol_winaccounts_disable_button',
            )}
        >
            <div class={s.dialogForm}>
                <div class={enabling() ? s.hintBox : s.warningBox}>
                    {intl.getMessage(
                        enabling()
                            ? 'pccontrol_winaccounts_enable_text'
                            : 'pccontrol_winaccounts_disable_text',
                        { name: props.account.name || '' },
                    )}
                </div>
            </div>
        </ConfigDialog>
    );
};

export const WindowsAccountsSection = () => {
    const [passwordAccount, setPasswordAccount] = createSignal<PCControlLocalAccount>();
    const [toggleAccount, setToggleAccount] = createSignal<PCControlLocalAccount>();
    const [groupAccount, setGroupAccount] = createSignal<PCControlLocalAccount>();

    onMount(() => {
        if (!pcControlState.accountsLoaded) {
            void refreshPCControlAccounts();
        }
        if (!pcControlState.groupsLoaded) {
            void refreshPCControlGroups();
        }
    });

    const accountGroups = (row: PCControlLocalAccount) => {
        const target = (row.name || '').trim().toLowerCase();
        return pcControlState.groups
            .filter((group) =>
                (group.members || []).some((member) => {
                    const name = (member.name || '').trim().toLowerCase();
                    return name === target || name.split(/[\\/]/).at(-1) === target;
                }),
            )
            .map((group) => group.name)
            .filter((name): name is string => !!name);
    };

    const columns = createMemo<TableColumn<PCControlLocalAccount>[]>(() => [
        {
            key: 'name',
            header: { text: intl.getMessage('pccontrol_winaccounts_name') },
            accessor: (row) => row.name || '',
            render: (_value, row) => (
                <div>
                    <span class={s.mono}>{row.name}</span>
                    <Show when={row.is_admin}>
                        <span class={s.adminBadge}>
                            {intl.getMessage('pccontrol_winaccounts_admin_badge')}
                        </span>
                    </Show>
                </div>
            ),
        },
        {
            key: 'full_name',
            header: { text: intl.getMessage('pccontrol_winaccounts_full_name') },
            accessor: (row) => row.full_name || '',
        },
        {
            key: 'status',
            header: { text: intl.getMessage('pccontrol_accounts_status') },
            accessor: (row) => (row.enabled ? 'enabled' : 'disabled'),
            render: (_value, row) => (
                <span class={row.enabled ? s.statusOk : s.statusDanger}>
                    {intl.getMessage(
                        row.enabled
                            ? 'pccontrol_winaccounts_enabled'
                            : 'pccontrol_winaccounts_disabled',
                    )}
                </span>
            ),
        },
        {
            key: 'groups',
            header: { text: intl.getMessage('pccontrol_winaccounts_groups') },
            accessor: (row) => accountGroups(row).join(', '),
            render: (_value, row) => (
                <div class={s.muted}>
                    {accountGroups(row).join(', ') ||
                        intl.getMessage('pccontrol_winaccounts_group_none')}
                </div>
            ),
        },
        {
            key: 'actions',
            header: { text: intl.getMessage('pccontrol_actions') },
            accessor: (row) => row.name || '',
            width: 390,
            render: (_value, row) => (
                <div class={s.rowActions}>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setGroupAccount(row)}
                    >
                        {intl.getMessage('pccontrol_winaccounts_manage_groups')}
                    </Button>
                    <Button
                        size="very-small"
                        variant={row.enabled ? 'warning' : 'primary'}
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setToggleAccount(row)}
                    >
                        {intl.getMessage(
                            row.enabled
                                ? 'pccontrol_winaccounts_disable_button'
                                : 'pccontrol_winaccounts_enable_button',
                        )}
                    </Button>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={pcControlState.actionProcessing}
                        onClick={() => setPasswordAccount(row)}
                    >
                        {intl.getMessage('pccontrol_accounts_change_password')}
                    </Button>
                </div>
            ),
        },
    ]);

    return (
        <div class={s.section}>
            <div class={s.sectionHeader}>
                <div>
                    <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_winaccounts_title')}</h2>
                    <div class={s.sectionDescription}>
                        {intl.getMessage('pccontrol_winaccounts_description')}
                    </div>
                </div>
            </div>

            <div class={s.tableWrap}>
                <Table
                    horizontalScroll
                    data={pcControlState.accounts}
                    columns={columns()}
                    pagination={false}
                    emptyTable={
                        pcControlState.accountsLoading
                            ? intl.getMessage('pccontrol_accounts_loading')
                            : intl.getMessage('pccontrol_winaccounts_empty')
                    }
                />
            </div>

            <Show when={passwordAccount()}>
                {(account) => (
                    <WindowsPasswordDialog
                        account={account()}
                        onClose={() => setPasswordAccount(undefined)}
                    />
                )}
            </Show>
            <Show when={toggleAccount()}>
                {(account) => (
                    <ToggleDialog account={account()} onClose={() => setToggleAccount(undefined)} />
                )}
            </Show>
            <Show when={groupAccount()}>
                {(account) => (
                    <GroupMembershipDialog
                        account={account()}
                        onClose={() => setGroupAccount(undefined)}
                    />
                )}
            </Show>
        </div>
    );
};
