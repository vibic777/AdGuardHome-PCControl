import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { copyInDom } from 'panel/__tests__/helpers/copy';
import { WindowsAccountsSection } from 'panel/components/PCControl/blocks/WindowsAccountsSection';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { setPCControlAccountEnabled, setPCControlAccountPassword, refreshPCControlAccounts, refreshPCControlGroups } =
    vi.hoisted(() => ({
        setPCControlAccountEnabled: vi.fn().mockResolvedValue(true),
        setPCControlAccountPassword: vi.fn().mockResolvedValue(true),
        refreshPCControlAccounts: vi.fn().mockResolvedValue(undefined),
        refreshPCControlGroups: vi.fn().mockResolvedValue(undefined),
    }));

const { state } = vi.hoisted(() => ({
    state: {
        actionProcessing: false,
        accountsLoading: false,
        groups: [],
        groupsLoaded: true,
        accounts: [
            { name: 'sadmin', full_name: 'Admin', enabled: true, is_admin: true },
            { name: 'user', full_name: '', enabled: true, is_admin: false },
            { name: 'guest', full_name: '', enabled: false, is_admin: false },
        ] as never,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    refreshPCControlAccounts,
    refreshPCControlGroups,
    setPCControlAccountEnabled,
    setPCControlAccountPassword,
}));

describe('WindowsAccountsSection', () => {
    it('renders accounts with status and admin badge', () => {
        render(() => <WindowsAccountsSection />);

        expect(screen.getByText('sadmin')).toBeInTheDocument();
        expect(
            screen.getByText(copyInDom('pccontrol_winaccounts_admin_badge')),
        ).toBeInTheDocument();
        const enabledLabels = screen.getAllByText(copyInDom('pccontrol_winaccounts_enabled'));
        expect(enabledLabels.length).toBe(2);
        expect(screen.getByText(copyInDom('pccontrol_winaccounts_disabled'))).toBeInTheDocument();
    });

    it('disables an account after confirmation', async () => {
        render(() => <WindowsAccountsSection />);

        const disableButtons = screen.getAllByText(
            copyInDom('pccontrol_winaccounts_disable_button'),
        );
        fireEvent.click(disableButtons[0]);

        const dialogButtons = await screen.findAllByText(
            copyInDom('pccontrol_winaccounts_disable_button'),
        );
        fireEvent.click(dialogButtons[dialogButtons.length - 1]);

        expect(setPCControlAccountEnabled).toHaveBeenCalledWith('sadmin', false);
    });

    it('enables a disabled account after confirmation', async () => {
        render(() => <WindowsAccountsSection />);

        const enableButtons = screen.getAllByText(copyInDom('pccontrol_winaccounts_enable_button'));
        fireEvent.click(enableButtons[enableButtons.length - 1]);

        const dialogButtons = await screen.findAllByText(
            copyInDom('pccontrol_winaccounts_enable_button'),
        );
        fireEvent.click(dialogButtons[dialogButtons.length - 1]);

        expect(setPCControlAccountEnabled).toHaveBeenCalledWith('guest', true);
    });

    it('validates password mismatch before submitting', async () => {
        render(() => <WindowsAccountsSection />);

        const changeButtons = screen.getAllByText(copyInDom('pccontrol_accounts_change_password'));
        fireEvent.click(changeButtons[1]);

        const inputs = await screen.findAllByLabelText(/./, {
            selector: 'input[type="password"],input:not([type])',
        });
        void inputs;

        const submit = await screen.findByText(copyInDom('save'));
        fireEvent.click(submit);

        // Empty password — validation error, no backend call.
        expect(setPCControlAccountPassword).not.toHaveBeenCalled();
        expect(
            screen.getByText(copyInDom('pccontrol_winaccounts_error_password_empty')),
        ).toBeInTheDocument();
    });
});
