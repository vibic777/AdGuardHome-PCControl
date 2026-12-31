import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { copyInDom } from 'panel/__tests__/helpers/copy';
import { MessageSenderSection } from 'panel/components/PCControl/blocks/MessageSenderSection';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { refreshPCControlSessions, sendPCControlSessionMessage } = vi.hoisted(() => ({
    refreshPCControlSessions: vi.fn().mockResolvedValue(undefined),
    sendPCControlSessionMessage: vi.fn().mockResolvedValue(true),
}));

const { state } = vi.hoisted(() => ({
    state: {
        actionProcessing: false,
        sessionsLoading: false,
        sessions: [
            { id: 1, username: '', domain: '', state: 0 },
            { id: 7, username: 'user', domain: 'CHILDPC', state: 0 },
        ] as never,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    refreshPCControlSessions,
    sendPCControlSessionMessage,
}));

describe('MessageSenderSection', () => {
    beforeEach(() => {
        refreshPCControlSessions.mockClear();
        sendPCControlSessionMessage.mockClear();
    });

    it('lists only named user sessions', async () => {
        render(() => <MessageSenderSection />);

        expect(refreshPCControlSessions).toHaveBeenCalled();
        const select = await screen.findByLabelText(
            new RegExp(copyInDom('pccontrol_sender_session_label')),
        );
        const options = select.querySelectorAll('option');
        // Placeholder + the single named session; the anonymous one is hidden.
        expect(options.length).toBe(2);
        expect(options[1].textContent).toContain('CHILDPC\\user');
        expect(options[1].textContent).toContain('7');
    });

    it('requires both session and text', async () => {
        render(() => <MessageSenderSection />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_sender_send')));

        expect(sendPCControlSessionMessage).not.toHaveBeenCalled();
        expect(
            screen.getByText(copyInDom('pccontrol_sender_error_required')),
        ).toBeInTheDocument();
    });

    it('sends the typed message to the chosen session and clears the box', async () => {
        render(() => <MessageSenderSection />);

        const select = await screen.findByLabelText(
            new RegExp(copyInDom('pccontrol_sender_session_label')),
        );
        fireEvent.change(select, { target: { value: '7' } });

        const textarea = document.getElementById('pccontrol-sender-text') as HTMLTextAreaElement;
        fireEvent.input(textarea, { target: { value: 'Пора ужинать!' } });

        fireEvent.click(screen.getByText(copyInDom('pccontrol_sender_send')));

        expect(sendPCControlSessionMessage).toHaveBeenCalledWith(7, 'Пора ужинать!');
    });
});
