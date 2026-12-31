import { For, Show, createMemo, createSignal, onMount } from 'solid-js';

import intl from 'panel/common/intl';
import { Textarea } from 'panel/common/controls/Textarea';
import { Button } from 'panel/common/ui/Button';
import {
    pcControlState,
    refreshPCControlSessions,
    sendPCControlSessionMessage,
} from 'panel/stores/pccontrol';

import s from '../styles.module.pcss';

// Active-ish WTS states: WTSActive, WTSConnected, WTSDisconnected.
const USER_SESSION_STATES = new Set([0, 1, 4]);

export const MessageSenderSection = () => {
    const [sessionId, setSessionId] = createSignal('');
    const [text, setText] = createSignal('');
    const [error, setError] = createSignal(false);

    onMount(() => {
        void refreshPCControlSessions();
    });

    const sessions = createMemo(() =>
        (pcControlState.sessions || []).filter(
            (sess) => sess.username && USER_SESSION_STATES.has(sess.state ?? -1),
        ),
    );

    const sessionLabel = (sess: { id?: number; username?: string; domain?: string }) => {
        const account = sess.domain ? `${sess.domain}\\${sess.username}` : sess.username;
        return `${account} — ${intl.getMessage('pccontrol_sender_session')} ${sess.id}`;
    };

    const handleSend = async () => {
        const id = Number(sessionId());
        if (!id || !text().trim()) {
            setError(true);
            return;
        }
        setError(false);
        const ok = await sendPCControlSessionMessage(id, text().trim());
        if (ok) {
            setText('');
        }
    };

    return (
        <div class={s.section}>
            <div class={s.sectionHeader}>
                <div>
                    <h2 class={s.sectionTitle}>{intl.getMessage('pccontrol_sender_title')}</h2>
                    <div class={s.sectionDescription}>
                        {intl.getMessage('pccontrol_sender_description')}
                    </div>
                </div>
                <Button
                    size="very-small"
                    variant="secondary"
                    disabled={pcControlState.sessionsLoading}
                    onClick={() => void refreshPCControlSessions()}
                >
                    {intl.getMessage('pccontrol_sender_refresh')}
                </Button>
            </div>

            <Show
                when={sessions().length > 0}
                fallback={<div class={s.muted}>{intl.getMessage('pccontrol_sender_no_sessions')}</div>}
            >
                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-sender-session">
                        {intl.getMessage('pccontrol_sender_session_label')}
                    </label>
                    <select
                        id="pccontrol-sender-session"
                        class={s.nativeSelect}
                        value={sessionId()}
                        onChange={(e) => setSessionId(e.currentTarget.value)}
                    >
                        <option value="">
                            {intl.getMessage('pccontrol_sender_choose_session')}
                        </option>
                        <For each={sessions()}>
                            {(sess) => <option value={String(sess.id)}>{sessionLabel(sess)}</option>}
                        </For>
                    </select>
                </div>

                <div class={s.field}>
                    <label class={s.fieldLabel} for="pccontrol-sender-text">
                        {intl.getMessage('pccontrol_sender_text')}
                    </label>
                    <Textarea
                        id="pccontrol-sender-text"
                        rows={3}
                        resizable
                        value={text()}
                        onInput={(e) => setText(e.currentTarget.value)}
                    />
                </div>

                <Show when={error()}>
                    <div class={s.dangerBox}>{intl.getMessage('pccontrol_sender_error_required')}</div>
                </Show>

                <div class={s.rowActions}>
                    <Button
                        size="small"
                        variant="primary"
                        disabled={pcControlState.actionProcessing}
                        onClick={handleSend}
                    >
                        {intl.getMessage('pccontrol_sender_send')}
                    </Button>
                </div>
            </Show>
        </div>
    );
};
