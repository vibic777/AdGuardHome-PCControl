import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { copyInDom } from 'panel/__tests__/helpers/copy';
import { NotificationsSection } from 'panel/components/PCControl/blocks/NotificationsSection';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { mutatePCControlConfig, testPCControlNotification } = vi.hoisted(() => ({
    mutatePCControlConfig: vi.fn().mockResolvedValue(true),
    testPCControlNotification: vi.fn().mockResolvedValue(true),
}));

const { state } = vi.hoisted(() => ({
    state: {
        saving: false,
        actionProcessing: false,
        config: {
            enabled: true,
            dry_run: false,
            notifications: {
                enabled: true,
                login_template: 'Login: {{TIME}} min left',
                warning_template: 'Warning: {{TIME}} min left',
                warning_minutes: [10, 5],
            },
        } as never,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    mutatePCControlConfig,
    testPCControlNotification,
}));

describe('NotificationsSection', () => {
    beforeEach(() => {
        mutatePCControlConfig.mockClear();
        testPCControlNotification.mockClear();
    });

    it('renders the configured templates and thresholds', () => {
        render(() => <NotificationsSection />);

        expect(screen.getByDisplayValue('Login: {{TIME}} min left')).toBeInTheDocument();
        expect(screen.getByDisplayValue('Warning: {{TIME}} min left')).toBeInTheDocument();
        expect(screen.getByDisplayValue('10, 5')).toBeInTheDocument();
    });

    it('saves edited values through the config mutation', async () => {
        render(() => <NotificationsSection />);

        const minutesInput = screen.getByDisplayValue('10, 5');
        fireEvent.input(minutesInput, { target: { value: '15, 5, 1' } });

        const save = screen.getByText(copyInDom('save'));
        fireEvent.click(save);

        expect(mutatePCControlConfig).toHaveBeenCalledTimes(1);
        const mutate = mutatePCControlConfig.mock.calls[0][0] as never as (
            current: never,
        ) => { notifications: { warning_minutes: number[]; enabled: boolean } };
        const result = mutate({
            notifications: {
                enabled: true,
                login_template: 'x',
                warning_template: 'y',
                warning_minutes: [10, 5],
            },
        } as never);
        expect(result.notifications.warning_minutes).toEqual([15, 5, 1]);
        expect(result.notifications.enabled).toBe(true);
    });

    it('rejects invalid warning minutes', () => {
        render(() => <NotificationsSection />);

        const minutesInput = screen.getByDisplayValue('10, 5');
        fireEvent.input(minutesInput, { target: { value: 'abc' } });

        fireEvent.click(screen.getByText(copyInDom('save')));

        expect(mutatePCControlConfig).not.toHaveBeenCalled();
        expect(
            screen.getByText(copyInDom('pccontrol_notifications_error_minutes')),
        ).toBeInTheDocument();
    });

    it('sends a test notification', () => {
        render(() => <NotificationsSection />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_notifications_test')));

        expect(testPCControlNotification).toHaveBeenCalledTimes(1);
    });
});
