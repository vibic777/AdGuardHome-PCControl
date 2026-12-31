package pccontrol

import (
	"fmt"
	"path/filepath"
	"strings"
	"time"
)

const (
	// DefaultScanIntervalSeconds is the default session/process scan interval.
	// Five minutes is enough for coarse application usage accounting while
	// keeping the host idle; shorter intervals can still be configured.
	DefaultScanIntervalSeconds = 300

	// DefaultRepairIntervalSeconds is the default scheduled task check interval.
	// Thirty minutes is sufficient: tasks are also re-created at service start
	// and on every configuration update.
	DefaultRepairIntervalSeconds = 1800

	// DefaultMainTaskName is the default name of the main startup task.
	DefaultMainTaskName = "AdGuardHome"

	// DefaultWatchdogTaskName is the default name of the watchdog task.
	DefaultWatchdogTaskName = "AdGuardHomeWatchdog"
)

const (
	// DefaultLoginNotificationTemplate is the built-in login message.  The
	// {{TIME}}, {{DEADLINE}} and {{USER}} macros are substituted with real
	// values when the message is shown.
	DefaultLoginNotificationTemplate = "{{USER}}, компьютер выключится в {{DEADLINE}}. Осталось {{TIME}} минут."

	// DefaultWarningNotificationTemplate is the built-in warning message.
	DefaultWarningNotificationTemplate = "Внимание! До выключения компьютера осталось {{TIME}} минут. Сохрани всё, что нужно!"

	// DefaultShutdownCommentTemplate is shown for timer starts and adjustments.
	DefaultShutdownCommentTemplate = "{{USER}}, {{CHANGE}} в {{DEADLINE}}. Осталось {{TIME}} минут."

	legacyDefaultShutdownComment = "Время работы за компьютером закончилось. Компьютер будет выключен."
)

// DefaultNotificationWarningMinutes are the built-in warning thresholds.
var DefaultNotificationWarningMinutes = []int{10, 5}

// DefaultConfigPath returns the default PC Control configuration path.
func DefaultConfigPath(workDir string) (path string) {
	return filepath.Join(workDir, "data", "pccontrol", "pccontrol.json")
}

// defaultConfig returns the conservative default configuration. PC Control
// and Windows authentication are disabled unless explicitly enabled in the
// configuration file.
func defaultConfig() (conf *Config) {
	return &Config{
		Enabled: false,
		DryRun:  false,
		WindowsAuth: WindowsAuthConfig{
			Enabled:       false,
			LegacyEnabled: true,
			AdminOnly:     true,
			AllowFallback: false,
		},
		Monitor: MonitorConfig{
			Enabled:             true,
			ScanIntervalSeconds: DefaultScanIntervalSeconds,
		},
		Watchdog: WatchdogConfig{
			Enabled:               true,
			RepairIntervalSeconds: DefaultRepairIntervalSeconds,
			MainTaskName:          DefaultMainTaskName,
			WatchdogTaskName:      DefaultWatchdogTaskName,
		},
		Network: NetworkConfig{
			Enabled:               true,
			AllowMutation:         false,
			RequireIPConfirmation: true,
		},
		Firewall: FirewallConfig{AllowMutation: false},
		Notifications: NotificationsConfig{
			Enabled:         true,
			LoginTemplate:   DefaultLoginNotificationTemplate,
			WarningTemplate: DefaultWarningNotificationTemplate,
			WarningMinutes:  append([]int(nil), DefaultNotificationWarningMinutes...),
		},
		Users:        []UserPolicy{},
		Applications: []ApplicationPolicy{},
	}
}

