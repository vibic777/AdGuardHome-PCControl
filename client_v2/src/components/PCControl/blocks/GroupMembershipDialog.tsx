import { For, Show, createMemo, createSignal, onMount } from 'solid-js';

import intl from 'panel/common/intl';
import { Button } from 'panel/common/ui/Button';
import { ConfirmDialog } from 'panel/common/ui/ConfirmDialog';
import { ConfigDialog } from 'panel/common/ui/ConfigDialog';
import type { PCControlLocalAccount, PCControlLocalGroup } from 'panel/api/model';
import {
    pcControlState,
    refreshPCControlGroups,
    setPCControlAccountGroupMember,
} from 'panel/stores/pccontrol';

import s from '../styles.module.pcss';

type Props = {
    account: PCControlLocalAccount;
    onClose: () => void;
};

export const GroupMembershipDialog = (props: Props) => {
    const [pendingGroup, setPendingGroup] = createSignal<PCControlLocalGroup>();
    const [pendingAdd, setPendingAdd] = createSignal(false);
    const accountName = () => props.account.name || '';
    const isMember = (group: PCControlLocalGroup) => {
        const target = accountName().trim().toLowerCase();
        return (group.members || []).some((member) => {
            const name = (member.name || '').trim().toLowerCase();
            return name === target || name.split(/[\\/]/).at(-1) === target;
        });
    };
    const orderedGroups = createMemo(() =>
        [...pcControlState.groups].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    );

    onMount(() => {
        if (!pcControlState.groupsLoaded) void refreshPCControlGroups();
    });

    const submitMembership = async () => {
        const group = pendingGroup();
        if (!group?.name) return;
        const ok = await setPCControlAccountGroupMember(accountName(), group.name, pendingAdd());
        if (ok) setPendingGroup(undefined);
    };

    return (
        <>
            <ConfigDialog
                open
                title={intl.getMessage('pccontrol_winaccounts_groups_title', {
                    name: accountName(),
                })}
                onClose={props.onClose}
                onSubmit={() => {}}
                hideSubmit
                processing={pcControlState.actionProcessing}
            >
                <div class={s.dialogForm}>
                    <div class={`${s.field} ${s.fieldWide} ${s.hintBox}`}>
                        {intl.getMessage('pccontrol_winaccounts_groups_hint')}
                    </div>
                    <Show when={pcControlState.groupsLoading}>
                        <div class={`${s.field} ${s.fieldWide} ${s.muted}`}>
                            {intl.getMessage('pccontrol_winaccounts_groups_loading')}
                        </div>
                    </Show>
                    <Show when={!pcControlState.groupsLoading && orderedGroups().length === 0}>
                        <div class={`${s.field} ${s.fieldWide} ${s.muted}`}>
                            {intl.getMessage('pccontrol_winaccounts_groups_empty')}
                        </div>
                    </Show>
                    <For each={orderedGroups()}>
                        {(group) => (
                            <div class={`${s.field} ${s.fieldWide} ${s.statusCard}`}>
                                <div class={s.sectionHeader}>
                                    <div>
                                        <div class={s.fieldLabel}>{group.name}</div>
                                        <Show when={group.description}>
                                            <div class={s.muted}>{group.description}</div>
                                        </Show>
                                    </div>
                                    <Button
                                        size="very-small"
                                        variant={isMember(group) ? 'warning' : 'secondary'}
                                        disabled={
                                            pcControlState.actionProcessing || !!group.members_error
                                        }
                                        onClick={() => {
                                            setPendingAdd(!isMember(group));
                                            setPendingGroup(group);
                                        }}
                                    >
                                        {intl.getMessage(
                                            isMember(group)
                                                ? 'pccontrol_winaccounts_group_remove'
                                                : 'pccontrol_winaccounts_group_add',
                                        )}
                                    </Button>
                                </div>
                                <div class={s.fieldHint}>
                                    {intl.getMessage('pccontrol_winaccounts_group_members')}
                                </div>
                                <Show when={group.members_error}>
                                    <div class={s.warningBox}>{group.members_error}</div>
                                </Show>
                                <Show when={!group.members_error}>
                                    <div class={s.muted}>
                                        {(group.members || [])
                                            .map((member) => member.name)
                                            .filter(Boolean)
                                            .join(', ') ||
                                            intl.getMessage(
                                                'pccontrol_winaccounts_group_no_members',
                                            )}
                                    </div>
                                </Show>
                            </div>
                        )}
                    </For>
                </div>
            </ConfigDialog>

            <Show when={pendingGroup()}>
                {(group) => (
                    <ConfirmDialog
                        title={intl.getMessage('pccontrol_winaccounts_group_confirm_title')}
                        text={intl.getMessage(
                            pendingAdd()
                                ? 'pccontrol_winaccounts_group_add_confirm'
                                : 'pccontrol_winaccounts_group_remove_confirm',
                            { account: accountName(), group: group().name || '' },
                        )}
                        buttonText={intl.getMessage(
                            pendingAdd()
                                ? 'pccontrol_winaccounts_group_add'
                                : 'pccontrol_winaccounts_group_remove',
                        )}
                        cancelText={intl.getMessage('cancel')}
                        buttonVariant={pendingAdd() ? 'primary' : 'warning'}
                        onClose={() => setPendingGroup(undefined)}
                        onConfirm={() => void submitMembership()}
                    />
                )}
            </Show>
        </>
    );
};
