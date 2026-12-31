import { For, Show, createMemo, createSignal, onMount, untrack } from 'solid-js';

import { Input } from 'panel/common/controls/Input';
import { Button } from 'panel/common/ui/Button';
import intl from 'panel/common/intl';
import type {
    PCControlAutologonSchedule,
    PCControlScheduleApplicationGroup,
} from 'panel/api/model';
import {
    pcControlState,
    refreshPCControlInstalledApps,
    refreshPCControlProcesses,
} from 'panel/stores/pccontrol';

import { executableNameFromPath, isNoisyProcessName, parseListInput } from '../helpers';
import s from '../styles.module.pcss';

type ApplicationOption = {
    key: string;
    name: string;
    match: string;
};

type Props = {
    profile: PCControlAutologonSchedule;
    onPatch: (patch: Partial<PCControlAutologonSchedule>) => void;
    onWindowChange: (index: number, field: 'start' | 'end', value: string) => void;
    onGroupChange: (index: number, patch: Partial<PCControlScheduleApplicationGroup>) => void;
    onDelete: () => void;
};

const weekdayChoices = [
    { value: 0, label: () => intl.getMessage('sunday') },
    { value: 1, label: () => intl.getMessage('monday') },
    { value: 2, label: () => intl.getMessage('tuesday') },
    { value: 3, label: () => intl.getMessage('wednesday') },
    { value: 4, label: () => intl.getMessage('thursday') },
    { value: 5, label: () => intl.getMessage('friday') },
    { value: 6, label: () => intl.getMessage('saturday') },
];

