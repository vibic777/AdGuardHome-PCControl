import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { PowerTab } from 'panel/components/PCControl/blocks/PowerTab';
import { copyInDom } from 'panel/__tests__/helpers/copy';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { executePCControlPowerAction, setPCControlPowerSafety, refreshPCControl } = vi.hoisted(
    () => ({
        executePCControlPowerAction: vi.fn(),
        setPCControlPowerSafety: vi.fn(),
        refreshPCControl: vi.fn(),
    }),
);

const { state } = vi.hoisted(() => ({
    state: {
        actionProcessing: false,
        status: undefined as { power_disarmed?: boolean } | undefined,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    executePCControlPowerAction,
    setPCControlPowerSafety,
    refreshPCControl,
}));

describe('PowerTab', () => {
    it('shows the engaged latch state and offers to disarm it', () => {
        state.status = { power_disarmed: false };
        render(() => <PowerTab />);

        expect(
            screen.getByText(copyInDom('pccontrol_power_safety_state_engaged')),
        ).toBeInTheDocument();
        expect(screen.getByText(copyInDom('pccontrol_power_latch_notice'))).toBeInTheDocument();

        fireEvent.click(screen.getByText(copyInDom('pccontrol_power_safety_disarm')));
        expect(setPCControlPowerSafety).toHaveBeenCalledWith(true);
    });

    it('shows the disarmed latch state and offers to re-arm it', () => {
        state.status = { power_disarmed: true };
        render(() => <PowerTab />);

        expect(
            screen.getByText(copyInDom('pccontrol_power_safety_state_disarmed')),
        ).toBeInTheDocument();
        expect(
            screen.queryByText(copyInDom('pccontrol_power_latch_notice')),
        ).not.toBeInTheDocument();

        fireEvent.click(screen.getByText(copyInDom('pccontrol_power_safety_arm')));
        expect(setPCControlPowerSafety).toHaveBeenCalledWith(false);
    });

    it('validates the custom delay before executing', async () => {
        state.status = { power_disarmed: false };
        executePCControlPowerAction.mockClear();
        render(() => <PowerTab />);

        fireEvent.click(screen.getByLabelText(copyInDom('pccontrol_power_timeout_custom')));
        const seconds = screen.getByLabelText(copyInDom('pccontrol_power_timeout_seconds'));
        fireEvent.input(seconds, { target: { value: 'abc' } });

        fireEvent.click(screen.getByText(copyInDom('pccontrol_power_execute')));

        expect(screen.getByText(copyInDom('pccontrol_error_timeout_invalid'))).toBeInTheDocument();
        expect(executePCControlPowerAction).not.toHaveBeenCalled();
    });

    it('sends the built power action request', async () => {
        state.status = { power_disarmed: true };
        executePCControlPowerAction.mockClear();
        render(() => <PowerTab />);

        fireEvent.click(screen.getByLabelText(copyInDom('pccontrol_power_timeout_custom')));
        const seconds = screen.getByLabelText(copyInDom('pccontrol_power_timeout_seconds'));
        fireEvent.input(seconds, { target: { value: '90' } });
        fireEvent.click(screen.getByLabelText(copyInDom('pccontrol_power_force')));

        fireEvent.click(screen.getByText(copyInDom('pccontrol_power_execute')));

        expect(executePCControlPowerAction).toHaveBeenCalledWith({
            action: 'shutdown',
            force: true,
            timeout_seconds: 90,
            comment: '',
        });
    });

    it('sends an abort request from the quick cancel section', () => {
        state.status = { power_disarmed: false };
        executePCControlPowerAction.mockClear();
        render(() => <PowerTab />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_power_abort_button')));

        expect(executePCControlPowerAction).toHaveBeenCalledWith({ action: 'abort' });
    });
});
