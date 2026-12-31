// Package pccontrol implements the Windows PC control module embedded into
// AdGuard Home.
package pccontrol

import "time"

// Period is the quota accounting period.
type Period string

// Supported quota periods.
const (
	PeriodDay   Period = "day"
	PeriodWeek  Period = "week"
	PeriodMonth Period = "month"
	PeriodYear  Period = "year"
)

// ExhaustedAction is the action performed after the login quota is exhausted.
type ExhaustedAction string

// Supported exhausted actions.
const (
	ExhaustedActionShutdown ExhaustedAction = "shutdown"
	ExhaustedActionLogoff   ExhaustedAction = "logoff"
	ExhaustedActionLock     ExhaustedAction = "lock"
	ExhaustedActionNone     ExhaustedAction = "none"
)

// PowerActionType is a manual power action requested by the operator.
type PowerActionType string

// Supported manual power actions.
const (
	PowerActionShutdown       PowerActionType = "shutdown"
	PowerActionReboot         PowerActionType = "reboot"
	PowerActionRebootApps     PowerActionType = "reboot_apps"
	PowerActionRebootRecovery PowerActionType = "reboot_recovery"
	PowerActionLogoff         PowerActionType = "logoff"
	PowerActionLock           PowerActionType = "lock"
	PowerActionHibernate      PowerActionType = "hibernate"
	PowerActionAbort          PowerActionType = "abort"
)

// powerActionTypes is the set of valid manual power actions.
var powerActionTypes = map[PowerActionType]bool{
	PowerActionShutdown:       true,
	PowerActionReboot:         true,
	PowerActionRebootApps:     true,
	PowerActionRebootRecovery: true,
	PowerActionLogoff:         true,
	PowerActionLock:           true,
	PowerActionHibernate:      true,
	PowerActionAbort:          true,
}

// maxPowerTimeoutSeconds is the maximum timeout accepted by shutdown.exe /t.
const maxPowerTimeoutSeconds = 315360000

// PowerActionRequest is a manual power action request from the operator.
type PowerActionRequest struct {
	// Action is the requested power action.
	Action PowerActionType `json:"action"`

	// Force forces running applications to close without forewarning users.
	Force bool `json:"force,omitempty"`

	// TimeoutSeconds is the delay before the action in seconds.  Zero means
	// immediate execution.
	TimeoutSeconds int `json:"timeout_seconds,omitempty"`

	// Comment is the comment shown by Windows during the timeout period.
	Comment string `json:"comment,omitempty"`
}

// PowerActionResult is the outcome of a manual power action request.
type PowerActionResult struct {
	// Executed indicates that the action was really performed on the system.
	Executed bool `json:"executed"`

	// Reason explains why the action was not executed.
	Reason string `json:"reason,omitempty"`

	// AffectedSessions lists sessions logged off by the logoff action.
	AffectedSessions []uint32 `json:"affected_sessions,omitempty"`
}

// ApplicationAction is the enforcement action for an application rule.
type ApplicationAction string

// Supported application actions.
const (
	ApplicationActionAllow     ApplicationAction = "allow"
	ApplicationActionDeny      ApplicationAction = "deny"
	ApplicationActionTimeLimit ApplicationAction = "time_limit"
)

// WindowsAuthConfig is the configuration of Windows-backed web UI
// authentication.
type WindowsAuthConfig struct {
	// Enabled enables authentication through local Windows accounts.
	Enabled bool `json:"enabled"`

	// LegacyEnabled allows legacy web-account passwords to authenticate.
	// At least one of Enabled and LegacyEnabled must be true.
	LegacyEnabled bool `json:"legacy_enabled"`

	// AdminOnly restricts web UI access to members of the local Administrators
	// group.
	AdminOnly bool `json:"admin_only"`

	// AllowFallback permits the built-in AdGuard Home bcrypt authentication
	// when Windows authentication fails or the account is not an administrator.
	AllowFallback bool `json:"allow_fallback"`
}

// MonitorConfig is the configuration of session and process monitoring.
type MonitorConfig struct {
	// Enabled enables the monitor loop.
	Enabled bool `json:"enabled"`

	// ScanIntervalSeconds is the interval between session/process scans.
	ScanIntervalSeconds int `json:"scan_interval_seconds"`
}

// WatchdogConfig is the configuration of scheduled task self-repair.
type WatchdogConfig struct {
	// Enabled enables scheduled task checks.
	Enabled bool `json:"enabled"`

	// RepairIntervalSeconds is the interval between task checks.
	RepairIntervalSeconds int `json:"repair_interval_seconds"`

	// MainTaskName is the name of the AdGuard Home startup task.
	MainTaskName string `json:"main_task_name"`

	// WatchdogTaskName is the name of the companion watchdog task.
	WatchdogTaskName string `json:"watchdog_task_name"`
}