export const ScheduleProfileEditor = (props: Props) => {
    const [dateDraft, setDateDraft] = createSignal('');
    const [dateListDraft, setDateListDraft] = createSignal(
        untrack(() => (props.profile.dates || []).join(', ')),
    );
    const [weekdayDraft, setWeekdayDraft] = createSignal(
        untrack(() => (props.profile.weekdays || []).join(',')),
    );
    const [windowDraft, setWindowDraft] = createSignal(
        untrack(() => (props.profile.windows || [])
            .map((item) => `${item.start}-${item.end}`).join('; ')),
    );
    const [appFilter, setAppFilter] = createSignal('');
    const [manualApps, setManualApps] = createSignal<Record<string, string>>({});

    onMount(() => {
        void refreshPCControlInstalledApps();
        void refreshPCControlProcesses();
    });

    const applicationOptions = createMemo(() => {
        const options = new Map<string, ApplicationOption>();
        for (const app of pcControlState.installedApplications) {
            const match = (app.match || executableNameFromPath(app.exe_path)).trim();
            if (match && !isNoisyProcessName(match)) {
                const key = match.toLowerCase();
                options.set(key, { key, match, name: app.name || match });
            }
        }
        for (const process of pcControlState.processes) {
            const match = (executableNameFromPath(process.path) || process.name || '').trim();
            if (match && !isNoisyProcessName(match)) {
                const key = match.toLowerCase();
                if (!options.has(key)) options.set(key, { key, match, name: match });
            }
        }
        return [...options.values()].sort((left, right) => left.name.localeCompare(right.name));
    });

    const visibleApplicationOptions = createMemo(() => {
        const needle = appFilter().trim().toLowerCase();
        return applicationOptions().filter((option) =>
            !needle || `${option.name} ${option.match}`.toLowerCase().includes(needle),
        );
    });

    const updateDays = (weekday: number, checked: boolean) => {
        const current = props.profile.weekdays || [];
        const weekdays = checked
            ? [...new Set([...current, weekday])].sort((a, b) => a - b)
            : current.filter((value) => value !== weekday);
        setWeekdayDraft(weekdays.join(','));
        props.onPatch({ weekdays });
    };

    const applyWeekdayDraft = () => {
        const weekdays = [...new Set(parseListInput(weekdayDraft())
            .map(Number).filter((value) => Number.isInteger(value) && value >= 0 && value <= 6))]
            .sort((a, b) => a - b);
        setWeekdayDraft(weekdays.join(','));
        props.onPatch({ weekdays });
    };

    const applyDateDraft = () => {
        const dates = [...new Set(parseListInput(dateListDraft())
            .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)))].sort();
        setDateListDraft(dates.join(', '));
        props.onPatch({ dates });
    };

    const applyWindowDraft = () => {
        const windows = windowDraft().split(/[;,]+/).map((part) => {
            const match = part.trim().match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
            return match ? { start: match[1], end: match[2] } : null;
        }).filter((window): window is { start: string; end: string } => window !== null);
        setWindowDraft(windows.map((item) => `${item.start}-${item.end}`).join('; '));
        props.onPatch({ windows });
    };

    const addDate = () => {
        const date = dateDraft().trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
        const dates = props.profile.dates || [];
        if (!dates.includes(date)) {
            const next = [...dates, date].sort();
            setDateListDraft(next.join(', '));
            props.onPatch({ dates: next });
        }
        setDateDraft('');
    };

    const updateGroupApps = (index: number, add: string[]) => {
        const group = props.profile.application_groups?.[index];
        if (!group) return;
        const apps = group.applications || [];
        props.onGroupChange(index, {
            applications: [...apps, ...add.filter((match) =>
                !apps.some((existing) => existing.toLowerCase() === match.toLowerCase()),
            )],
        });
    };

    const addGroup = () => {
        const groups = props.profile.application_groups || [];
        props.onPatch({
            application_groups: [
                ...groups,
                {
                    id: `group-${Date.now()}`,
                    name: intl.getMessage('pccontrol_schedule_new_group'),
                    enabled: true,
                    daily_minutes: 60,
                    applications: [],
                },
            ],
        });
    };

    return (
        <section class={`${s.fieldWide} ${s.section}`}>
            <div class={s.sectionHeader}>
                <strong>{props.profile.name || intl.getMessage('pccontrol_schedule_new_name')}</strong>
                <Button size="very-small" variant="secondary-danger" onClick={props.onDelete}>
                    {intl.getMessage('pccontrol_delete')}
                </Button>
            </div>
            <div class={s.dialogForm}>
                <label class={s.field}>
                    <span class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_name')}</span>
                    <Input value={props.profile.name || ''} onInput={(e) => props.onPatch({ name: e.currentTarget.value })} />
                </label>
                <label class={s.field}>
                    <span class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_priority')}</span>
                    <Input
                        type="number"
                        min="1"
                        value={props.profile.priority || 1}
                        onInput={(e) => props.onPatch({ priority: Math.max(1, Number(e.currentTarget.value) || 1) })}
                    />
                </label>
                <label class={s.checkboxRow}>
                    <input
                        type="checkbox"
                        checked={props.profile.enabled !== false}
                        onChange={(e) => props.onPatch({ enabled: e.currentTarget.checked })}
                    />
                    {intl.getMessage('pccontrol_policy_enabled')}
                </label>
                <label class={s.checkboxRow}>
                    <input
                        type="checkbox"
                        checked={!!props.profile.highest_priority}
                        onChange={(e) => props.onPatch({ highest_priority: e.currentTarget.checked })}
                    />
                    {intl.getMessage('pccontrol_schedule_highest')}
                </label>

                <div class={s.fieldWide}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_weekdays')}</div>
                    <div class={s.weekdayGrid}>
                        <For each={weekdayChoices}>
                            {(day) => (
                                <label class={s.weekdayItem}>
                                    <input
                                        type="checkbox"
                                        checked={(props.profile.weekdays || []).includes(day.value)}
                                        onChange={(e) => updateDays(day.value, e.currentTarget.checked)}
                                    />
                                    {day.label()}
                                </label>
                            )}
                        </For>
                    </div>
                    <Input
                        value={weekdayDraft()}
                        placeholder={intl.getMessage('pccontrol_schedule_weekdays_manual_placeholder')}
                        onInput={(e) => setWeekdayDraft(e.currentTarget.value)}
                        onBlur={applyWeekdayDraft}
                    />
                </div>

                <div class={s.fieldWide}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_dates')}</div>
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_schedule_dates_hint')}</div>
                    <div class={s.dateControls}>
                        <Input
                            type="date"
                            value={dateDraft()}
                            onInput={(e) => setDateDraft(e.currentTarget.value)}
                        />
                        <Button size="very-small" variant="secondary" onClick={addDate}>
                            {intl.getMessage('pccontrol_schedule_add_date')}
                        </Button>
                    </div>
                    <div class={s.manualAppRow}>
                        <Input
                            value={dateListDraft()}
                            placeholder={intl.getMessage('pccontrol_schedule_dates_manual_placeholder')}
                            onInput={(e) => setDateListDraft(e.currentTarget.value)}
                            onBlur={applyDateDraft}
                        />
                        <Button size="very-small" variant="secondary" onClick={applyDateDraft}>
                            {intl.getMessage('pccontrol_schedule_apply_manual')}
                        </Button>
                    </div>
                    <div class={s.dateList}>
                        <For each={props.profile.dates || []}>
                            {(date) => (
                                <span class={s.dateChip}>
                                    {date}
                                    <button
                                        type="button"
                                        aria-label={`${intl.getMessage('pccontrol_schedule_remove_date')} ${date}`}
                                        onClick={() => {
                                            const dates = (props.profile.dates || [])
                                                .filter((value) => value !== date);
                                            setDateListDraft(dates.join(', '));
                                            props.onPatch({ dates });
                                        }}
                                    >
                                        ×
                                    </button>
                                </span>
                            )}
                        </For>
                    </div>
                </div>

                <div class={s.fieldWide}>
                    <div class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_windows')}</div>
                    <div class={s.fieldHint}>{intl.getMessage('pccontrol_schedule_windows_hint')}</div>
                    <div class={s.manualAppRow}>
                        <Input
                            value={windowDraft()}
                            placeholder={intl.getMessage('pccontrol_schedule_windows_manual_placeholder')}
                            onInput={(e) => setWindowDraft(e.currentTarget.value)}
                            onBlur={applyWindowDraft}
                        />
                        <Button size="very-small" variant="secondary" onClick={applyWindowDraft}>
                            {intl.getMessage('pccontrol_schedule_apply_manual')}
                        </Button>
                    </div>
                    <For each={props.profile.windows || []}>
                        {(window, index) => (
                            <div class={s.windowRow}>
                                <label class={s.field}>
                                    <span class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_from')}</span>
                                    <Input
                                        type="time"
                                        value={window.start || ''}
                                        onInput={(e) => {
                                            props.onWindowChange(index(), 'start', e.currentTarget.value);
                                            const windows = (props.profile.windows || []).map((item, i) =>
                                                i === index() ? { ...item, start: e.currentTarget.value } : item);
                                            setWindowDraft(windows.map((item) => `${item.start}-${item.end}`).join('; '));
                                        }}
                                    />
                                </label>
                                <label class={s.field}>
                                    <span class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_to')}</span>
                                    <Input
                                        type="time"
                                        value={window.end || ''}
                                        onInput={(e) => {
                                            props.onWindowChange(index(), 'end', e.currentTarget.value);
                                            const windows = (props.profile.windows || []).map((item, i) =>
                                                i === index() ? { ...item, end: e.currentTarget.value } : item);
                                            setWindowDraft(windows.map((item) => `${item.start}-${item.end}`).join('; '));
                                        }}
                                    />
                                </label>
                                <Button
                                    size="very-small"
                                    variant="secondary-danger"
                                    onClick={() => {
                                        const windows = (props.profile.windows || []).filter((_, i) => i !== index());
                                        setWindowDraft(windows.map((item) => `${item.start}-${item.end}`).join('; '));
                                        props.onPatch({ windows });
                                    }}
                                >
                                    {intl.getMessage('pccontrol_schedule_remove_window')}
                                </Button>
                            </div>
                        )}
                    </For>
                    <Button
                        size="very-small"
                        variant="secondary"
                        onClick={() => {
                            const windows = [...(props.profile.windows || []), { start: '18:00', end: '20:00' }];
                            setWindowDraft(windows.map((item) => `${item.start}-${item.end}`).join('; '));
                            props.onPatch({ windows });
                        }}
                    >
                        {intl.getMessage('pccontrol_schedule_add_window')}
                    </Button>
                </div>

                <For each={['daily', 'weekly', 'monthly', 'yearly'] as const}>
                    {(period) => (
                        <label class={s.field}>
                            <span class={s.fieldLabel}>{
                                period === 'daily' ? intl.getMessage('pccontrol_period_day')
                                    : period === 'weekly' ? intl.getMessage('pccontrol_period_week')
                                      : period === 'monthly' ? intl.getMessage('pccontrol_period_month')
                                        : intl.getMessage('pccontrol_period_year')
                            }</span>
                            <Input
                                type="number"
                                min="0"
                                value={props.profile.login_limit?.[period] || 0}
                                onInput={(e) => props.onPatch({
                                    login_limit: {
                                        ...props.profile.login_limit,
                                        [period]: Math.max(0, Number(e.currentTarget.value) || 0),
                                    },
                                })}
                            />
                        </label>
                    )}
                </For>

                <div class={s.fieldWide}>
                    <div class={s.sectionHeader}>
                        <div>
                            <div class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_app_groups')}</div>
                            <div class={s.fieldHint}>{intl.getMessage('pccontrol_schedule_app_groups_hint')}</div>
                        </div>
                        <Button size="very-small" variant="secondary" onClick={addGroup}>
                            {intl.getMessage('pccontrol_schedule_add_group')}
                        </Button>
                    </div>
                    <Show when={(props.profile.application_groups || []).length === 0}>
                        <div class={s.muted}>{intl.getMessage('pccontrol_schedule_no_groups')}</div>
                    </Show>
                    <For each={props.profile.application_groups || []}>
                        {(group, index) => (
                            <div class={s.scheduleGroup}>
                                <div class={s.scheduleGroupHeader}>
                                    <Input
                                        value={group.name || ''}
                                        onInput={(e) => props.onGroupChange(index(), { name: e.currentTarget.value })}
                                    />
                                    <label class={s.checkboxRow}>
                                        <input
                                            type="checkbox"
                                            checked={group.enabled !== false}
                                            onChange={(e) => props.onGroupChange(index(), {
                                                enabled: e.currentTarget.checked,
                                            })}
                                        />
                                        {intl.getMessage('pccontrol_policy_enabled')}
                                    </label>
                                    <Button
                                        size="very-small"
                                        variant="secondary-danger"
                                        onClick={() => props.onPatch({
                                            application_groups: (props.profile.application_groups || [])
                                                .filter((_, i) => i !== index()),
                                        })}
                                    >
                                        {intl.getMessage('pccontrol_delete')}
                                    </Button>
                                </div>
                                <label class={s.fieldNarrow}>
                                    <span class={s.fieldLabel}>{intl.getMessage('pccontrol_schedule_group_minutes')}</span>
                                    <Input
                                        type="number"
                                        min="1"
                                        max="1440"
                                        value={group.daily_minutes || 0}
                                        onInput={(e) => props.onGroupChange(index(), {
                                            daily_minutes: Math.max(0, Number(e.currentTarget.value) || 0),
                                        })}
                                    />
                                </label>
                                <label class={s.field}>
                                    <span class={s.fieldLabel}>{intl.getMessage('pccontrol_app_picker')}</span>
                                    <Input
                                        value={appFilter()}
                                        onInput={(e) => setAppFilter(e.currentTarget.value)}
                                        placeholder={intl.getMessage('pccontrol_app_picker_filter_placeholder')}
                                    />
                                    <select
                                        class={s.select}
                                        value=""
                                        onChange={(e) => {
                                            if (e.currentTarget.value) {
                                                updateGroupApps(index(), [e.currentTarget.value]);
                                            }
                                        }}
                                    >
                                        <option value="">{pcControlState.installedApplicationsLoading
                                            ? intl.getMessage('pccontrol_app_picker_loading')
                                            : intl.getMessage('pccontrol_app_group_picker_placeholder')}</option>
                                        <optgroup label={intl.getMessage('pccontrol_app_picker_installed_group')}>
                                            <For each={visibleApplicationOptions()}>
                                                {(option) => (
                                                    <option value={option.match}>
                                                        {option.name} — {option.match}
                                                    </option>
                                                )}
                                            </For>
                                        </optgroup>
                                    </select>
                                    <div class={s.fieldHint}>
                                        {intl.getMessage('pccontrol_app_group_picker_hint')}
                                        <Button
                                            size="very-small"
                                            variant="secondary"
                                            disabled={pcControlState.installedApplicationsLoading}
                                            onClick={() => {
                                                void refreshPCControlInstalledApps(true);
                                                void refreshPCControlProcesses();
                                            }}
                                        >
                                            {intl.getMessage('pccontrol_app_picker_refresh')}
                                        </Button>
                                    </div>
                                </label>
                                <div class={s.manualAppRow}>
                                    <Input
                                        value={manualApps()[group.id || ''] || ''}
                                        onInput={(e) => setManualApps({ ...manualApps(), [group.id || '']: e.currentTarget.value })}
                                        placeholder={intl.getMessage('pccontrol_app_group_manual_placeholder')}
                                    />
                                    <Button
                                        size="very-small"
                                        variant="secondary"
                                        onClick={() => {
                                            const id = group.id || '';
                                            updateGroupApps(index(), parseListInput(manualApps()[id] || ''));
                                            setManualApps({ ...manualApps(), [id]: '' });
                                        }}
                                    >
                                        {intl.getMessage('pccontrol_app_group_add_manual')}
                                    </Button>
                                </div>
                                <div class={s.appChipList}>
                                    <For each={group.applications || []}>
                                        {(app) => (
                                            <span class={s.dateChip}>
                                                {app}
                                                <button
                                                    type="button"
                                                    aria-label={`${intl.getMessage('pccontrol_schedule_remove_application')} ${app}`}
                                                    onClick={() => props.onGroupChange(index(), {
                                                        applications: (group.applications || [])
                                                            .filter((value) => value !== app),
                                                    })}
                                                >
                                                    ×
                                                </button>
                                            </span>
                                        )}
                                    </For>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </div>
        </section>
    );
};
