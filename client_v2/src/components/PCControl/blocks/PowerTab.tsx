import { For, Show, createMemo, createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import type { PCControlPowerActionRequestAction } from 'panel/api/model';
import {
    executePCControlPowerAction,
    pcControlState,
    refreshPCControl,
    setPCControlPowerSafety,
} from 'panel/stores/pccontrol';

import { buildPowerActionRequest, isTimedPowerAction, powerActionFormValues } from '../helpers';
import s from '../styles.module.pcss';

const ACTION_KEYS: PCControlPowerActionRequestAction[] = [
    'shutdown',
    'reboot',
    'reboot_apps',
    'reboot_recovery',
    'logoff',
    'lock',
    'hibernate',
    'abort',
];

export const PowerTab = () => {
    const [values, setValues] = createStore(powerActionFormValues());
    const [error, setError] = createSignal('');

    const disarmed = createMemo(() => !!pcControlState.status?.power_disarmed);
    const isTimed = createMemo(() => isTimedPowerAction(values.action));

    const actionName = (action: PCControlPowerActionRequestAction) =>
        intl.getMessage(`pccontrol_power_action_${action}`);

    const summaryText = createMemo(() => {
        const parts = [actionName(values.action)];
        if (isTimed()) {
            const seconds = values.timeoutMode === 'now' ? 0 : Number(values.timeoutSeconds) || 0;
            parts.push(
                seconds > 0
                    ? intl
                          .getMessage('pccontrol_power_summary_delay')
                          .replace('%1', String(seconds))
                    : intl.getMessage('pccontrol_power_summary_now'),
            );
            if (values.force) {
                parts.push(intl.getMessage('pccontrol_power_summary_forced'));
            }
            if (values.useComment && values.comment.trim()) {
                parts.push(`"${values.comment.trim()}"`);
            }
        }
        return parts.join(' — ');
    });

    const handleExecute = async () => {
        const result = buildPowerActionRequest(values);
        if (!result.request) {
            setError(result.error || 'timeout_invalid');
            return;
        }

        setError('');
        await executePCControlPowerAction(result.request);
    };

    const handleAbort = async () => {
        await executePCControlPowerAction({ action: 'abort' });
    };

    return (
        <>
            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_power_safety_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_power_safety_description')}
                        </div>
                    </div>
                    <Button size="small" variant="secondary" onClick={refreshPCControl}>
                        {intl.getMessage('pccontrol_refresh')}
                    </Button>
                </div>

                <div class={disarmed() ? s.dangerBox : s.warningBox}>
                    <div class={s.safetyState}>
                        <span class={disarmed() ? s.statusDanger : s.statusOk}>
                            {disarmed()
                                ? intl.getMessage('pccontrol_power_safety_state_disarmed')
                                : intl.getMessage('pccontrol_power_safety_state_engaged')}
                        </span>
                    </div>
                    <div class={s.safetyNote}>{intl.getMessage('pccontrol_power_safety_note')}</div>
                </div>

                <div class={s.actions}>
                    <Show
                        when={!disarmed()}
                        fallback={
                            <Button
                                variant="secondary"
                                size="small"
                                disabled={pcControlState.actionProcessing}
                                onClick={() => setPCControlPowerSafety(false)}
                            >
                                {intl.getMessage('pccontrol_power_safety_arm')}
                            </Button>
                        }
                    >
                        <Button
                            variant="warning"
                            size="small"
                            disabled={pcControlState.actionProcessing}
                            onClick={() => setPCControlPowerSafety(true)}
                        >
                            {intl.getMessage('pccontrol_power_safety_disarm')}
                        </Button>
                    </Show>
                </div>
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_power_title')}</h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_power_description')}
                        </div>
                    </div>
                </div>

                <Show when={!disarmed()}>
                    <div class={s.warningBox}>
                        {intl.getMessage('pccontrol_power_latch_notice')}
                    </div>
                </Show>

                <Show when={error()}>
                    <div class={s.dangerBox}>
                        {intl.getMessage('pccontrol_error_timeout_invalid')}
                    </div>
                </Show>

                <div class={s.formStack}>
                    <div class={`${s.field} ${s.fieldNarrow}`}>
                        <label class={s.fieldLabel} for="pccontrol-power-action">
                            {intl.getMessage('pccontrol_power_action')}
                        </label>
                        <select
                            id="pccontrol-power-action"
                            class={s.select}
                            value={values.action}
                            onChange={(e) =>
                                setValues(
                                    'action',
                                    e.currentTarget.value as PCControlPowerActionRequestAction,
                                )
                            }
                        >
                            <For each={ACTION_KEYS}>
                                {(action) => <option value={action}>{actionName(action)}</option>}
                            </For>
                        </select>
                    </div>

                    <Show when={isTimed()}>
                        <label class={s.checkboxRow} for="pccontrol-power-force">
                            <input
                                id="pccontrol-power-force"
                                type="checkbox"
                                checked={values.force}
                                onChange={(e) => setValues('force', e.currentTarget.checked)}
                            />
                            {intl.getMessage('pccontrol_power_force')}
                        </label>

                        <div class={s.field}>
                            <span class={s.fieldLabel}>
                                {intl.getMessage('pccontrol_power_timeout')}
                            </span>
                            <label class={s.checkboxRow} for="pccontrol-power-timeout-now">
                                <input
                                    id="pccontrol-power-timeout-now"
                                    type="radio"
                                    name="pccontrol-power-timeout"
                                    checked={values.timeoutMode === 'now'}
                                    onChange={() => setValues('timeoutMode', 'now')}
                                />
                                {intl.getMessage('pccontrol_power_timeout_now')}
                            </label>
                            <label class={s.checkboxRow} for="pccontrol-power-timeout-custom">
                                <input
                                    id="pccontrol-power-timeout-custom"
                                    type="radio"
                                    name="pccontrol-power-timeout"
                                    checked={values.timeoutMode === 'custom'}
                                    onChange={() => setValues('timeoutMode', 'custom')}
                                />
                                {intl.getMessage('pccontrol_power_timeout_custom')}
                            </label>
                        </div>

                        <Show when={values.timeoutMode === 'custom'}>
                            <div class={s.field}>
                                <label class={s.fieldLabel} for="pccontrol-power-seconds">
                                    {intl.getMessage('pccontrol_power_timeout_seconds')}
                                </label>
                                <Input
                                    id="pccontrol-power-seconds"
                                    type="number"
                                    min="0"
                                    value={values.timeoutSeconds}
                                    onInput={(e) =>
                                        setValues('timeoutSeconds', e.currentTarget.value)
                                    }
                                />
                            </div>
                        </Show>

                        <label class={s.checkboxRow} for="pccontrol-power-use-comment">
                            <input
                                id="pccontrol-power-use-comment"
                                type="checkbox"
                                checked={values.useComment}
                                onChange={(e) => setValues('useComment', e.currentTarget.checked)}
                            />
                            {intl.getMessage('pccontrol_power_comment_enable')}
                        </label>

                        <Show when={values.useComment}>
                            <div class={`${s.field} ${s.fieldWide}`}>
                                <label class={s.fieldLabel} for="pccontrol-power-comment">
                                    {intl.getMessage('pccontrol_power_comment')}
                                </label>
                                <Input
                                    id="pccontrol-power-comment"
                                    value={values.comment}
                                    onInput={(e) => setValues('comment', e.currentTarget.value)}
                                />
                                <div class={s.fieldHint}>
                                    {intl.getMessage('pccontrol_power_comment_hint')}
                                </div>
                            </div>
                        </Show>
                    </Show>
                </div>

                <div class={s.powerSummary}>
                    <span class={s.muted}>{intl.getMessage('pccontrol_power_summary')}:</span>{' '}
                    {summaryText()}
                </div>

                <div class={s.actions}>
                    <Button
                        variant="warning"
                        size="small"
                        disabled={pcControlState.actionProcessing}
                        onClick={handleExecute}
                    >
                        {intl.getMessage('pccontrol_power_execute')}
                    </Button>
                </div>
            </div>

            <div class={s.section}>
                <div class={s.sectionHeader}>
                    <div>
                        <h2 class={s.sectionTitle}>
                            {intl.getMessage('pccontrol_power_abort_title')}
                        </h2>
                        <div class={s.sectionDescription}>
                            {intl.getMessage('pccontrol_power_abort_description')}
                        </div>
                    </div>
                </div>

                <div class={s.actions}>
                    <Button
                        variant="secondary"
                        size="small"
                        disabled={pcControlState.actionProcessing}
                        onClick={handleAbort}
                    >
                        {intl.getMessage('pccontrol_power_abort_button')}
                    </Button>
                </div>
            </div>
        </>
    );
};