// LoginLimit is the login quota policy.
type LoginLimit struct {
	// Count is the maximum number of counted logins within Period.  Values
	// less than or equal to zero mean unlimited.
	Count int `json:"count"`

	// Period is the calendar accounting period.
	Period Period `json:"period"`

	// Daily, Weekly, Monthly and Yearly are independent rolling-calendar
	// limits. Zero disables that period's limit.
	Daily   int `json:"daily,omitempty"`
	Weekly  int `json:"weekly,omitempty"`
	Monthly int `json:"monthly,omitempty"`
	Yearly  int `json:"yearly,omitempty"`
}

// AutologonSchedule is one independently prioritized access profile. A
// profile is active when any configured weekday or exact date matches and
// the current local time is inside one of its windows.
type AutologonSchedule struct {
	ID                string                     `json:"id"`
	Name              string                     `json:"name"`
	Enabled           bool                       `json:"enabled"`
	Priority          int                        `json:"priority"`
	HighestPriority   bool                       `json:"highest_priority,omitempty"`
	Weekdays          []int                      `json:"weekdays,omitempty"`
	Dates             []string                   `json:"dates,omitempty"`
	Windows           []AutologonTimeWindow      `json:"windows"`
	LoginLimit        LoginLimit                 `json:"login_limit"`
	ApplicationGroups []ScheduleApplicationGroup `json:"application_groups,omitempty"`
}

// AutologonTimeWindow is a local, same-day half-open interval [Start, End).
// Times use 24-hour HH:MM format.
type AutologonTimeWindow struct {
	Start string `json:"start"`
	End   string `json:"end"`
}

// ScheduleApplicationGroup shares one daily time budget across all matching
// applications while its parent schedule is active.
type ScheduleApplicationGroup struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Enabled      bool     `json:"enabled"`
	DailyMinutes int      `json:"daily_minutes"`
	Applications []string `json:"applications"`
}

// LoginQuotaState tracks one independent login quota period.
type LoginQuotaState struct {
	CountedSessions map[string]time.Time `json:"counted_sessions,omitempty"`
	Count           int                  `json:"count,omitempty"`
	PeriodStart     time.Time            `json:"period_start,omitempty"`
}

// ShutdownRule is the per-user shutdown timer policy.
type ShutdownRule struct {
	// Enabled enables automatic timer creation for the user.
	Enabled bool `json:"enabled"`

	// Minutes is the shutdown timeout in minutes.
	Minutes int `json:"minutes"`

	// Comment is the shutdown notification template. Supported macros are
	// {{USER}}, {{DEADLINE}}, {{TIME}}, and {{CHANGE}}.
	Comment string `json:"comment"`
}

// UserPolicy is the control policy for one Windows account.
type UserPolicy struct {
	// ID is the stable identifier used by the API.
	ID string `json:"id"`

	// Username is either a bare user name or a DOMAIN\user account name.
	Username string `json:"username"`

	// Enabled enables enforcement for the user.
	Enabled bool `json:"enabled"`

	// AutologonManaged lets PC Control manage Windows AutoAdminLogon for this
	// user according to the user's login quotas. Only one user may own the
	// machine-wide Windows autologon setting.
	AutologonManaged bool `json:"autologon_managed,omitempty"`

	// AutologonSchedules override the legacy account-wide login quota for
	// automatic logon. The machine-wide Winlogon setting still stores one
	// account; conflicting accounts are reported to the operator.
	AutologonSchedules []AutologonSchedule `json:"autologon_schedules,omitempty"`

	// Blocked forcibly locks every active session of the user on each monitor
	// scan.  Applications keep running in the locked session, so the state is
	// intended for enforced breaks that preserve application progress.
	Blocked bool `json:"blocked"`

	// LoginLimit is the login quota policy.
	LoginLimit LoginLimit `json:"login_limit"`

	// Shutdown is the automatic shutdown policy.
	Shutdown ShutdownRule `json:"shutdown"`

	// DailyMinutes is the daily active-session time budget in minutes.  Zero
	// disables the budget.  Consumed time is persisted on every monitor scan,
	// so an abrupt power loss costs at most one scan interval.
	DailyMinutes int `json:"daily_minutes"`

	// ExhaustedAction is the action after the login quota or the daily time
	// budget is exhausted.
	ExhaustedAction ExhaustedAction `json:"exhausted_action"`

	// ExhaustedGraceMinutes is the delay before the exhausted action.
	ExhaustedGraceMinutes int `json:"exhausted_grace_minutes"`
}

