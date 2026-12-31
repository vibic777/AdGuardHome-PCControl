import { For, Show, createMemo, createSignal, onMount, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import type { PCControlApplicationAction, PCControlApplicationPolicy } from 'panel/api/model';
import {
    pcControlState,
    refreshPCControlInstalledApps,
    refreshPCControlProcesses,
} from 'panel/stores/pccontrol';

import {
    applicationPolicyFormValues,
    buildApplicationPolicy,
    executableNameFromPath,
    isNoisyProcessName,
} from '../helpers';
import s from '../styles.module.pcss';

type Props = {
    policy?: PCControlApplicationPolicy;
    processing: boolean;
    onSave: (policy: PCControlApplicationPolicy) => Promise<boolean>;
    onClose: () => void;
};

type ApplicationOption = {
    key: string;
    name: string;
    match: string;
    path?: string;
};

export const ApplicationPolicyDialog = (props: Props) => {
    const [values, setValues] = createStore(
        applicationPolicyFormValues(untrack(() => props.policy)),
    );
    const [error, setError] = createSignal('');
    const [pickerFilter, setPickerFilter] = createSignal('');

    onMount(() => {
        void refreshPCControlInstalledApps();
        void refreshPCControlProcesses();
    });

    const installedOptions = createMemo<ApplicationOption[]>(() => {
        const options = new Map<string, ApplicationOption>();
        for (const app of pcControlState.installedApplications) {
            const match = (app.match || executableNameFromPath(app.exe_path)).trim();
            if (!match || isNoisyProcessName(match)) {
                continue;
            }

            const key = match.toLowerCase();
            if (!options.has(key)) {
                options.set(key, {
                    key,
                    name: app.name || match,
                    match,
                    path: app.exe_path,
                });
            }
        }

        return [...options.values()].sort((a, b) => a.name.localeCompare(b.name));
    });

    const runningOptions = createMemo<ApplicationOption[]>(() => {
        const installedKeys = new Set(installedOptions().map((option) => option.key));
        const options = new Map<string, ApplicationOption>();
        for (const process of pcControlState.processes) {
            const match = (executableNameFromPath(process.path) || process.name || '').trim();
            if (!match || isNoisyProcessName(match)) {
                continue;
            }

            const key = match.toLowerCase();
            if (installedKeys.has(key) || options.has(key)) {
                continue;
            }
            options.set(key, {
                key,
                name: match,
                match,
                path: process.path,
            });
        }

        return [...options.values()].sort((a, b) => a.name.localeCompare(b.name));
    });

    const pickerMatches = (option: ApplicationOption): boolean => {
        const needle = pickerFilter().trim().toLowerCase();
        if (!needle) {
            return true;
        }
        return [option.name, option.match, option.path]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(needle));
    };

    const visibleInstalledOptions = createMemo(() => installedOptions().filter(pickerMatches));
    const visibleRunningOptions = createMemo(() => runningOptions().filter(pickerMatches));

    const selectApplication = (key: string) => {
        const option = [...installedOptions(), ...runningOptions()].find(
            (item) => item.key === key,
        );
        if (!option) {
            return;
        }

        setValues({
            displayName: option.name,
            match: option.match,
        });
    };

    const errorMessage = () => {
        if (error() === 'match_required') {
            return intl.getMessage('pccontrol_error_match_required');
        }
        if (error() === 'numbers_invalid') {
            return intl.getMessage('pccontrol_error_numbers_invalid');
        }
        return '';
    };

    const handleSubmit = async () => {
        const result = buildApplicationPolicy(values);
        if (!result.policy) {
            setError(result.error || 'numbers_invalid');
            return;
        }

        setError('');
        const ok = await props.onSave(result.policy);
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={
                props.policy
                    ? intl.getMessage('pccontrol_app_edit_title')
                    : intl.getMessage('pccontrol_app_add_title')
            }
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={props.processing}
            buttonText={intl.getMessage('save')}
        >
            <div class={s.dialogForm}>
                <Show when={error()}>
                    <div class={`${s.fieldWide} ${s.dangerBox}`}>{errorMessage()}</div>
                </Show>

                <div class={`${s.field} ${s.fieldWide}`}>
                    <label class={s.fieldLabel} for="pccontrol-app-picker">
                        {intl.getMessage('pccontrol_app_picker')}
                    </label>
                    <div class={s.pickerFilter}>
                        <Input
                            value={pickerFilter()}
                            onInput={(e) => setPickerFilter(e.currentTarget.value)}
                            placeholder={intl.getMessage('pccontrol_app_picker_filter_placeholder')}
                            isClearable
                            onClear={() => setPickerFilter('')}
                        />
                    </div>
                    <Button
                        size="very-small"
                        variant="secondary"
                        disabled={pcControlState.installedApplicationsLoading}
                        onClick={() => {
                            void refreshPCControlInstalledApps(true);
                            void refreshPCControlProcesses();
                        }}
                    >
                        {intl.getMessage('pccontrol_app_picker_refresh')}
                    </Button>
                    <select
                        id="pccontrol-app-picker"
                        class={s.select}
                        value=""
                        disabled={
                            pcControlState.installedApplicationsLoading &&
                            visibleInstalledOptions().length === 0 &&
                            visibleRunningOptions().length === 0
                        }
                        onChange={(e) => selectApplication(e.currentTarget.value)}
                    >
                        <option value="">
                            {pcControlState.installedApplicationsLoading
                                ? intl.getMessage('pccontrol_app_picker_loading')
                                : intl.getMessage('pccontrol_app_picker_placeholder')}
                        </option>
                        <optgroup label={intl.getMessage('pccontrol_app_picker_installed_group')}>
                            <For each={visibleInstalledOptions()}>
                                {(option) => (
                                    <option value={option.key}>
                                        {option.name} — {option.match}
                                    </option>
                                )}
                            </For>
                        </optgroup>
                        <optgroup label={intl.getMessage('pccontrol_app_picker_running_group')}>
                            <For each={visibleRunningOptions()}>
                                {(option) => (
                                    <option value={option.key}>
                                        {option.name} — {option.match}
                                    </option>
                                )}
                            </For>
                        </optgroup>
                    </select>
                    <Show
                        when={
                            pcControlState.installedApplicationsLoaded &&
                            installedOptions().length === 0 &&
                            runningOptions().length === 0
                        }
                    >
                        <div class={s.fieldHint}>
                            {intl.getMessage('pccontrol_app_picker_empty')}
                        </div>
                    </Show>
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_app_picker_hint')}</div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-app-display-name">
                        {intl.getMessage('pccontrol_app_display_name')}
                    </label>
                    <Input
                        id="pccontrol-app-display-name"
                        value={values.displayName}
                        onInput={(e) => setValues('displayName', e.currentTarget.value)}
                    />
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-app-match">
                        {intl.getMessage('pccontrol_app_match')}
                    </label>
                    <Input
                        id="pccontrol-app-match"
                        value={values.match}
                        onInput={(e) => setValues('match', e.currentTarget.value)}
                        placeholder="game.exe"
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_app_match_hint')}</div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-app-user">
                        {intl.getMessage('pccontrol_app_user')}
                    </label>
                    <select
                        id="pccontrol-app-user"
                        class={s.select}
                        value={values.userID}
                        onChange={(e) => setValues('userID', e.currentTarget.value)}
                    >
                        <option value="">{intl.getMessage('pccontrol_app_user_all')}</option>
                        <For each={pcControlState.users}>
                            {(user) => (
                                <option value={user.policy?.id || ''}>
                                    {user.policy?.username || user.policy?.id}
                                </option>
                            )}
                        </For>
                    </select>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-app-action">
                        {intl.getMessage('pccontrol_app_action')}
                    </label>
                    <select
                        id="pccontrol-app-action"
                        class={s.select}
                        value={values.action}
                        onChange={(e) =>
                            setValues('action', e.currentTarget.value as PCControlApplicationAction)
                        }
                    >
                        <option value="allow">
                            {intl.getMessage('pccontrol_app_action_allow')}
                        </option>
                        <option value="deny">{intl.getMessage('pccontrol_app_action_deny')}</option>
                        <option value="time_limit">
                            {intl.getMessage('pccontrol_app_action_time_limit')}
                        </option>
                    </select>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-app-daily-minutes">
                        {intl.getMessage('pccontrol_app_daily_minutes')}
                    </label>
                    <Input
                        id="pccontrol-app-daily-minutes"
                        type="number"
                        min="0"
                        value={values.dailyMinutes}
                        onInput={(e) => setValues('dailyMinutes', e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_app_daily_minutes_hint')}
                    </div>
                </div>

                <label class={s.checkboxRow} for="pccontrol-app-enabled">
                    <input
                        id="pccontrol-app-enabled"
                        type="checkbox"
                        checked={values.enabled}
                        onChange={(e) => setValues('enabled', e.currentTarget.checked)}
                    />
                    {intl.getMessage('pccontrol_policy_enabled')}
                </label>
            </div>
        </ConfigDialog>
    );
};
