import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { ApplicationPolicyDialog } from 'panel/components/PCControl/blocks/ApplicationPolicyDialog';
import { copyInDom } from 'panel/__tests__/helpers/copy';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const mocks = vi.hoisted(() => ({
    refreshPCControlInstalledApps: vi.fn(),
    refreshPCControlProcesses: vi.fn(),
}));

vi.mock('panel/stores/pccontrol', () => ({
    pcControlState: {
        users: [
            {
                policy: {
                    id: 'child',
                    username: 'CHILDPC\\user',
                },
            },
        ],
        installedApplications: [
            {
                name: 'Test Game',
                exe_path: 'C:\\Games\\Game.exe',
                match: 'Game.exe',
                source: 'registry',
            },
        ],
        installedApplicationsLoaded: true,
        installedApplicationsLoading: false,
        processes: [
            {
                pid: 123,
                name: 'running-tool.exe',
                path: 'C:\\Tools\\running-tool.exe',
                session_id: 7,
            },
        ],
    },
    refreshPCControlInstalledApps: mocks.refreshPCControlInstalledApps,
    refreshPCControlProcesses: mocks.refreshPCControlProcesses,
}));

describe('ApplicationPolicyDialog', () => {
    it('fills display name and executable match from the installed applications picker', () => {
        render(() => (
            <ApplicationPolicyDialog
                processing={false}
                onSave={vi.fn().mockResolvedValue(true)}
                onClose={() => {}}
            />
        ));

        expect(mocks.refreshPCControlInstalledApps).toHaveBeenCalled();

        fireEvent.change(screen.getByLabelText(copyInDom('pccontrol_app_picker')), {
            target: { value: 'game.exe' },
        });

        expect(screen.getByLabelText(copyInDom('pccontrol_app_display_name'))).toHaveValue(
            'Test Game',
        );
        expect(screen.getByLabelText(copyInDom('pccontrol_app_match'))).toHaveValue('Game.exe');
    });

    it('keeps running processes selectable when they are not in installed inventory', () => {
        render(() => (
            <ApplicationPolicyDialog
                processing={false}
                onSave={vi.fn().mockResolvedValue(true)}
                onClose={() => {}}
            />
        ));

        fireEvent.change(screen.getByLabelText(copyInDom('pccontrol_app_picker')), {
            target: { value: 'running-tool.exe' },
        });

        expect(screen.getByLabelText(copyInDom('pccontrol_app_display_name'))).toHaveValue(
            'running-tool.exe',
        );
        expect(screen.getByLabelText(copyInDom('pccontrol_app_match'))).toHaveValue(
            'running-tool.exe',
        );
    });
});
