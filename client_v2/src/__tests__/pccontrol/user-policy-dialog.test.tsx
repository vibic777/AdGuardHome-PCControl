import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { UserPolicyDialog } from 'panel/components/PCControl/blocks/UserPolicyDialog';
import { copyInDom } from 'panel/__tests__/helpers/copy';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

vi.mock('panel/stores/pccontrol', () => ({
    pcControlState: {
        actionProcessing: false,
        accounts: [],
        users: [],
        autologon: null,
    },
    savePCControlUser: vi.fn(),
    refreshPCControlAccounts: vi.fn(),
    refreshPCControlUsers: vi.fn(),
    refreshPCControlAutologon: vi.fn(),
    refreshPCControlInstalledApps: vi.fn(),
    refreshPCControlProcesses: vi.fn(),
    setPCControlAutologon: vi.fn(),
}));

describe('UserPolicyDialog', () => {
    it('requires a Windows username before saving', () => {
        render(() => <UserPolicyDialog onClose={() => {}} />);

        expect(screen.getByText(copyInDom('pccontrol_user_add_title'))).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('config-dialog-save'));

        expect(
            screen.getByText(copyInDom('pccontrol_error_username_required')),
        ).toBeInTheDocument();
    });

    it('prefills an existing policy for editing', () => {
        render(() => (
            <UserPolicyDialog
                policy={{
                    id: 'child',
                    username: 'CHILDPC\\user',
                    enabled: true,
                    login_limit: { count: 2, period: 'week' },
                    shutdown: { enabled: true, minutes: 45, comment: 'Time is almost up' },
                    exhausted_action: 'logoff',
                    exhausted_grace_minutes: 3,
                }}
                onClose={() => {}}
            />
        ));

        expect(screen.getByText(copyInDom('pccontrol_user_edit_title'))).toBeInTheDocument();
        expect(screen.getByLabelText(copyInDom('pccontrol_user_username'))).toHaveValue(
            'CHILDPC\\user',
        );
        expect(screen.getByLabelText(copyInDom('pccontrol_shutdown_minutes'))).toHaveValue(45);
    });
});