// ApplicationPolicy is one application control rule.
type ApplicationPolicy struct {
	// ID is the stable identifier used by the API.
	ID string `json:"id"`

	// UserID is the identifier of the controlled user policy.  An empty value
	// applies to all controlled users.
	UserID string `json:"user_id"`

	// DisplayName is the human-readable application name.
	DisplayName string `json:"display_name"`

	// Match is either an executable basename (game.exe) or a full path.
	Match string `json:"match"`

	// Action is the enforcement action.
	Action ApplicationAction `json:"action"`

	// DailyMinutes is the per-calendar-day limit for time_limit rules.
	DailyMinutes int `json:"daily_minutes"`

	// Enabled enables the rule.
	Enabled bool `json:"enabled"`
}

// NetworkConfig is the network management policy.
type NetworkConfig struct {
	// Enabled enables network inventory endpoints.
	Enabled bool `json:"enabled"`

	// AllowMutation enables DNS/gateway mutations.
	AllowMutation bool `json:"allow_mutation"`

	// RequireIPConfirmation requires an explicit confirmation flag before IP
	// address mutation.
	RequireIPConfirmation bool `json:"require_ip_confirmation"`
}

// FirewallConfig controls whether the web interface may mutate Windows
// Firewall rules. Read-only inventory remains available when this is false.
type FirewallConfig struct {
	AllowMutation bool `json:"allow_mutation"`
}

// NotificationsConfig is the session message notification policy.  Messages
// are shown inside the controlled user's Windows session through
// WTSSendMessage, so they appear even above fullscreen applications.
type NotificationsConfig struct {
	// Enabled turns session notifications on.
	Enabled bool `json:"enabled"`

	// LoginTemplate is the message shown when a controlled user logs in
	// while a shutdown timer is running.
	LoginTemplate string `json:"login_template"`

	// WarningTemplate is the message shown when the remaining time crosses
	// one of the warning thresholds.
	WarningTemplate string `json:"warning_template"`

	// WarningMinutes lists the remaining-time thresholds in minutes at
	// which warning messages are shown once per timer.
	WarningMinutes []int `json:"warning_minutes"`
}

// LocalAccount is one local Windows account inventory entry.  It is the
// read model for account management: the password is never part of it.
type LocalAccount struct {
	Name     string `json:"name"`
	FullName string `json:"full_name"`
	Enabled  bool   `json:"enabled"`
	IsAdmin  bool   `json:"is_admin"`
}

// LocalGroup is one local Windows group and its current members.
type LocalGroup struct {
	Name         string             `json:"name"`
	SID          string             `json:"sid"`
	Description  string             `json:"description,omitempty"`
	Members      []LocalGroupMember `json:"members"`
	MembersError string             `json:"members_error,omitempty"`
}

// LocalGroupMember is one member of a local Windows group.
type LocalGroupMember struct {
	Name string `json:"name"`
	SID  string `json:"sid,omitempty"`
}

// AccountGroupMemberRequest changes one local account's membership in a group.
type AccountGroupMemberRequest struct {
	Account string `json:"account"`
	Group   string `json:"group"`
	Add     bool   `json:"add"`
}

// AccountEnabledRequest toggles one local Windows account.
type AccountEnabledRequest struct {
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
}

// AccountPasswordRequest sets a new password of one local Windows account.
type AccountPasswordRequest struct {
	Name     string `json:"name"`
	Password string `json:"password"`
}

// FirewallRule is one Windows Firewall rule snapshot entry.  The inventory is
// read-only: PC Control never mutates firewall state.
type FirewallRule struct {
	// ID is the stable Windows Firewall rule identifier used for updates.
	ID string `json:"id"`

	// Name is the rule display name.
	Name string `json:"name"`

	// Grouping is the firewall group the rule belongs to.
	Grouping string `json:"grouping,omitempty"`

	// Description is the rule description.
	Description string `json:"description,omitempty"`

	// Direction is "in" or "out".
	Direction string `json:"direction"`

	// Action is "allow" or "block".
	Action string `json:"action"`

	// Enabled reports whether the rule is active.
	Enabled bool `json:"enabled"`

	// Profiles lists the network profiles the rule applies to.
	Profiles string `json:"profiles,omitempty"`

	// Protocol is the decoded protocol name (TCP, UDP, ICMPv4, ...).
	Protocol string `json:"protocol,omitempty"`

	// LocalPorts is the local port specification as reported by Windows.
	LocalPorts string `json:"local_ports,omitempty"`

	// RemotePorts is the remote port specification as reported by Windows.
	RemotePorts string `json:"remote_ports,omitempty"`

	// LocalAddresses is the local address scope.
	LocalAddresses string `json:"local_addresses,omitempty"`

	// RemoteAddresses is the remote address scope.
	RemoteAddresses string `json:"remote_addresses,omitempty"`

	// Program is the executable path the rule applies to, if any.
	Program string `json:"program,omitempty"`
}

