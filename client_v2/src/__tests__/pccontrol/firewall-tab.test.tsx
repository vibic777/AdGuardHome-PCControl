import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';

import { FirewallTab } from 'panel/components/PCControl/blocks/FirewallTab';
import { copyInDom } from 'panel/__tests__/helpers/copy';

vi.mock('panel/common/intl', async () =>
    (await import('panel/__tests__/helpers/copy')).createIntlMock(),
);

const { refreshPCControlFirewall } = vi.hoisted(() => ({
    refreshPCControlFirewall: vi.fn(),
}));

const { state } = vi.hoisted(() => ({
    state: {
        firewallLoading: false,
        firewall: {
            collected_at: '2026-12-27T10:00:00Z',
            rules: [
                {
                    name: 'Core Networking DNS (UDP-Out)',
                    direction: 'out',
                    action: 'allow',
                    enabled: true,
                    protocol: 'UDP',
                    local_ports: '',
                    program: '',
                    profiles: '',
                },
                {
                    name: 'Game Block Rule',
                    direction: 'in',
                    action: 'block',
                    enabled: false,
                    protocol: 'TCP',
                    local_ports: '27015',
                    program: 'C:\\Games\\game.exe',
                    profiles: 'Private',
                },
                {
                    name: 'UWP Package Rule',
                    grouping: 'UWP Package Rule',
                    direction: 'out',
                    action: 'allow',
                    enabled: true,
                    protocol: 'TCP',
                    local_ports: '',
                    program: '',
                    profiles: '',
                },
            ],
        } as never,
    },
}));

vi.mock('panel/stores/pccontrol', () => ({
    get pcControlState() {
        return state;
    },
    refreshPCControlFirewall,
}));

describe('FirewallTab', () => {
    it('renders rules from the inventory snapshot', () => {
        render(() => <FirewallTab />);

        expect(screen.getByText('Core Networking DNS (UDP-Out)')).toBeInTheDocument();
        expect(screen.getByText('Game Block Rule')).toBeInTheDocument();
    });

    it('filters rules by text across name and program', () => {
        render(() => <FirewallTab />);

        const input = document.querySelector('#pccontrol-firewall-filter') as HTMLInputElement;
        fireEvent.input(input, { target: { value: 'game.exe' } });

        expect(screen.queryByText('Core Networking DNS (UDP-Out)')).not.toBeInTheDocument();
        expect(screen.getByText('Game Block Rule')).toBeInTheDocument();
    });

    it('filters rules by direction', () => {
        render(() => <FirewallTab />);

        const select = document.querySelector('#pccontrol-firewall-direction') as HTMLSelectElement;
        fireEvent.change(select, { target: { value: 'in' } });

        expect(screen.queryByText('Core Networking DNS (UDP-Out)')).not.toBeInTheDocument();
        expect(screen.getByText('Game Block Rule')).toBeInTheDocument();
    });

    it('renders the grouping once when it duplicates the rule name', () => {
        render(() => <FirewallTab />);

        expect(screen.getAllByText('UWP Package Rule')).toHaveLength(1);
    });

    it('forces a refresh with the refresh parameter', () => {
        render(() => <FirewallTab />);

        fireEvent.click(screen.getByText(copyInDom('pccontrol_firewall_refresh')));
        expect(refreshPCControlFirewall).toHaveBeenCalledWith(true);
    });
});
