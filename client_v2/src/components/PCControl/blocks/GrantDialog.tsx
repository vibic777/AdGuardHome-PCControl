import { For, Show, createSignal } from 'solid-js';

import intl from 'panel/common/intl';
import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import type { PCControlUserStatus } from 'panel/api/model';
import { grantPCControlTime, pcControlState } from 'panel/stores/pccontrol';

import { formatMinutes } from '../helpers';
import s from '../styles.module.pcss';

type Props = {
    user: PCControlUserStatus;
    onClose: () => void;
};

const PRESETS = [15, 30, 60, 120];

export const GrantDialog = (props: Props) => {
    const [minutes, setMinutes] = createSignal('30');
    const [error, setError] = createSignal(false);

    const handleSubmit = async () => {
        const parsed = Number(minutes());
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 720) {
            setError(true);
            return;
        }

        setError(false);
        const ok = await grantPCControlTime(props.user.policy?.id || '', parsed);
        if (ok) {
            props.onClose();
        }
    };

    return (
        <ConfigDialog
            open
            title={intl.getMessage('pccontrol_grant_title')}
            onClose={props.onClose}
            onSubmit={handleSubmit}
            processing={pcControlState.actionProcessing}
            buttonText={intl.getMessage('pccontrol_grant_button')}
            buttonVariant="primary"
        >
            <div class={s.dialogForm}>
                <Show when={error()}>
                    <div class={`${s.fieldWide} ${s.dangerBox}`}>
                        {intl.getMessage('pccontrol_grant_error_range')}
                    </div>
                </Show>

                <div class={`${s.field} ${s.fieldWide}`}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_user_username')}</div>
                    <div class={s.mono}>{props.user.policy?.username}</div>
                </div>

                <div class={`${s.field} ${s.fieldWide}`}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_grant_presets')}</div>
                    <div class={s.rowActions}>
                        <For each={PRESETS}>
                            {(preset) => (
                                <Button
                                    size="very-small"
                                    variant={Number(minutes()) === preset ? 'primary' : 'secondary'}
                                    onClick={() => setMinutes(String(preset))}
                                >
                                    {`+${formatMinutes(preset)}`}
                                </Button>
                            )}
                        </For>
                    </div>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-grant-minutes">
                        {intl.getMessage('pccontrol_grant_minutes')}
                    </label>
                    <Input
                        id="pccontrol-grant-minutes"
                        type="number"
                        min="1"
                        max="720"
                        value={minutes()}
                        onInput={(e) => setMinutes(e.currentTarget.value)}
                    />
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_grant_hint')}</div>
                </div>
            </div>
        </ConfigDialog>
    );
};
