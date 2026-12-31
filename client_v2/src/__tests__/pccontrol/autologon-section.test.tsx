import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { copyInDom } from 'panel/__tests__/helpers/copy';
import { AutologonSection } from 'panel/components/PCControl/blocks/AutologonSection';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { setPCControlAutologon, refreshPCControlAutologon, refreshPCControlAccounts } = vi.hoisted(
    () => ({
        setPCControlAutologon: vi.fn().mockResolvedValue(true),
        refreshPCControlAutologon: vi.fn().mockResolvedValue(undefined),
        refreshPCControlAccounts: vi.fn().mockResolvedValue(undefined),
    }),
);

const { state } = vi.hoisted(() => ({
    state: {
        actionProcessing: false,
        autologonLoading: false,
        autologon: {
            enabled: true,
            username: 'user',
            domain: 'CHILDPC',
            password_set: true,
        } as never,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    refreshPCControlAccounts,
    refreshPCControlAutologon,
    setPCControlAutologon,
}));

describe('AutologonSection', () => {
    it('renders the current configuration without exposing the password', () => {
        render(() => <AutologonSection />);

        expect(screen.getByText(copyInDom('pccontrol_autologon_enabled'))).toBeInTheDocument();
        expect(screen.getByText(/CHILDPC/)).toBeInTheDocument();
        expect(screen.queryByText(/password/i)).not.toBeInTheDocument();
    });

    it('opens the setup dialog and submits username plus password', async () => {
        render(() => <AutologonSection />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_autologon_change')));

        const userInput = await screen.findByLabelText(
            new RegExp(copyInDom('pccontrol_autologon_username')),
        );
        fireEvent.input(userInput, { target: { value: 'CHILDPC\\user' } });

        const submit = screen.getByText(copyInDom('pccontrol_autologon_enable_button'));
        fireEvent.click(submit);

        // Password missing — validation error, no call.
        expect(setPCControlAutologon).not.toHaveBeenCalled();
    });

    it('rejects mismatched password confirmation', async () => {
        render(() => <AutologonSection />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_autologon_change')));

        const userInput = await screen.findByLabelText(
            new RegExp(copyInDom('pccontrol_autologon_username')),
        );
        fireEvent.input(userInput, { target: { value: 'user' } });

        const passwordInput = await screen.findByLabelText(
            new RegExp(`${copyInDom('pccontrol_autologon_password')}$`),
        );
        fireEvent.change(passwordInput, { target: { value: 'secret1' } });

        const confirmInput = await screen.findByLabelText(
            new RegExp(copyInDom('pccontrol_autologon_password_confirm')),
        );
        fireEvent.change(confirmInput, { target: { value: 'secret2' } });

        fireEvent.click(screen.getByText(copyInDom('pccontrol_autologon_enable_button')));

        expect(setPCControlAutologon).not.toHaveBeenCalled();
        expect(
            screen.getByText(copyInDom('pccontrol_autologon_error_mismatch')),
        ).toBeInTheDocument();
    });

    it('submits username plus confirmed password', async () => {
        render(() => <AutologonSection />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_autologon_change')));

        const userInput = await screen.findByLabelText(
            new RegExp(copyInDom('pccontrol_autologon_username')),
        );
        fireEvent.input(userInput, { target: { value: 'user' } });

        const passwordInput = await screen.findByLabelText(
            new RegExp(`${copyInDom('pccontrol_autologon_password')}$`),
        );
        fireEvent.change(passwordInput, { target: { value: 'secret1' } });

        const confirmInput = await screen.findByLabelText(
            new RegExp(copyInDom('pccontrol_autologon_password_confirm')),
        );
        fireEvent.change(confirmInput, { target: { value: 'secret1' } });

        fireEvent.click(screen.getByText(copyInDom('pccontrol_autologon_enable_button')));

        expect(setPCControlAutologon).toHaveBeenCalledWith(true, 'user', 'secret1');
    });

    it('disables autologon after confirmation', async () => {
        render(() => <AutologonSection />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_autologon_disable')));
        const confirm = await screen.findAllByText(copyInDom('pccontrol_autologon_disable'));
        fireEvent.click(confirm[confirm.length - 1]);

        expect(setPCControlAutologon).toHaveBeenCalledWith(false, '', '');
    });
});
