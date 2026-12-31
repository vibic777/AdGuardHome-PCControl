import { Show, createSignal, untrack } from 'solid-js';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import type { PCControlUserStatus } from 'panel/api/model';
import { adjustPCControlTimer, pcControlState } from 'panel/stores/pccontrol';

import {
    DEFAULT_SHUTDOWN_COMMENT_TEMPLATE,
    LEGACY_SHUTDOWN_COMMENT,
    formatDateTime,
} from '../helpers';
import s from '../styles.module.pcss';

type Props = {
    user: PCControlUserStatus;
    initialDirection: 'add' | 'subtract';
    onClose: () => void;
};

export const TimerAdjustmentDialog = (props: Props) => {
    const [direction] = createSignal<'add' | 'subtract'>(props.initialDirection);
    const [minutes, setMinutes] = createSignal('15');
    const [comment, setComment] = createSignal(
        untrack(() => {
            const current = props.user.policy?.shutdown?.comment;
            return !current || current === LEGACY_SHUTDOWN_COMMENT
                ? DEFAULT_SHUTDOWN_COMMENT_TEMPLATE
                : current;
        }),
    );
    const [error, setError] = createSignal(false);

    const delta = () => Number(minutes()) * (direction() === 'add' ? 1 : -1);
    const remaining = () => {
        const deadline = props.user.timer?.deadline ? new Date(props.user.timer.deadline).getTime() : 0;
        return Math.max(0, Math.ceil((deadline - Date.now()) / 60_000));
    };
    const resultingMinutes = () => remaining() + delta();
    const resultingDeadline = () => new Date(Date.now() + resultingMinutes() * 60_000).toISOString();

    const handleSubmit = async () => {
        const amount = Number(minutes());
        if (!Number.isInteger(amount) || amount < 1 || amount > 720 || resultingMinutes() < 1) {
            setError(true);
            return;
        }
        setError(false);
        if (await adjustPCControlTimer(props.user.policy?.id || '', delta(), comment().trim())) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={intl.getMessage('pccontrol_timer_adjust_title')}
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={pcControlState.actionProcessing}
            buttonText={intl.getMessage('pccontrol_timer_adjust_apply')}
            buttonVariant={direction() === 'subtract' ? 'warning' : 'primary'}
        >
            <div class={s.dialogForm}>
                <Show when={error()}>
                    <div class={`${s.fieldWide} ${s.dangerBox}`}>
                        {intl.getMessage('pccontrol_timer_adjust_error')}
                    </div>
                </Show>
                <div class={`${s.field} ${s.fieldWide}`}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_user_username')}</div>
                    <div class={s.mono}>{props.user.policy?.username}</div>
                </div>
                <div class={`${s.field} ${s.fieldWide} ${s.hintBox}`}>
                    {intl.getMessage(direction() === 'add' ? 'pccontrol_timer_adjust_add' : 'pccontrol_timer_adjust_subtract')}
                </div>
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-timer-adjust-minutes">
                        {intl.getMessage('pccontrol_timer_adjust_minutes')}
                    </label>
                    <Input
                        id="pccontrol-timer-adjust-minutes"
                        type="number"
                        min="1"
                        max="720"
                        value={minutes()}
                        onInput={(event) => setMinutes(event.currentTarget.value)}
                    />
                </div>
                <div class={`${s.field} ${s.fieldWide} ${direction() === 'subtract' ? s.warningBox : s.hintBox}`}>
                    {intl.getMessage('pccontrol_timer_adjust_preview', {
                        remaining: Math.max(0, resultingMinutes()),
                        deadline: resultingMinutes() > 0 ? formatDateTime(resultingDeadline()) : '—',
                    })}
                    <div class={s.muted}>
                        {comment()
                            .replaceAll('{{USER}}', props.user.policy?.username || '')
                            .replaceAll(
                                '{{CHANGE}}',
                                `${direction() === 'add' ? 'добавлено' : 'убавлено'} ${minutes()} минут; компьютер выключится`,
                            )
                            .replaceAll('{{DEADLINE}}', resultingMinutes() > 0 ? formatDateTime(resultingDeadline()) : '—')
                            .replaceAll('{{TIME}}', String(Math.max(0, resultingMinutes())))}
                    </div>
                </div>
                <div class={`${s.field} ${s.fieldWide}`}>
                    <label class={s.fieldLabel} for="pccontrol-timer-adjust-comment">
                        {intl.getMessage('pccontrol_shutdown_comment')}
                    </label>
                    <Input
                        id="pccontrol-timer-adjust-comment"
                        value={comment()}
                        onInput={(event) => setComment(event.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>
                        {intl.getMessage('pccontrol_timer_adjust_comment_hint')}
                    </div>
                </div>
            </div>
        </ConfigDialog>
    );
};