// FirewallInventory is the read-only firewall rules snapshot.
type FirewallInventory struct {
	// Rules is the full firewall rule list.
	Rules []FirewallRule `json:"rules"`

	// CollectedAt is the snapshot time.
	CollectedAt time.Time `json:"collected_at"`
}

// Config is the PC Control configuration.
type Config struct {
	// Enabled enables the PC Control monitor service.
	Enabled bool `json:"enabled"`

	// DryRun logs actions which affect the system instead of executing them.
	DryRun bool `json:"dry_run"`

	// WindowsAuth is the Windows-backed web authentication configuration.
	WindowsAuth WindowsAuthConfig `json:"windows_auth"`

	// Monitor is the session/process monitor configuration.
	Monitor MonitorConfig `json:"monitor"`

	// Watchdog is the scheduled task watchdog configuration.
	Watchdog WatchdogConfig `json:"watchdog"`

	// Network is the network management configuration.
	Network NetworkConfig `json:"network"`

	// Firewall controls whether rule changes are permitted through the API.
	Firewall FirewallConfig `json:"firewall"`

	// Notifications is the session notification configuration.
	Notifications NotificationsConfig `json:"notifications"`

	// Users are controlled Windows account policies.
	Users []UserPolicy `json:"users"`

	// Applications are application control rules.
	Applications []ApplicationPolicy `json:"applications"`
}

// TimerState is the persistent state of one per-user shutdown timer.
type TimerState struct {
	UserID    string    `json:"user_id"`
	StartedAt time.Time `json:"started_at"`
	Deadline  time.Time `json:"deadline"`
	Minutes   int       `json:"minutes"`
	Comment   string    `json:"comment"`
	Reason    string    `json:"reason"`
}

// TimerAdjustmentRequest changes the remaining time of an active timer.
type TimerAdjustmentRequest struct {
	MinutesDelta int    `json:"minutes_delta"`
	Comment      string `json:"comment,omitempty"`
}

// SystemShutdownState is the currently applied system-wide shutdown timer.
type SystemShutdownState struct {
	UserID   string    `json:"user_id"`
	Deadline time.Time `json:"deadline"`
	Comment  string    `json:"comment"`
}

// AppUsageState is the per-day usage state of one application rule.
type AppUsageState struct {
	Date         string    `json:"date"`
	UsedSeconds  int       `json:"used_seconds"`
	LastSeenAt   time.Time `json:"last_seen_at"`
	LimitReached bool      `json:"limit_reached"`
}

// ApplicationActivityState is the persistent state of one observed process
// instance in a controlled user's Windows session.
type ApplicationActivityState struct {
	UserID     string    `json:"user_id"`
	Account    string    `json:"account"`
	PID        uint32    `json:"pid"`
	SessionID  uint32    `json:"session_id"`
	Name       string    `json:"name"`
	Path       string    `json:"path,omitempty"`
	StartedAt  time.Time `json:"started_at"`
	LastSeenAt time.Time `json:"last_seen_at"`
}

// ApplicationUsageSummary is the persistent per-day usage summary of one
// process name in one controlled user's sessions.
type ApplicationUsageSummary struct {
	UserID         string    `json:"user_id"`
	Name           string    `json:"name"`
	Date           string    `json:"date"`
	RunCount       int       `json:"run_count"`
	TotalSeconds   int       `json:"total_seconds"`
	LastFinishedAt time.Time `json:"last_finished_at"`
}