// normalized returns a copy of conf with defaults filled in. It does not
// enable disabled security-sensitive features.
func (conf *Config) normalized() (out *Config) {
	if conf == nil {
		return defaultConfig()
	}

	cp := *conf
	cp.Users = append([]UserPolicy(nil), conf.Users...)
	for i := range cp.Users {
		cp.Users[i].AutologonSchedules = append([]AutologonSchedule(nil), conf.Users[i].AutologonSchedules...)
		for j := range cp.Users[i].AutologonSchedules {
			profile := &cp.Users[i].AutologonSchedules[j]
			profile.Weekdays = append([]int(nil), profile.Weekdays...)
			profile.Dates = append([]string(nil), profile.Dates...)
			profile.Windows = append([]AutologonTimeWindow(nil), profile.Windows...)
			profile.ApplicationGroups = append([]ScheduleApplicationGroup(nil), profile.ApplicationGroups...)
			for k := range profile.ApplicationGroups {
				profile.ApplicationGroups[k].Applications = append([]string(nil), profile.ApplicationGroups[k].Applications...)
			}
		}
	}
	cp.Applications = append([]ApplicationPolicy(nil), conf.Applications...)

	if cp.Monitor.ScanIntervalSeconds <= 0 {
		cp.Monitor.ScanIntervalSeconds = DefaultScanIntervalSeconds
	}
	if cp.Watchdog.RepairIntervalSeconds <= 0 {
		cp.Watchdog.RepairIntervalSeconds = DefaultRepairIntervalSeconds
	}
	if cp.Watchdog.MainTaskName == "" {
		cp.Watchdog.MainTaskName = DefaultMainTaskName
	}
	if cp.Watchdog.WatchdogTaskName == "" {
		cp.Watchdog.WatchdogTaskName = DefaultWatchdogTaskName
	}
	// A completely zero notifications section means the configuration was
	// written before the feature existed: enable it with defaults instead
	// of silently staying off.  An operator who deliberately disables
	// notifications keeps their templates in the file, so the explicit
	// choice is still distinguishable from an absent section.
	notificationsAbsent := !cp.Notifications.Enabled &&
		cp.Notifications.LoginTemplate == "" &&
		cp.Notifications.WarningTemplate == "" &&
		len(cp.Notifications.WarningMinutes) == 0
	if notificationsAbsent {
		cp.Notifications.Enabled = true
	}
	if cp.Notifications.LoginTemplate == "" {
		cp.Notifications.LoginTemplate = DefaultLoginNotificationTemplate
	}
	if cp.Notifications.WarningTemplate == "" {
		cp.Notifications.WarningTemplate = DefaultWarningNotificationTemplate
	}
	if len(cp.Notifications.WarningMinutes) == 0 {
		cp.Notifications.WarningMinutes = append([]int(nil), DefaultNotificationWarningMinutes...)
	} else {
		cp.Notifications.WarningMinutes = append([]int(nil), cp.Notifications.WarningMinutes...)
	}

	for i := range cp.Users {
		u := &cp.Users[i]
		if strings.TrimSpace(u.Shutdown.Comment) == legacyDefaultShutdownComment {
			u.Shutdown.Comment = DefaultShutdownCommentTemplate
		}
		if u.ID == "" {
			u.ID = makeUserID(u.Username)
		}
		if u.Shutdown.Minutes <= 0 {
			u.Shutdown.Minutes = 65
		}
		if u.ExhaustedAction == "" {
			u.ExhaustedAction = ExhaustedActionShutdown
		}
		if u.LoginLimit.Period == "" {
			u.LoginLimit.Period = PeriodDay
		}
	}

	for i := range cp.Applications {
		a := &cp.Applications[i]
		if a.ID == "" {
			a.ID = makeAppID(a.UserID, a.Match)
		}
		if a.Action == "" {
			a.Action = ApplicationActionDeny
		}
	}

	return &cp
}

