import { For, Show, createMemo, createSignal, onMount, untrack } from 'solid-js';
import { createStore, unwrap } from 'solid-js/store';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { PasswordInput } from 'panel/common/controls/Input/PasswordInput';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import type {
    PCControlExhaustedAction,
    PCControlAutologonSchedule,
    PCControlUserPolicy,
} from 'panel/api/model';
import {
    pcControlState,
    refreshPCControlAccounts,
    refreshPCControlAutologon,
    refreshPCControlInstalledApps,
    refreshPCControlProcesses,
    refreshPCControlUsers,
    savePCControlUser,
    setPCControlAutologon,
} from 'panel/stores/pccontrol';

import {
    DEFAULT_SHUTDOWN_COMMENT_TEMPLATE,
    buildUserPolicy,
    formatDateTime,
    userIDFromUsername,
    userPolicyFormValues,
} from '../helpers';
import { ScheduleProfileEditor } from './ScheduleProfileEditor';
import s from '../styles.module.pcss';

type Props = {
    policy?: PCControlUserPolicy;
    onClose: () => void;
};

export const UserPolicyDialog = (props: Props) => {
    const [values, setValues] = createStore(userPolicyFormValues(untrack(() => props.policy)));
    const [schedules, setSchedules] = createStore<PCControlAutologonSchedule[]>(
        JSON.parse(
            JSON.stringify(untrack(() => props.policy?.autologon_schedules || [])),
        ) as PCControlAutologonSchedule[],
    );
    const [isMaximized, setIsMaximized] = createSignal(false);
    const [error, setError] = createSignal('');
    const [password, setPassword] = createSignal('');
    const [passwordConfirm, setPasswordConfirm] = createSignal('');
    const maximizeLabel = () => isMaximized()
        ? intl.getMessage('pccontrol_dialog_restore')
        : intl.getMessage('pccontrol_dialog_maximize');
    const managesAutologon = () => values.autologonManaged || schedules.length > 0;
    const selectedLocalAccount = () => {
        const username = values.username.trim().split(/[\\/]/).at(-1)?.toLowerCase();
        return pcControlState.accounts.find((account) => account.name?.toLowerCase() === username)?.name || '';
    };
    const matchingUserPolicy = () => {
        const username = values.username.trim().toLowerCase().replaceAll('/', '\\');
        const localName = selectedLocalAccount().toLowerCase();
        return pcControlState.users.find((item) =>
            item.policy?.id !== props.policy?.id &&
            (() => {
                const existing = (item.policy?.username || '').trim().toLowerCase().replaceAll('/', '\\');
                return existing === username || (!!localName && existing.split('\\').at(-1) === localName);
            })());
    };
    const suggestedPolicyID = () => {
        const base = userIDFromUsername(values.id.trim() || values.username);
        const usedIDs = new Set(pcControlState.users
            .map((item) => item.policy?.id || '')
            .filter((id) => id && id !== props.policy?.id));
        let candidate = base;
        let suffix = 2;
        while (usedIDs.has(candidate)) {
            candidate = `${base}-${suffix}`;
            suffix += 1;
        }
        return candidate;
    };

    onMount(() => {
        void refreshPCControlAccounts();
        void refreshPCControlUsers();
        void refreshPCControlAutologon();
        void refreshPCControlInstalledApps();
        void refreshPCControlProcesses();
    });
    const shutdownCommentPreview = createMemo(() => {
        const minutes = Math.max(0, Number(values.shutdownMinutes) || 0);
        const deadline = minutes > 0 ? formatDateTime(new Date(Date.now() + minutes * 60_000).toISOString()) : '—';
        const source = values.shutdownComment.trim() || DEFAULT_SHUTDOWN_COMMENT_TEMPLATE;
        const rendered = source.replaceAll('{{USER}}', values.username || 'Пользователь')
            .replaceAll('{{DEADLINE}}', deadline)
            .replaceAll('{{TIME}}', String(minutes))
            .replaceAll('{{CHANGE}}', 'компьютер выключится');
        return source.includes('{{TIME}}') || source.includes('{{DEADLINE}}')
            ? rendered
            : `${rendered} Выключение в ${deadline}, примерно через ${minutes} мин.`;
    });

    const errorMessage = () => {
        if (error() === 'username_required') {
            return intl.getMessage('pccontrol_error_username_required');
        }
        if (error() === 'numbers_invalid') {
            return intl.getMessage('pccontrol_error_numbers_invalid');
        }
        if (error() === 'daily_minutes_range') {
            return intl.getMessage('pccontrol_error_daily_minutes_range');
        }
        if (error() === 'autologon_daily_required') {
            return intl.getMessage('pccontrol_autologon_daily_limit_required');
        }
        if (error() === 'autologon_password_required') {
            return intl.getMessage('pccontrol_autologon_error_required');
        }
        if (error() === 'autologon_password_mismatch') {
            return intl.getMessage('pccontrol_autologon_error_mismatch');
        }
        if (error() === 'autologon_conflict') {
            return intl.getMessage('pccontrol_user_autologon_conflict');
        }
        return '';
    };

    const existingAutologonMatchesUser = () => {
        const status = pcControlState.autologon;
        const username = values.username.trim().toLowerCase();
        if (!status?.password_set || !username) {
            return false;
        }
        const configured = `${status.domain ? `${status.domain}\\` : ''}${status.username || ''}`.toLowerCase();
        if (username.includes('\\') || username.includes('/')) {
            return username === configured;
        }
        return username === (status.username || '').toLowerCase();
    };

    const handleSubmit = async () => {
        const result = buildUserPolicy({
            ...values,
            id: props.policy?.id || suggestedPolicyID(),
        });
        if (!result.policy) {
            setError(result.error || 'numbers_invalid');
            return;
        }

        result.policy.autologon_schedules = unwrap(schedules);
        if (schedules.length > 0) {
            result.policy.autologon_managed = true;
        }

        if (values.autologonManaged && schedules.length === 0 && Number(values.loginDaily) <= 0) {
            setError('autologon_daily_required');
            return;
        }
        if (
            values.autologonManaged &&
            schedules.length === 0 &&
            !existingAutologonMatchesUser() &&
            !password()
        ) {
            setError('autologon_password_required');
            return;
        }
        if (managesAutologon() && (password() || passwordConfirm()) && password() !== passwordConfirm()) {
            setError('autologon_password_mismatch');
            return;
        }

        setError('');
        const ok = await savePCControlUser(result.policy);
        if (ok) {
            if (managesAutologon()) {
                if (existingAutologonMatchesUser() || password()) {
                    const autologonOk = await setPCControlAutologon(
                        true,
                        result.policy.username || '',
                        password(),
                        result.policy.id || '',
                    );
                    if (autologonOk) props.onClose();
                } else {
                    props.onClose();
                }
            } else {
                const wasManaged = props.policy?.autologon_managed ||
                    pcControlState.autologon?.managed_user_id === result.policy.id;
                if (wasManaged) {
                    const disabled = await setPCControlAutologon(false, '', '');
                    if (!disabled) {
                        return;
                    }
                }
                props.onClose();
            }
        }
    };

    return (
        <ConfigDialog
            open
            class={isMaximized() ? s.maximizedUserPolicyDialog : s.userPolicyDialog}
            title={
                <div class={s.dialogTitleBar}>
                    <span>{props.policy
                        ? intl.getMessage('pccontrol_user_edit_title')
                        : intl.getMessage('pccontrol_user_add_title')}</span>
                    <button
                        type="button"
                        class={s.dialogExpandButton}
                        aria-label={maximizeLabel()}
                        title={maximizeLabel()}
                        onClick={() => setIsMaximized(!isMaximized())}
                    >{isMaximized() ? '⤢' : '⛶'}</button>
                </div>
            }
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={pcControlState.actionProcessing}
            buttonText={intl.getMessage('save')}
        >
            <div class={s.dialogForm}>
                <Show when={error()}>
                    <div class={`${s.fieldWide} ${s.dangerBox}`}>{errorMessage()}</div>
                </Show>

                <Show when={matchingUserPolicy()}>
                    {(existing) => (
                        <div class={`${s.fieldWide} ${s.warningBox}`}>
                            {intl.getMessage('pccontrol_user_duplicate_policy_warning', {
                                id: existing().policy?.id || '',
                            })}
                        </div>
                    )}
                </Show>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-user-account-picker">
                        {intl.getMessage('pccontrol_autologon_account_picker')}
                    </label>
                    <select
                        id="pccontrol-user-account-picker"
                        class={s.select}
                        value={selectedLocalAccount()}
                        disabled={pcControlState.accountsLoading}
                        onChange={(e) => setValues('username', e.currentTarget.value)}
                    >
                        <option value="">
                            {pcControlState.accountsLoading
                                ? intl.getMessage('pccontrol_autologon_accounts_loading')
                                : intl.getMessage('pccontrol_autologon_account_picker')}
                        </option>
                        <For each={pcControlState.accounts}>
                            {(account) => (
                                <option value={account.name || ''}>
                                    {account.full_name
                                        ? `${account.full_name} (${account.name})`
                                        : account.name}
                                    {!account.enabled
                                        ? ` — ${intl.getMessage('pccontrol_winaccounts_disabled')}`
                                        : ''}
                                </option>
                            )}
                        </For>
                    </select>
                    <Show when={!pcControlState.accountsLoading && pcControlState.accounts.length === 0}>
                        <div class={s.fieldHint}>{intl.getMessage('pccontrol_user_no_local_accounts')}</div>
                    </Show>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-user-username">
                        {intl.getMessage('pccontrol_user_username')}
                    </label>
                    <Input
                        id="pccontrol-user-username"
                        value={values.username}
                        onInput={(e) => setValues('username', e.currentTarget.value)}
                        placeholder="CHILDPC\\user"
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_autologon_username_hint')}</div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-user-id">
                        {intl.getMessage('pccontrol_user_id')}
                    </label>
                    <Input
                        id="pccontrol-user-id"
                        value={values.id}
                        disabled={!!props.policy}
                        onInput={(e) => setValues('id', e.currentTarget.value)}
                        placeholder={suggestedPolicyID()}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_user_id_hint')}</div>
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_user_id_generated_preview', { id: suggestedPolicyID() })}
                    </div>
                </div>

                <label class={s.checkboxRow} for="pccontrol-user-enabled">
                    <input
                        id="pccontrol-user-enabled"
                        type="checkbox"
                        checked={values.enabled}
                        onChange={(e) => setValues('enabled', e.currentTarget.checked)}
                    />
                    {intl.getMessage('pccontrol_policy_enabled')}
                </label>

                <label class={s.checkboxRow} for="pccontrol-user-shutdown-enabled">
                    <input
                        id="pccontrol-user-shutdown-enabled"
                        type="checkbox"
                        checked={values.shutdownEnabled}
                        onChange={(e) => setValues('shutdownEnabled', e.currentTarget.checked)}
                    />
                    {intl.getMessage('pccontrol_shutdown_enabled')}
                </label>

                    <Show when={schedules.length === 0}>
                <label class={s.checkboxRow} for="pccontrol-user-autologon-managed">
                    <input
                        id="pccontrol-user-autologon-managed"
                        type="checkbox"
                        checked={values.autologonManaged}
                        onChange={(e) => setValues('autologonManaged', e.currentTarget.checked)}
                    />
                    {intl.getMessage('pccontrol_user_autologon_managed')}
                </label>
                </Show>
                <Show when={managesAutologon()}>
                    <div class={`${s.field} ${s.fieldWide}`}>
                        <div class={s.warningBox}>
                            {intl.getMessage('pccontrol_user_autologon_managed_hint')}
                        </div>
                    </div>
                    <Show when={pcControlState.autologon?.password_set && !existingAutologonMatchesUser()}>
                        <div class={`${s.field} ${s.fieldWide}`}>
                            <div class={s.dangerBox}>
                                {intl.getMessage('pccontrol_user_autologon_conflict_hint')}
                            </div>
                        </div>
                    </Show>
                    <div class={s.field}>
                        <label class={s.fieldLabel} for="pccontrol-user-autologon-password">
                            {intl.getMessage('pccontrol_autologon_password')}
                        </label>
                        <PasswordInput
                            id="pccontrol-user-autologon-password"
                            value={password()}
                            onChange={setPassword}
                        />
                        <div class={s.fieldHint}>
                            {existingAutologonMatchesUser()
                                ? intl.getMessage('pccontrol_user_autologon_password_keep_hint')
                                : intl.getMessage('pccontrol_autologon_password_hint')}
                        </div>
                    </div>
                    <div class={s.field}>
                        <label class={s.fieldLabel} for="pccontrol-user-autologon-password-confirm">
                            {intl.getMessage('pccontrol_autologon_password_confirm')}
                        </label>
                        <PasswordInput
                            id="pccontrol-user-autologon-password-confirm"
                            value={passwordConfirm()}
                            onChange={setPasswordConfirm}
                        />
                    </div>
                </Show>

                <div class={`${s.field} ${s.fieldWide}`}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_profiles_title')}</div>
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_schedule_profiles_hint')}</div>
                    <Show
                        when={pcControlState.users.some(
                            (item) =>
                                item.policy?.autologon_managed &&
                                item.policy.id !== props.policy?.id,
                        )}
                    >
                        <div class={s.warningBox}>{intl.getMessage('pccontrol_schedule_global_warning')}</div>
                    </Show>
                    <div class={s.rowActions}>
                        <button type="button" class={s.layoutSwitchBtn} onClick={() => {
                            const list = unwrap(schedules);
                            const priority = Math.max(0, ...list.map((item) => item.priority || 0)) + 1;
                            setSchedules(list.length, {
                                id: `schedule-${Date.now()}`, name: intl.getMessage('pccontrol_schedule_new_name'),
                                enabled: true, priority, highest_priority: false, weekdays: [1, 2, 3, 4, 5],
                                dates: [], windows: [{ start: '18:00', end: '20:00' }],
                                login_limit: { daily: 1, weekly: 0, monthly: 0, yearly: 0 }, application_groups: [],
                            });
                        }}>{intl.getMessage('pccontrol_schedule_add')}</button>
                    </div>
                </div>
                <For each={schedules}>{(profile, index) => (
                    <ScheduleProfileEditor
                        profile={profile}
                        onPatch={(patch) => setSchedules(index(), patch)}
                        onWindowChange={(windowIndex, field, value) =>
                            setSchedules(index(), 'windows', windowIndex, field, value)}
                        onGroupChange={(groupIndex, patch) =>
                            setSchedules(index(), 'application_groups', groupIndex, patch)}
                        onDelete={() => setSchedules((current) =>
                            current.filter((_, itemIndex) => itemIndex !== index()))}
                    />
                )}</For>
                <Show when={schedules.length === 0}>
                <div class={`${s.field} ${s.fieldWide}`}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_login_limits_title')}</div>
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_login_limits_hint')}</div>
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-login-daily">
                        {intl.getMessage('pccontrol_period_day')}
                    </label>
                    <Input id="pccontrol-login-daily" type="number" min="0" value={values.loginDaily} onInput={(e) => setValues('loginDaily', e.currentTarget.value)} />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-login-weekly">
                        {intl.getMessage('pccontrol_period_week')}
                    </label>
                    <Input id="pccontrol-login-weekly" type="number" min="0" value={values.loginWeekly} onInput={(e) => setValues('loginWeekly', e.currentTarget.value)} />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-login-monthly">
                        {intl.getMessage('pccontrol_period_month')}
                    </label>
                    <Input id="pccontrol-login-monthly" type="number" min="0" value={values.loginMonthly} onInput={(e) => setValues('loginMonthly', e.currentTarget.value)} />
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-login-yearly">
                        {intl.getMessage('pccontrol_period_year')}
                    </label>
                    <Input id="pccontrol-login-yearly" type="number" min="0" value={values.loginYearly} onInput={(e) => setValues('loginYearly', e.currentTarget.value)} />
                </div>
                </Show>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-shutdown-minutes">
                        {intl.getMessage('pccontrol_shutdown_minutes')}
                    </label>
                    <Input
                        id="pccontrol-shutdown-minutes"
                        type="number"
                        min="0"
                        value={values.shutdownMinutes}
                        onInput={(e) => setValues('shutdownMinutes', e.currentTarget.value)}
                    />
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-daily-minutes">
                        {intl.getMessage('pccontrol_daily_minutes')}
                    </label>
                    <Input
                        id="pccontrol-daily-minutes"
                        type="number"
                        min="0"
                        max="1440"
                        value={values.dailyMinutes}
                        onInput={(e) => setValues('dailyMinutes', e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_daily_minutes_hint')}</div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-grace-minutes">
                        {intl.getMessage('pccontrol_grace_minutes')}
                    </label>
                    <Input
                        id="pccontrol-grace-minutes"
                        type="number"
                        min="0"
                        value={values.exhaustedGraceMinutes}
                        onInput={(e) => setValues('exhaustedGraceMinutes', e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_grace_minutes_hint')}</div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-exhausted-action">
                        {intl.getMessage('pccontrol_exhausted_action')}
                    </label>
                    <select
                        id="pccontrol-exhausted-action"
                        class={s.select}
                        value={values.exhaustedAction}
                        onChange={(e) =>
                            setValues(
                                'exhaustedAction',
                                e.currentTarget.value as PCControlExhaustedAction,
                            )
                        }
                    >
                        <option value="shutdown">
                            {intl.getMessage('pccontrol_action_shutdown')}
                        </option>
                        <option value="logoff">{intl.getMessage('pccontrol_action_logoff')}</option>
                        <option value="lock">{intl.getMessage('pccontrol_action_lock')}</option>
                        <option value="none">{intl.getMessage('pccontrol_action_none')}</option>
                    </select>
                </div>

                <div class={`${s.field} ${s.fieldWide}`}>
                    <label class={s.fieldLabel} for="pccontrol-shutdown-comment">
                        {intl.getMessage('pccontrol_shutdown_comment')}
                    </label>
                    <Input
                        id="pccontrol-shutdown-comment"
                        value={values.shutdownComment}
                        onInput={(e) => setValues('shutdownComment', e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_shutdown_comment_hint')}</div>
                    <div class={`${s.hintBox} ${s.fieldWide}`}>{shutdownCommentPreview()}</div>
                </div>
            </div>
        </ConfigDialog>
    );
};