// UserState is the persistent quota/session state of one controlled user.
type UserState struct {
	LoginCount          int                                    `json:"login_count"`
	PeriodStart         time.Time                              `json:"period_start"`
	CountedSessions     map[string]time.Time                   `json:"counted_sessions"`
	Timer               *TimerState                            `json:"timer,omitempty"`
	AppUsage            map[string]*AppUsageState              `json:"app_usage"`
	LoginQuotas         map[Period]*LoginQuotaState            `json:"login_quotas,omitempty"`
	ScheduleLoginQuotas map[string]map[Period]*LoginQuotaState `json:"schedule_login_quotas,omitempty"`

	// BudgetDate is the YYYY-MM-DD day the budget counters belong to.
	BudgetDate string `json:"budget_date,omitempty"`

	// BudgetUsedSeconds is the active-session time consumed today.
	BudgetUsedSeconds int `json:"budget_used_seconds,omitempty"`

	// BudgetBonusMinutes is the manually granted extension for today.
	BudgetBonusMinutes int `json:"budget_bonus_minutes,omitempty"`

	// BudgetExhaustedNotified suppresses repeated exhaustion audit entries
	// within the same day.  Enforcement itself continues on every scan.
	BudgetExhaustedNotified bool `json:"budget_exhausted_notified,omitempty"`
}

// State is the persistent PC Control runtime state.
type State struct {
	// LastScanAt is the timestamp of the previous monitor scan, used to
	// accrue elapsed active-session time into daily budgets.
	LastScanAt            time.Time                            `json:"last_scan_at,omitempty"`
	Users                 map[string]*UserState                `json:"users"`
	SystemShutdown        *SystemShutdownState                 `json:"system_shutdown,omitempty"`
	ApplicationActivities map[string]*ApplicationActivityState `json:"application_activities,omitempty"`
	ApplicationUsage      map[string]*ApplicationUsageSummary  `json:"application_usage,omitempty"`
	LastBootAt            time.Time                            `json:"last_boot_at,omitempty"`
	AutologonOnce         *AutologonOnceState                  `json:"autologon_once,omitempty"`
	AutologonSchedule     *ScheduledAutologonState             `json:"autologon_schedule,omitempty"`
	PowerUsageByDate      map[string]*PowerUsageDaily          `json:"power_usage_by_date,omitempty"`
}

// ScheduledAutologonState records which schedule armed Winlogon for the
// next boot. It contains no password.
type ScheduledAutologonState struct {
	UserID      string    `json:"user_id"`
	ScheduleID  string    `json:"schedule_id"`
	Username    string    `json:"username"`
	Domain      string    `json:"domain,omitempty"`
	ArmedBootAt time.Time `json:"armed_boot_at"`
	WindowEnds  time.Time `json:"window_ends"`
	Pending     bool      `json:"pending"`
}

// AutologonScheduleStatus reports schedule eligibility and per-profile
// counters without exposing credentials.
type AutologonScheduleStatus struct {
	ScheduleID  string              `json:"schedule_id"`
	Active      bool                `json:"active"`
	Allowed     bool                `json:"allowed"`
	Armed       bool                `json:"armed"`
	Reason      string              `json:"reason,omitempty"`
	WindowEnds  time.Time           `json:"window_ends,omitempty"`
	NextWindow  time.Time           `json:"next_window,omitempty"`
	LoginQuotas []LoginQuotaSummary `json:"login_quotas,omitempty"`
}

// AutologonOnceState tracks one manually requested automatic login.  The
// registry password remains owned by Windows and is never persisted here.
type AutologonOnceState struct {
	Username    string    `json:"username"`
	Domain      string    `json:"domain,omitempty"`
	UserID      string    `json:"user_id,omitempty"`
	ArmedBootAt time.Time `json:"armed_boot_at"`
	Pending     bool      `json:"pending"`
	QuotaPaused bool      `json:"quota_paused,omitempty"`
}

// PowerUsageDaily accumulates estimated powered-on/off time by local date.
type PowerUsageDaily struct {
	OnlineSeconds  int64 `json:"online_seconds"`
	OfflineSeconds int64 `json:"offline_seconds"`
}

// PowerPeriodSummary reports estimated computer state durations for one period.
type PowerPeriodSummary struct {
	Period         Period `json:"period"`
	OnlineSeconds  int64  `json:"online_seconds"`
	OfflineSeconds int64  `json:"offline_seconds"`
}

// LoginQuotaSummary reports the used and remaining logins for one period.
type LoginQuotaSummary struct {
	Period    Period `json:"period"`
	Limit     int    `json:"limit"`
	Used      int    `json:"used"`
	Remaining int    `json:"remaining"`
}

// AuditEvent is one append-only audit record.
type AuditEvent struct {
	Time    time.Time      `json:"time"`
	Type    string         `json:"type"`
	Actor   string         `json:"actor,omitempty"`
	UserID  string         `json:"user_id,omitempty"`
	Message string         `json:"message"`
	Fields  map[string]any `json:"fields,omitempty"`
}