// validate returns an error if the normalized configuration is invalid.
func (conf *Config) validate() (err error) {
	if conf == nil {
		return fmt.Errorf("config is nil")
	}
	if !conf.WindowsAuth.Enabled && !conf.WindowsAuth.LegacyEnabled {
		return fmt.Errorf("at least one web authentication method must remain enabled")
	}

	seenUsers := map[string]struct{}{}
	for i, u := range conf.Users {
		if u.ID == "" {
			return fmt.Errorf("users: at index %d: empty id", i)
		}
		if u.Username == "" {
			return fmt.Errorf("users: at index %d: empty username", i)
		}
		if _, ok := seenUsers[u.ID]; ok {
			return fmt.Errorf("users: at index %d: duplicate id %q", i, u.ID)
		}
		seenUsers[u.ID] = struct{}{}
		if u.AutologonManaged {
			if len(u.AutologonSchedules) == 0 && u.LoginLimit.Daily <= 0 {
				return fmt.Errorf("users: %q: managed automatic logon requires a daily login limit", u.ID)
			}
		}
		if err = validateAutologonSchedules(u); err != nil {
			return fmt.Errorf("users: %q: %w", u.ID, err)
		}

		switch u.LoginLimit.Period {
		case PeriodDay, PeriodWeek, PeriodMonth, PeriodYear:
		default:
			return fmt.Errorf("users: %q: invalid login period %q", u.ID, u.LoginLimit.Period)
		}
		for period, count := range map[Period]int{
			PeriodDay: u.LoginLimit.Daily, PeriodWeek: u.LoginLimit.Weekly,
			PeriodMonth: u.LoginLimit.Monthly, PeriodYear: u.LoginLimit.Yearly,
		} {
			if count < 0 || count > 10000 {
				return fmt.Errorf("users: %q: %s login limit must be between 0 and 10000", u.ID, period)
			}
		}

		switch u.ExhaustedAction {
		case ExhaustedActionShutdown, ExhaustedActionLogoff, ExhaustedActionLock, ExhaustedActionNone:
		default:
			return fmt.Errorf("users: %q: invalid exhausted action %q", u.ID, u.ExhaustedAction)
		}

		if u.Shutdown.Minutes < 0 {
			return fmt.Errorf("users: %q: negative shutdown minutes", u.ID)
		}
		if u.ExhaustedGraceMinutes < 0 {
			return fmt.Errorf("users: %q: negative exhausted grace minutes", u.ID)
		}
		if u.DailyMinutes < 0 || u.DailyMinutes > 1440 {
			return fmt.Errorf("users: %q: daily minutes out of range 0..1440", u.ID)
		}
	}

	seenApps := map[string]struct{}{}
	for i, a := range conf.Applications {
		if a.ID == "" {
			return fmt.Errorf("applications: at index %d: empty id", i)
		}
		if a.Match == "" {
			return fmt.Errorf("applications: at index %d: empty match", i)
		}
		if _, ok := seenApps[a.ID]; ok {
			return fmt.Errorf("applications: at index %d: duplicate id %q", i, a.ID)
		}
		seenApps[a.ID] = struct{}{}

		switch a.Action {
		case ApplicationActionAllow, ApplicationActionDeny, ApplicationActionTimeLimit:
		default:
			return fmt.Errorf("applications: %q: invalid action %q", a.ID, a.Action)
		}

		if a.Action == ApplicationActionTimeLimit && a.DailyMinutes <= 0 {
			return fmt.Errorf("applications: %q: time_limit requires positive daily_minutes", a.ID)
		}
	}

	if len(conf.Notifications.LoginTemplate) > 800 {
		return fmt.Errorf("notifications: login template too long")
	}
	if len(conf.Notifications.WarningTemplate) > 800 {
		return fmt.Errorf("notifications: warning template too long")
	}
	if len(conf.Notifications.WarningMinutes) > 6 {
		return fmt.Errorf("notifications: too many warning thresholds")
	}
	for _, minutes := range conf.Notifications.WarningMinutes {
		if minutes < 1 || minutes > 240 {
			return fmt.Errorf("notifications: warning threshold %d out of range 1..240", minutes)
		}
	}

	return nil
}

