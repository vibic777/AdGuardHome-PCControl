import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { copyInDom } from 'panel/__tests__/helpers/copy';
import { UsersTab } from 'panel/components/PCControl/blocks/UsersTab';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { grantPCControlTime } = vi.hoisted(() => ({
    grantPCControlTime: vi.fn().mockResolvedValue(true),
}));

const { state } = vi.hoisted(() => ({
    state: {
        actionProcessing: false,
        users: [
            {
                policy: {
                    id: 'child',
                    username: 'CHILDPC\\user',
                    enabled: true,
                    blocked: false,
                    daily_minutes: 120,
                    login_limit: { count: 0, period: 'day' },
                    shutdown: { enabled: false, minutes: 0, comment: '' },
                    exhausted_action: 'lock',
                    exhausted_grace_minutes: 5,
                },
                login_count: 0,
                login_remaining: -1,
                active_sessions: [3],
                budget_used_seconds: 45 * 60,
                budget_total_minutes: 120,
                budget_bonus_minutes: 0,
                budget_remaining_seconds: 75 * 60,
            },
            {
                policy: {
                    id: 'nobudget',
                    username: 'CHILDPC\\other',
                    enabled: true,
                    blocked: false,
                    daily_minutes: 0,
                    login_limit: { count: 0, period: 'day' },
                    shutdown: { enabled: false, minutes: 0, comment: '' },
                    exhausted_action: 'none',
                    exhausted_grace_minutes: 5,
                },
                login_count: 0,
                login_remaining: -1,
                active_sessions: [],
                budget_used_seconds: 0,
                budget_total_minutes: 0,
                budget_bonus_minutes: 0,
                budget_remaining_seconds: -1,
            },
        ] as never,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    cancelPCControlTimer: vi.fn(),
    deletePCControlUser: vi.fn(),
    resetPCControlCounter: vi.fn(),
    resetPCControlTimer: vi.fn(),
    setPCControlUserBlocked: vi.fn(),
    startPCControlTimer: vi.fn(),
    savePCControlUser: vi.fn(),
    grantPCControlTime,
    refreshPCControlUsers: vi.fn(),
    refreshPCControlAutologon: vi.fn(),
}));

describe('UsersTab time budget', () => {
    it('renders the budget column with remaining time', () => {
        render(() => <UsersTab />);

        const line = `${copyInDom('pccontrol_time_minutes_short', { count: 45 })} / ${copyInDom('pccontrol_time_hours_short', { count: 2 })}`;
        expect(screen.getByText(line)).toBeInTheDocument();

        const time = copyInDom('pccontrol_time_hours_minutes_short', { hours: 1, minutes: 15 });
        expect(
            screen.getByText(copyInDom('pccontrol_budget_remaining', { time })),
        ).toBeInTheDocument();
    });

    it('shows a dash for users without a budget', () => {
        render(() => <UsersTab />);

        const rows = screen.getAllByText('—');
        expect(rows.length).toBeGreaterThan(0);
    });

    it('opens the grant dialog with presets and grants minutes', async () => {
        render(() => <UsersTab />);

        const grantButtons = screen.getAllByText(copyInDom('pccontrol_grant_short'));
        expect(grantButtons[0]).not.toBeDisabled();

        fireEvent.click(grantButtons[0]);

        const preset = await screen.findByText(
            `+${copyInDom('pccontrol_time_hours_short', { count: 1 })}`,
        );
        fireEvent.click(preset);

        const submit = screen.getByText(copyInDom('pccontrol_grant_button'));
        fireEvent.click(submit);

        expect(grantPCControlTime).toHaveBeenCalledWith('child', 60);
    });

    it('disables the grant button when no budget is configured', () => {
        render(() => <UsersTab />);

        const grantButtons = screen.getAllByText(copyInDom('pccontrol_grant_short'));
        expect(grantButtons[1]).toBeDisabled();
    });
});
