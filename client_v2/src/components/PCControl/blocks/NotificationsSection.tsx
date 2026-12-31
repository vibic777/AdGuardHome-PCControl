import { createMemo } from 'solid-js';
import { createStore, unwrap } from 'solid-js/store';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Switch } from 'panel/common/controls/Switch';
import { Textarea } from 'panel/common/controls/Textarea';
import { Button } from 'panel/common/ui/Button';
import {
    mutatePCControlConfig,
    pcControlState,
    testPCControlNotification,
} from 'panel/stores/pccontrol';

import s from '../styles.module.pcss';

const parseWarningMinutes = (raw: string): number[] | null => {
    const parts = raw
        .split(/[,\s]+/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
    if (parts.length === 0 || parts.length > 6) {
        return null;
    }
    const minutes = parts.map((part) => Number(part));
    if (minutes.some((value) => !Number.isInteger(value) || value < 1 || value > 240)) {
        return null;
    }

    return minutes;
};

export const NotificationsSection = () => {
    const initialValues = () => {
        const notifications = pcControlState.config?.notifications;
        return {
            enabled: notifications?.enabled ?? true,
            warningMinutes: (notifications?.warning_minutes || [10, 5]).join(', '),
            loginTemplate: notifications?.login_template || '',
            warningTemplate: notifications?.warning_template || '',
        };
    };

    const [values, setValues] = createStore(initialValues());
    const [validationError, setValidationError] = createStore({ minutes: false });

    const dirty = createMemo(() => {
        const current = initialValues();
        return (
            values.enabled !== current.enabled ||
            values.warningMinutes !== current.warningMinutes ||
            values.loginTemplate !== current.loginTemplate ||
            values.warningTemplate !== current.warningTemplate
        );
    });

    const handleSave = async () => {
        const minutes = parseWarningMinutes(values.warningMinutes);
        if (!minutes) {
            setValidationError('minutes', true);
            return;
        }
        setValidationError('minutes', false);

        const snapshot = unwrap(values);
        await mutatePCControlConfig(
            (current) => ({
                ...current,
                notifications: {
                    ...(current.notifications || {}),
                    enabled: snapshot.enabled,
                    warning_minutes: minutes,
                    login_template: snapshot.loginTemplate.trim(),
                    warning_template: snapshot.warningTemplate.trim(),
                },
            }),
            intl.getMessage('pccontrol_toast_config_saved'),
        );
    };

    const dryRun = createMemo(() => !!pcControlState.config?.dry_run);

    return (
        <div class={s.section}>
            <div class={s.sectionHeader}>
                <div>
                    <h2 class={s.sectionTitle}>
                        {intl.getMessage('pccontrol_notifications_title')}
                    </h2>
                    <div class={s.sectionDescription}>
                        {intl.getMessage('pccontrol_notifications_description')}
                    </div>
                </div>
            </div>

            <div class={s.field}>
                <label class={s.fieldLabel} for="pccontrol-notifications-enabled">
                    {intl.getMessage('pccontrol_notifications_enabled')}
                </label>
                <div>
                    <Switch
                        id="pccontrol-notifications-enabled"
                        checked={values.enabled}
                        onChange={(e) =>
                            setValues('enabled', (e.target as HTMLInputElement).checked)
                        }
                    />
                </div>
                <div class={s.fieldHint}>
                    {intl.getMessage('pccontrol_notifications_enabled_hint')}
                </div>
            </div>

            <div class={s.field}>
                <label class={s.fieldLabel} for="pccontrol-notifications-warning-minutes">
                    {intl.getMessage('pccontrol_notifications_warning_minutes')}
                </label>
                <Input
                    id="pccontrol-notifications-warning-minutes"
                    value={values.warningMinutes}
                    onInput={(e) => setValues('warningMinutes', e.currentTarget.value)}
                />
                <div class={s.fieldHint}>
                    {intl.getMessage('pccontrol_notifications_warning_minutes_hint')}
                </div>
                {validationError.minutes && (
                    <div class={s.dangerBox}>
                        {intl.getMessage('pccontrol_notifications_error_minutes')}
                    </div>
                )}
            </div>

            <div class={s.field}>
                <label class={s.fieldLabel} for="pccontrol-notifications-login-template">
                    {intl.getMessage('pccontrol_notifications_login_template')}
                </label>
                <Textarea
                    id="pccontrol-notifications-login-template"
                    rows={3}
                    resizable
                    value={values.loginTemplate}
                    onInput={(e) => setValues('loginTemplate', e.currentTarget.value)}
                />
                <div class={s.fieldHint}>
                    {intl.getMessage('pccontrol_notifications_login_template_hint')}
                </div>
            </div>

            <div class={s.field}>
                <label class={s.fieldLabel} for="pccontrol-notifications-warning-template">
                    {intl.getMessage('pccontrol_notifications_warning_template')}
                </label>
                <Textarea
                    id="pccontrol-notifications-warning-template"
                    rows={3}
                    resizable
                    value={values.warningTemplate}
                    onInput={(e) => setValues('warningTemplate', e.currentTarget.value)}
                />
                <div class={s.fieldHint}>
                    {intl.getMessage('pccontrol_notifications_macros_hint')}
                </div>
            </div>

            <div class={s.rowActions}>
                <Button
                    size="small"
                    variant="primary"
                    disabled={pcControlState.saving || !dirty()}
                    onClick={handleSave}
                >
                    {intl.getMessage('save')}
                </Button>
                <Button
                    size="small"
                    variant="secondary"
                    disabled={pcControlState.actionProcessing}
                    onClick={() => void testPCControlNotification()}
                >
                    {intl.getMessage('pccontrol_notifications_test')}
                </Button>
            </div>
            <div class={s.muted}>
                {dryRun()
                    ? intl.getMessage('pccontrol_notifications_dry_run_note')
                    : intl.getMessage('pccontrol_notifications_live_note')}
            </div>
        </div>
    );
};
