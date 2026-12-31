import { Show, createMemo, createSignal } from 'solid-js';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import type { PCControlUserStatus } from 'panel/api/model';
import { pcControlState, startPCControlTimer } from 'panel/stores/pccontrol';

import { DEFAULT_SHUTDOWN_COMMENT_TEMPLATE, LEGACY_SHUTDOWN_COMMENT, formatDateTime } from '../helpers';
import s from '../styles.module.pcss';

type Props = {
    user: PCControlUserStatus;
    onClose: () => void;
};

export const TimerDialog = (props: Props) => {
    const defaultMinutes = () => (props.user.policy?.shutdown?.minutes || 65);
    const defaultComment = () => {
        const current = props.user.policy?.shutdown?.comment;
        return !current || current === LEGACY_SHUTDOWN_COMMENT
            ? DEFAULT_SHUTDOWN_COMMENT_TEMPLATE
            : current;
    };
    const [minutes, setMinutes] = createSignal(String(defaultMinutes()));
    const [comment, setComment] = createSignal(defaultComment());
    const [error, setError] = createSignal(false);
    const effectiveMinutes = createMemo(() => {
        const entered = Number(minutes());
        return entered > 0 ? entered : props.user.policy?.shutdown?.minutes || 0;
    });
    const deadlinePreview = createMemo(() =>
        effectiveMinutes() > 0
            ? formatDateTime(new Date(Date.now() + effectiveMinutes() * 60_000).toISOString())
            : '—',
    );
    const commentPreview = createMemo(() => {
        const deadline = deadlinePreview();
        const username = props.user.policy?.username || '';
        const source = comment().trim() || DEFAULT_SHUTDOWN_COMMENT_TEMPLATE;
        const rendered = source
            .replaceAll('{{USER}}', username)
            .replaceAll('{{DEADLINE}}', deadline)
            .replaceAll('{{TIME}}', String(effectiveMinutes()))
            .replaceAll('{{CHANGE}}', 'компьютер выключится');
        if (source.includes('{{TIME}}') || source.includes('{{DEADLINE}}')) {
            return rendered;
        }
        return `${rendered} Выключение в ${deadline} (примерно через ${effectiveMinutes()} мин.).`;
    });

    const handleSubmit = async () => {
        const parsed = Number(minutes());
        if (!Number.isInteger(parsed) || parsed < 0 || effectiveMinutes() < 1) {
            setError(true);
            return;
        }

        setError(false);
        const ok = await startPCControlTimer({
            user_id: props.user.policy?.id,
            minutes: parsed,
            comment: comment().trim(),
        });
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={intl.getMessage('pccontrol_timer_start_title')}
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={pcControlState.actionProcessing}
            buttonText={intl.getMessage('pccontrol_timer_start_button')}
            buttonVariant="warning"
        >
            <div class={s.dialogForm}>
                <Show when={error()}>
                    <div class={`${s.fieldWide} ${s.dangerBox}`}>
                        {intl.getMessage('pccontrol_error_numbers_invalid')}
                    </div>
                </Show>

                <div class={`${s.field} ${s.fieldWide}`}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_user_username')}</div>
                    <div class={s.mono}>{props.user.policy?.username}</div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-timer-minutes">
                        {intl.getMessage('pccontrol_shutdown_minutes')}
                    </label>
                    <Input
                        id="pccontrol-timer-minutes"
                        type="number"
                        min="0"
                        value={minutes()}
                        onInput={(e) => setMinutes(e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_timer_minutes_hint')}</div>
                </div>

                <div class={`${s.field} ${s.fieldWide} ${s.hintBox}`}>
                    {intl.getMessage('pccontrol_timer_preview', {
                        minutes: effectiveMinutes(),
                        deadline: deadlinePreview(),
                    })}
                    <div class={s.muted}>{commentPreview()}</div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-timer-comment">
                        {intl.getMessage('pccontrol_shutdown_comment')}
                    </label>
                    <Input
                        id="pccontrol-timer-comment"
                        value={comment()}
                        onInput={(e) => setComment(e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_shutdown_comment_hint')}</div>
                </div>
            </div>
        </ConfigDialog>
    );
};
