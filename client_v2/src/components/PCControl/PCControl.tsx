import { For, Show, onCleanup, onMount } from 'solid-js';
import cn from 'clsx';

import intl from 'panel/common/intl';
import { PageLoader } from 'panel/common/ui/Loader';
import { Tabs } from 'panel/common/ui/Tabs';
import theme from 'panel/lib/theme';
import { pcControlState, refreshPCControl, refreshPCControlOverview } from 'panel/stores/pccontrol';

import { AccountsTab } from './blocks/AccountsTab';
import { AuditTab } from './blocks/AuditTab';
import { FirewallTab } from './blocks/FirewallTab';
import { ApplicationsTab } from './blocks/ApplicationsTab';
import { NetworkTab } from './blocks/NetworkTab';
import { OverviewTab } from './blocks/OverviewTab';
import { PowerTab } from './blocks/PowerTab';
import { UsersTab } from './blocks/UsersTab';
import { fontSizeChoices, layoutModeChoices, useWideLayout } from './layoutMode';
import s from './styles.module.pcss';

export const PCControl = () => {
    const layout = useWideLayout();

    onMount(() => {
        refreshPCControl();
        const refreshInterval = window.setInterval(() => {
            if (!document.hidden) {
                refreshPCControlOverview();
            }
        }, 300_000);
        onCleanup(() => window.clearInterval(refreshInterval));
    });

    return (
        <div class={theme.layout.container}>
            <div
                class={cn(theme.layout.containerIn, {
                    [theme.layout.containerIn_one_col]: !layout.wide(),
                })}
                style={{ zoom: layout.fontScale() }}
            >
                <div class={s.header}>
                    <div>
                        <h1 class={cn(theme.layout.title, theme.title.h4, theme.title.h3_tablet)}>
                            {intl.getMessage('pccontrol_title')}
                        </h1>
                        <div class={s.description}>{intl.getMessage('pccontrol_description')}</div>
                        <Show when={pcControlState.status?.version}>
                            <div class={s.versionBadge}>
                                <span>{intl.getMessage('pccontrol_status_version')}:</span>{' '}
                                <strong>{pcControlState.status?.version}</strong>
                            </div>
                        </Show>
                    </div>
                    <div class={s.viewSwitches}>
                        <div
                            class={s.layoutSwitch}
                            role="group"
                            aria-label={intl.getMessage('pccontrol_layout_mode')}
                            title={intl.getMessage('pccontrol_layout_mode')}
                        >
                            <For each={layoutModeChoices}>
                                {(mode) => (
                                    <button
                                        type="button"
                                        class={cn(s.layoutSwitchBtn, {
                                            [s.layoutSwitchBtnActive]: layout.choice() === mode,
                                        })}
                                        onClick={() => layout.select(mode)}
                                    >
                                        {intl.getMessage(`pccontrol_layout_${mode}`)}
                                    </button>
                                )}
                            </For>
                        </div>
                        <div
                            class={s.layoutSwitch}
                            role="group"
                            aria-label={intl.getMessage('pccontrol_font_size')}
                            title={intl.getMessage('pccontrol_font_size')}
                        >
                            <For each={fontSizeChoices}>
                                {(mode) => (
                                    <button
                                        type="button"
                                        class={cn(s.layoutSwitchBtn, {
                                            [s.layoutSwitchBtnActive]: layout.fontSize() === mode,
                                        })}
                                        onClick={() => layout.selectFontSize(mode)}
                                    >
                                        {intl.getMessage(`pccontrol_font_size_${mode}`)}
                                    </button>
                                )}
                            </For>
                        </div>
                    </div>
                </div>

                <Show when={pcControlState.initialized} fallback={<PageLoader />}>
                    <Tabs
                        variant="filled"
                        fullWidth={layout.wide()}
                        class={s.tabs}
                        contentClass={s.tabContent}
                        tabs={[
                            {
                                id: 'overview',
                                label: intl.getMessage('pccontrol_tab_overview'),
                                content: () => <OverviewTab />,
                            },
                            {
                                id: 'users',
                                label: intl.getMessage('pccontrol_tab_users'),
                                content: () => <UsersTab />,
                            },
                            {
                                id: 'applications',
                                label: intl.getMessage('pccontrol_tab_applications'),
                                content: () => <ApplicationsTab />,
                            },
                            {
                                id: 'network',
                                label: intl.getMessage('pccontrol_tab_network'),
                                content: () => <NetworkTab />,
                            },
                            {
                                id: 'firewall',
                                label: intl.getMessage('pccontrol_tab_firewall'),
                                content: () => <FirewallTab />,
                            },
                            {
                                id: 'power',
                                label: intl.getMessage('pccontrol_tab_power'),
                                content: () => <PowerTab />,
                            },
                            {
                                id: 'accounts',
                                label: intl.getMessage('pccontrol_tab_accounts'),
                                content: () => <AccountsTab />,
                            },
                            {
                                id: 'audit',
                                label: intl.getMessage('pccontrol_tab_audit'),
                                content: () => <AuditTab />,
                            },
                        ]}
                    />
                </Show>
            </div>
        </div>
    );
};