func validateAutologonSchedules(user UserPolicy) (err error) {
	priorities := map[int]string{}
	scheduleIDs := map[string]struct{}{}
	highestCount := 0
	for i, schedule := range user.AutologonSchedules {
		if strings.TrimSpace(schedule.ID) == "" || strings.TrimSpace(schedule.Name) == "" {
			return fmt.Errorf("schedule at index %d requires an id and name", i)
		}
		if _, ok := scheduleIDs[schedule.ID]; ok {
			return fmt.Errorf("duplicate schedule id %q", schedule.ID)
		}
		scheduleIDs[schedule.ID] = struct{}{}
		if schedule.Priority <= 0 || schedule.Priority > 10000 {
			return fmt.Errorf("schedule %q priority must be between 1 and 10000", schedule.ID)
		}
		if otherID, ok := priorities[schedule.Priority]; ok {
			return fmt.Errorf("schedule %q shares priority %d with schedule %q", schedule.ID, schedule.Priority, otherID)
		}
		priorities[schedule.Priority] = schedule.ID
		if schedule.HighestPriority {
			highestCount++
		}
		if len(schedule.Weekdays) == 0 && len(schedule.Dates) == 0 {
			return fmt.Errorf("schedule %q requires at least one weekday or exact date", schedule.ID)
		}
		weekdays := map[int]struct{}{}
		for _, weekday := range schedule.Weekdays {
			if weekday < 0 || weekday > 6 {
				return fmt.Errorf("schedule %q weekday %d is outside 0..6", schedule.ID, weekday)
			}
			if _, ok := weekdays[weekday]; ok {
				return fmt.Errorf("schedule %q repeats weekday %d", schedule.ID, weekday)
			}
			weekdays[weekday] = struct{}{}
		}
		dates := map[string]struct{}{}
		for _, date := range schedule.Dates {
			if _, parseErr := time.Parse("2006-01-02", date); parseErr != nil {
				return fmt.Errorf("schedule %q has invalid exact date %q", schedule.ID, date)
			}
			if _, ok := dates[date]; ok {
				return fmt.Errorf("schedule %q repeats exact date %q", schedule.ID, date)
			}
			dates[date] = struct{}{}
		}
		if len(schedule.Windows) == 0 {
			return fmt.Errorf("schedule %q requires at least one time window", schedule.ID)
		}
		windowRanges := make([][2]int, 0, len(schedule.Windows))
		for _, window := range schedule.Windows {
			start, startErr := time.Parse("15:04", window.Start)
			end, endErr := time.Parse("15:04", window.End)
			if startErr != nil || endErr != nil || !end.After(start) {
				return fmt.Errorf("schedule %q has invalid same-day time window %q-%q", schedule.ID, window.Start, window.End)
			}
			windowRanges = append(windowRanges, [2]int{start.Hour()*60 + start.Minute(), end.Hour()*60 + end.Minute()})
		}
		for left := range windowRanges {
			for right := left + 1; right < len(windowRanges); right++ {
				if windowRanges[left][0] < windowRanges[right][1] && windowRanges[right][0] < windowRanges[left][1] {
					return fmt.Errorf("schedule %q has overlapping time windows", schedule.ID)
				}
			}
		}
		for period, count := range map[Period]int{
			PeriodDay: schedule.LoginLimit.Daily, PeriodWeek: schedule.LoginLimit.Weekly,
			PeriodMonth: schedule.LoginLimit.Monthly, PeriodYear: schedule.LoginLimit.Yearly,
		} {
			if count < 0 || count > 10000 {
				return fmt.Errorf("schedule %q %s login limit must be between 0 and 10000", schedule.ID, period)
			}
		}
		groupIDs := map[string]struct{}{}
		for groupIndex, group := range schedule.ApplicationGroups {
			if strings.TrimSpace(group.ID) == "" || strings.TrimSpace(group.Name) == "" {
				return fmt.Errorf("schedule %q application group at index %d requires an id and name", schedule.ID, groupIndex)
			}
			if group.DailyMinutes < 0 || group.DailyMinutes > 1440 {
				return fmt.Errorf("schedule %q group %q daily minutes must be between 0 and 1440", schedule.ID, group.ID)
			}
			if _, ok := groupIDs[group.ID]; ok {
				return fmt.Errorf("schedule %q repeats application group id %q", schedule.ID, group.ID)
			}
			groupIDs[group.ID] = struct{}{}
			if group.Enabled && group.DailyMinutes == 0 {
				return fmt.Errorf("schedule %q group %q needs a positive daily limit", schedule.ID, group.ID)
			}
			if len(group.Applications) == 0 {
				return fmt.Errorf("schedule %q group %q requires at least one application match", schedule.ID, group.ID)
			}
			for _, match := range group.Applications {
				if strings.TrimSpace(match) == "" {
					return fmt.Errorf("schedule %q group %q contains an empty application match", schedule.ID, group.ID)
				}
			}
		}
	}
	if highestCount > 1 {
		return fmt.Errorf("only one schedule may have highest priority per controlled account")
	}
	return nil
}

// makeUserID converts an account name into a stable API identifier.
func makeUserID(username string) (id string) {
	id = strings.ToLower(strings.TrimSpace(username))
	id = strings.ReplaceAll(id, "\\", "-")
	id = strings.ReplaceAll(id, "/", "-")
	id = strings.ReplaceAll(id, " ", "-")

	return id
}

// makeAppID converts an application rule into a stable API identifier.
func makeAppID(userID, match string) (id string) {
	id = strings.ToLower(strings.TrimSpace(userID + "-" + match))
	replacer := strings.NewReplacer("\\", "-", "/", "-", " ", "-", ":", "")
	return replacer.Replace(id)
}

// periodStart returns the local calendar start of the quota period containing
// t.
func periodStart(t time.Time, p Period) (start time.Time) {
	y, m, d := t.Date()
	loc := t.Location()

	switch p {
	case PeriodWeek:
		weekday := int(t.Weekday())
		if weekday == 0 {
			weekday = 7
		}
		dayStart := time.Date(y, m, d, 0, 0, 0, 0, loc)
		return dayStart.AddDate(0, 0, -(weekday - 1))
	case PeriodMonth:
		return time.Date(y, m, 1, 0, 0, 0, 0, loc)
	case PeriodYear:
		return time.Date(y, 1, 1, 0, 0, 0, 0, loc)
	case PeriodDay:
		fallthrough
	default:
		return time.Date(y, m, d, 0, 0, 0, 0, loc)
	}
}
