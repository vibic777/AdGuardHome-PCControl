import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { AccountsTab } from 'panel/components/PCControl/blocks/AccountsTab';
import { copyInDom } from 'panel/__tests__/helpers/copy';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { refreshWebUsers, updateWebUserPassword } = vi.hoisted(() => ({
    refreshWebUsers: vi.fn(),
    updateWebUserPassword: vi.fn(),
}));

const { state } = vi.hoisted(() => ({
    state: {
        actionProcessing: false,
        webUsersLoading: false,
        webUsers: [
            { name: 'sadmin', windows_backed: true, effective: true },
            { name: 'legacy-only', windows_backed: false, effective: false },
        ],
        webUsersWindowsAuth: {
            enabled: true,
            admin_only: true,
            allow_fallback: true,
        } as never,
        accountsLoading: false,
        accounts: [] as never,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    refreshWebUsers,
    updateWebUserPassword,
    refreshPCControlAutologon: vi.fn(),
    setPCControlAutologon: vi.fn(),
    refreshPCControlAccounts: vi.fn(),
    refreshPCControlGroups: vi.fn(),
    setPCControlOneShotAutologon: vi.fn(),
    setPCControlAccountEnabled: vi.fn(),
    setPCControlAccountPassword: vi.fn(),
}));

describe('AccountsTab', () => {
    it('lists legacy users with their effective status', () => {
        render(() => <AccountsTab />);

        expect(screen.getByText('sadmin')).toBeInTheDocument();
        expect(screen.getByText('legacy-only')).toBeInTheDocument();
        expect(
            screen.getByText(copyInDom('pccontrol_accounts_status_fallback')),
        ).toBeInTheDocument();
        expect(
            screen.getByText(copyInDom('pccontrol_accounts_status_inert_not_admin')),
        ).toBeInTheDocument();
    });

    it('shows the windows auth state cards', () => {
        render(() => <AccountsTab />);

        expect(
            screen.getAllByText(copyInDom('pccontrol_accounts_windows_auth')).length,
        ).toBeGreaterThan(0);
        expect(
            screen.getAllByText(copyInDom('pccontrol_accounts_admin_only')).length,
        ).toBeGreaterThan(0);
        expect(
            screen.getAllByText(copyInDom('pccontrol_accounts_allow_fallback')).length,
        ).toBeGreaterThan(0);
    });

    it('rejects mismatched passwords before calling the store', async () => {
        render(() => <AccountsTab />);

        fireEvent.click(screen.getAllByText(copyInDom('pccontrol_accounts_change_password'))[0]);

        const password = document.querySelector('#pccontrol-user-password') as HTMLInputElement;
        const confirm = document.querySelector(
            '#pccontrol-user-password-confirm',
        ) as HTMLInputElement;
        fireEvent.input(password, { target: { value: 'long-enough-password' } });
        fireEvent.input(confirm, { target: { value: 'different-password' } });

        const dialog = document.querySelector('form');
        if (dialog) {
            fireEvent.submit(dialog);
        }

        expect(updateWebUserPassword).not.toHaveBeenCalled();
    });

    it('rejects short passwords before calling the store', async () => {
        render(() => <AccountsTab />);

        fireEvent.click(screen.getAllByText(copyInDom('pccontrol_accounts_change_password'))[0]);

        const password = document.querySelector('#pccontrol-user-password') as HTMLInputElement;
        fireEvent.input(password, { target: { value: 'short' } });

        const dialog = document.querySelector('form');
        if (dialog) {
            fireEvent.submit(dialog);
        }

        expect(updateWebUserPassword).not.toHaveBeenCalled();
    });
});
