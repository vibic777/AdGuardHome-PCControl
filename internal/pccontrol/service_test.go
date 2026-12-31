package pccontrol

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/AdguardTeam/AdGuardHome/internal/version"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakePlatform struct {
	sessions      []Session
	processes     []ProcessInfo
	installedApps []InstalledApplication
	shutdowns     []int
	cancelled     int
	powerActions  []PowerActionRequest
	logoffs       []uint32
	locks         []uint32
	terminated    []uint32
	ensure        int
	accounts      []LocalAccount
	groups        []LocalGroup
	enabledSets   map[string]bool
	passwordSets  []string
	autologon     AutologonInfo
	messages      []fakeMessage
}

type fakeMessage struct {
	sessionID uint32
	title     string
	text      string
	warning   bool
}

func (p *fakePlatform) BootTime(context.Context) (time.Time, error) { return time.Now(), nil }

func (p *fakePlatform) Sessions(context.Context) ([]Session, error) {
	return append([]Session(nil), p.sessions...), nil
}

func (p *fakePlatform) Shutdown(_ context.Context, seconds int, _ string) error {
	p.shutdowns = append(p.shutdowns, seconds)
	return nil
}

func (p *fakePlatform) CancelShutdown(context.Context) error {
	p.cancelled++
	return nil
}

func (p *fakePlatform) ExecutePowerAction(_ context.Context, req *PowerActionRequest) error {
	p.powerActions = append(p.powerActions, *req)
	return nil
}

func (p *fakePlatform) LogoffSession(_ context.Context, sessionID uint32) error {
	p.logoffs = append(p.logoffs, sessionID)
	return nil
}

func (p *fakePlatform) LockSession(_ context.Context, sessionID uint32) error {
	p.locks = append(p.locks, sessionID)
	return nil
}

func (p *fakePlatform) SendSessionMessage(_ context.Context, sessionID uint32, title, message string, warning bool) error {
	p.messages = append(p.messages, fakeMessage{sessionID: sessionID, title: title, text: message, warning: warning})
	return nil
}

func (p *fakePlatform) LocalAccounts(context.Context) ([]LocalAccount, error) {
	return append([]LocalAccount(nil), p.accounts...), nil
}

func (p *fakePlatform) LocalGroups(context.Context) ([]LocalGroup, error) {
	return cloneJSON(p.groups), nil
}

func (p *fakePlatform) SetLocalAccountEnabled(_ context.Context, name string, enabled bool) error {
	if p.enabledSets == nil {
		p.enabledSets = map[string]bool{}
	}
	p.enabledSets[name] = enabled

	for i := range p.accounts {
		if p.accounts[i].Name == name {
			p.accounts[i].Enabled = enabled
		}
	}

	return nil
}

func (p *fakePlatform) SetLocalGroupMember(_ context.Context, groupName, accountName string, add bool) error {
	for i := range p.groups {
		if !strings.EqualFold(p.groups[i].Name, groupName) {
			continue
		}
		members := p.groups[i].Members[:0]
		found := false
		for _, member := range p.groups[i].Members {
			if strings.EqualFold(member.Name, accountName) || strings.EqualFold(member.Name, "CHILDPC\\"+accountName) {
				found = true
				if !add {
					continue
				}
			}
			members = append(members, member)
		}
		if add && !found {
			members = append(members, LocalGroupMember{Name: "CHILDPC\\" + accountName})
		}
		p.groups[i].Members = members
		break
	}
	return nil
}

func (p *fakePlatform) SetLocalAccountPassword(_ context.Context, name, password string) error {
	p.passwordSets = append(p.passwordSets, name)

	return nil
}

func (p *fakePlatform) FirewallRules(context.Context) ([]FirewallRule, error) {
	return []FirewallRule{{Name: "test-rule", Direction: "in", Action: "allow", Enabled: true}}, nil
}

func (p *fakePlatform) ApplyFirewallRule(context.Context, *FirewallRuleChange) error {
	return nil
}

func (p *fakePlatform) AutologonStatus(context.Context) (*AutologonInfo, error) {
	return cloneJSON(&p.autologon), nil
}

func (p *fakePlatform) SetAutologon(_ context.Context, cfg *AutologonConfig) error {
	p.autologon.Enabled = cfg.Enabled
	p.autologon.Username = cfg.Username
	p.autologon.PasswordSet = cfg.Password != "" || p.autologon.PasswordSet
	return nil
}

func (p *fakePlatform) SetAutologonEnabled(_ context.Context, enabled bool) error {
	p.autologon.Enabled = enabled
	return nil
}

func (p *fakePlatform) Processes(context.Context) ([]ProcessInfo, error) {
	return append([]ProcessInfo(nil), p.processes...), nil
}

func (p *fakePlatform) InstalledApplications(context.Context) ([]InstalledApplication, error) {
	return append([]InstalledApplication(nil), p.installedApps...), nil
}

func (p *fakePlatform) TerminateProcess(_ context.Context, pid uint32) error {
	p.terminated = append(p.terminated, pid)
	return nil
}

func (p *fakePlatform) NetworkInventory(context.Context) (*NetworkInventory, error) {
	return &NetworkInventory{}, nil
}

func (p *fakePlatform) ApplyNetworkChange(context.Context, *NetworkChange) error {
	return nil
}

func (p *fakePlatform) EnsureTasks(context.Context, string, string) error {
	p.ensure++
	return nil
}

func newTestService(t *testing.T, platform *fakePlatform, now time.Time) (s *Service) {
	t.Helper()

	dir := t.TempDir()
	store := NewStoreWithPaths(
		filepath.Join(dir, "config.json"),
		filepath.Join(dir, "state.json"),
		filepath.Join(dir, "audit.jsonl"),
	)

	return NewService(&ServiceConfig{
		Store:    store,
		Platform: platform,
		Logger:   slog.New(slog.NewTextHandler(io.Discard, nil)),
		Now:      func() time.Time { return now },
	})
}

func testUserPolicy() UserPolicy {
	return UserPolicy{
		ID:       "child",
		Username: "CHILDPC\\user",
		Enabled:  true,
		LoginLimit: LoginLimit{
			Count:  1,
			Period: PeriodDay,
		},
		Shutdown: ShutdownRule{
			Enabled: true,
			Minutes: 65,
			Comment: "test shutdown",
		},
		ExhaustedAction:       ExhaustedActionShutdown,
		ExhaustedGraceMinutes: 1,
	}
}

func TestStatusReportsCustomVersion(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)

	status := s.StatusCopy()
	require.NotEmpty(t, status.Version)
	assert.Equal(t, version.Version(), status.Version)
	assert.Contains(t, status.Version, "pccontrol")
}

func TestNormalizedConfigKeepsZeroExhaustedGrace(t *testing.T) {
	conf := defaultConfig()
	policy := testUserPolicy()
	policy.ExhaustedGraceMinutes = 0
	conf.Users = []UserPolicy{policy}

	normalized := conf.normalized()
	require.NoError(t, normalized.validate())
	assert.Equal(t, 0, normalized.Users[0].ExhaustedGraceMinutes)
}

func TestAuditLogRotation(t *testing.T) {
	dir := t.TempDir()
	auditPath := filepath.Join(dir, "audit.jsonl")
	largeLine := strings.Repeat("x", 2048) + "\n"
	require.NoError(t, os.WriteFile(auditPath, []byte(strings.Repeat(largeLine, 600)), 0o600))

	store := NewStoreWithPaths(
		filepath.Join(dir, "config.json"),
		filepath.Join(dir, "state.json"),
		auditPath,
	)
	require.NoError(t, store.AppendAudit(AuditEvent{Type: "test", Message: "new event"}))

	info, err := os.Stat(auditPath)
	require.NoError(t, err)
	assert.LessOrEqual(t, info.Size(), int64(maxAuditBytes+keepAuditBytes))

	events, err := store.ReadAudit(10)
	require.NoError(t, err)
	require.NotEmpty(t, events)
	assert.Equal(t, "test", events[len(events)-1].Type)
}

func TestPeriodStart(t *testing.T) {
	loc := time.FixedZone("test", 3*60*60)
	at := time.Date(2026, 12, 27, 15, 30, 0, 0, loc) // Sunday.

	assert.Equal(t,
		time.Date(2026, 12, 27, 0, 0, 0, 0, loc),
		periodStart(at, PeriodDay),
	)
	assert.Equal(t,
		time.Date(2026, 12, 21, 0, 0, 0, 0, loc),
		periodStart(at, PeriodWeek),
	)
	assert.Equal(t,
		time.Date(2026, 12, 1, 0, 0, 0, 0, loc),
		periodStart(at, PeriodMonth),
	)
	assert.Equal(t,
		time.Date(2026, 1, 1, 0, 0, 0, 0, loc),
		periodStart(at, PeriodYear),
	)
}

func TestLoginQuotaAndTimer(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Enabled = true
	s.config.DryRun = true
	s.config.Users = []UserPolicy{testUserPolicy()}
	s.state = newEmptyState()

	sess1 := Session{ID: 7, Username: "user", Domain: "CHILDPC", State: 0}
	s.observeLoginLocked(ctx, s.config.Users[0], sess1, now)

	st := s.state.Users["child"]
	require.NotNil(t, st)
	assert.Equal(t, 1, st.LoginCount)
	require.NotNil(t, st.Timer)
	assert.Equal(t, 65, st.Timer.Minutes)
	assert.Equal(t, now.Add(65*time.Minute), st.Timer.Deadline)

	// The same WTS session must not be counted twice.
	s.observeLoginLocked(ctx, s.config.Users[0], sess1, now.Add(time.Minute))
	assert.Equal(t, 1, st.LoginCount)

	// A new session exceeds the quota and starts the short exhausted-action timer.
	sess2 := Session{ID: 8, Username: "user", Domain: "CHILDPC", State: 0}
	s.observeLoginLocked(ctx, s.config.Users[0], sess2, now.Add(2*time.Minute))
	assert.Equal(t, 2, st.LoginCount)
	require.NotNil(t, st.Timer)
	assert.Equal(t, 1, st.Timer.Minutes)
	assert.Equal(t, "quota_exhausted", st.Timer.Reason)
}

func TestResetCounter(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Users = []UserPolicy{testUserPolicy()}
	s.state = newEmptyState()

	st := s.userStateLocked("child")
	st.LoginCount = 5
	st.CountedSessions["00000007"] = now

	err := s.ResetCounter(ctx, "child", "test")
	require.NoError(t, err)
	assert.Equal(t, 0, st.LoginCount)
	assert.Empty(t, st.CountedSessions)
	assert.Equal(t, periodStart(now, PeriodDay), st.PeriodStart)
}

func TestApplicationDenyAndProtected(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Enabled = true
	s.config.Users = []UserPolicy{testUserPolicy()}
	s.config.Applications = []ApplicationPolicy{{
		ID:      "game",
		UserID:  "child",
		Match:   "game.exe",
		Action:  ApplicationActionDeny,
		Enabled: true,
	}, {
		ID:      "explorer-deny",
		UserID:  "child",
		Match:   "explorer.exe",
		Action:  ApplicationActionDeny,
		Enabled: true,
	}}
	s.state = newEmptyState()

	sessions := []Session{{ID: 7, Username: "user", Domain: "CHILDPC", State: 0}}
	processes := []ProcessInfo{
		{PID: 100, Name: "game.exe", SessionID: 7},
		{PID: 101, Name: "explorer.exe", SessionID: 7},
	}

	s.scanApplicationsLocked(ctx, sessions, processes, now)

	assert.Equal(t, []uint32{100}, platform.terminated)
}

func TestApplicationTimeLimit(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Enabled = true
	s.config.Monitor.ScanIntervalSeconds = 70
	s.config.Users = []UserPolicy{testUserPolicy()}
	s.config.Applications = []ApplicationPolicy{{
		ID:           "game-limit",
		UserID:       "child",
		Match:        "game.exe",
		Action:       ApplicationActionTimeLimit,
		DailyMinutes: 1,
		Enabled:      true,
	}}
	s.state = newEmptyState()

	sessions := []Session{{ID: 7, Username: "user", Domain: "CHILDPC", State: 0}}
	processes := []ProcessInfo{{PID: 100, Name: "game.exe", SessionID: 7}}

	s.scanApplicationsLocked(ctx, sessions, processes, now)

	assert.Equal(t, []uint32{100}, platform.terminated)
	usage := s.state.Users["child"].AppUsage["game-limit"]
	require.NotNil(t, usage)
	assert.True(t, usage.LimitReached)
	assert.GreaterOrEqual(t, usage.UsedSeconds, 60)
}

func TestUpdateConfigAllowsSwitchingAuthMethodsButNeverBothOff(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.WindowsAuth.Enabled = true
	s.config.WindowsAuth.LegacyEnabled = true
	s.state = newEmptyState()

	updated := s.config.normalized()
	updated.WindowsAuth.Enabled = false
	updated.WindowsAuth.LegacyEnabled = true
	require.NoError(t, s.UpdateConfig(ctx, updated, "test"))
	assert.False(t, s.config.WindowsAuth.Enabled)
	assert.True(t, s.config.WindowsAuth.LegacyEnabled)

	updated.WindowsAuth.Enabled = true
	require.NoError(t, s.UpdateConfig(ctx, updated, "test"))
	updated.WindowsAuth.LegacyEnabled = false
	require.NoError(t, s.UpdateConfig(ctx, updated, "test"))
	assert.True(t, s.config.WindowsAuth.Enabled)
	assert.False(t, s.config.WindowsAuth.LegacyEnabled)

	updated.WindowsAuth.Enabled = false
	err := s.UpdateConfig(ctx, updated, "test")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "at least one web authentication method")
	assert.True(t, s.config.WindowsAuth.Enabled)
	assert.False(t, s.config.WindowsAuth.LegacyEnabled)
}
func TestSameAccount(t *testing.T) {
	assert.True(t, sameAccount("user", "CHILDPC\\user"))
	assert.True(t, sameAccount("childpc\\user", "CHILDPC\\USER"))
	assert.True(t, sameAccount(".\\user", "CHILDPC\\user"))
	assert.False(t, sameAccount("other", "CHILDPC\\user"))
	assert.False(t, sameAccount("", "CHILDPC\\user"))
}

func TestApplicationActivityAuditLifecycle(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Enabled = true
	s.config.Users = []UserPolicy{testUserPolicy()}
	s.state = newEmptyState()

	sess := Session{ID: 7, Username: "user", Domain: "CHILDPC", State: 0}
	startedAt := now.Add(-2 * time.Minute)
	proc := ProcessInfo{
		PID:       4321,
		Name:      "game.exe",
		Path:      `C:\Games\game.exe`,
		SessionID: sess.ID,
		StartedAt: startedAt,
	}

	s.scanApplicationActivityLocked([]Session{sess}, []ProcessInfo{proc}, now)
	assert.Len(t, s.state.ApplicationActivities, 1)
	require.NoError(t, s.store.SaveState(s.state))
	persistedState, err := s.store.LoadState()
	require.NoError(t, err)
	require.Len(t, persistedState.ApplicationActivities, 1)
	for _, persistedActivity := range persistedState.ApplicationActivities {
		assert.Equal(t, startedAt.UnixNano(), persistedActivity.StartedAt.UnixNano())
	}

	events, err := s.store.ReadAudit(10)
	require.NoError(t, err)
	require.Len(t, events, 1)
	assert.Equal(t, "application_started", events[0].Type)
	assert.Equal(t, "game.exe", events[0].Fields["name"])
	assert.Equal(t, true, events[0].Fields["exact_process_start"])

	s.scanApplicationActivityLocked([]Session{sess}, []ProcessInfo{proc}, now.Add(3*time.Second))
	events, err = s.store.ReadAudit(10)
	require.NoError(t, err)
	assert.Len(t, events, 1, "still-running process must not emit duplicate start events")

	finishedAt := now.Add(6 * time.Second)
	s.scanApplicationActivityLocked([]Session{sess}, nil, finishedAt)
	assert.Empty(t, s.state.ApplicationActivities)
	events, err = s.store.ReadAudit(10)
	require.NoError(t, err)
	require.Len(t, events, 2)
	assert.Equal(t, "application_finished", events[1].Type)
	assert.Equal(t, "game.exe", events[1].Fields["name"])
	assert.InDelta(t, 126, events[1].Fields["duration_seconds"], 0.01)

	usage := s.ApplicationUsage()
	require.Len(t, usage, 1)
	assert.Equal(t, "child", usage[0].UserID)
	assert.Equal(t, "game.exe", usage[0].Name)
	assert.Equal(t, startedAt.Local().Format("2006-01-02"), usage[0].Date)
	assert.Equal(t, 1, usage[0].RunCount)
	assert.Equal(t, 126, usage[0].TotalSeconds)
	assert.Equal(t, finishedAt, usage[0].LastFinishedAt)
}

func TestApplicationActivityKeyIncludesProcessStartTime(t *testing.T) {
	base := ProcessInfo{
		PID:       4321,
		Name:      "game.exe",
		Path:      `C:\Games\game.exe`,
		SessionID: 7,
		StartedAt: time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC),
	}
	reusedPID := base
	reusedPID.StartedAt = base.StartedAt.Add(time.Minute)

	assert.NotEqual(t, applicationActivityKey(base), applicationActivityKey(reusedPID))
}

func TestStartRestoresPersistedShutdownTimer(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)

	conf := defaultConfig()
	conf.Enabled = true
	conf.Monitor.Enabled = false
	conf.Watchdog.Enabled = false
	conf.Users = []UserPolicy{testUserPolicy()}
	require.NoError(t, s.store.SaveConfig(conf))

	deadline := now.Add(10 * time.Minute)
	state := newEmptyState()
	state.Users["child"] = &UserState{
		CountedSessions: map[string]time.Time{},
		AppUsage:        map[string]*AppUsageState{},
		Timer: &TimerState{
			UserID:    "child",
			StartedAt: now,
			Deadline:  deadline,
			Minutes:   10,
			Comment:   "restore me",
			Reason:    "login",
		},
	}
	require.NoError(t, s.store.SaveState(state))

	require.NoError(t, s.Start(ctx))
	t.Cleanup(func() { s.Close(ctx) })

	require.Len(t, platform.shutdowns, 1)
	assert.InDelta(t, 600, platform.shutdowns[0], 2)
}

func TestManualZeroTimerUsesPolicyDefault(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Enabled = true
	s.config.Users = []UserPolicy{testUserPolicy()}
	s.state = newEmptyState()

	require.NoError(t, s.StartTimer(ctx, "child", 0, "", "test"))

	st := s.state.Users["child"]
	require.NotNil(t, st.Timer)
	assert.Equal(t, 65, st.Timer.Minutes)
	assert.Equal(t, now.Add(65*time.Minute), st.Timer.Deadline)
}

func TestZeroExhaustedGraceIsImmediate(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Enabled = true
	s.config.DryRun = true
	policy := testUserPolicy()
	policy.ExhaustedGraceMinutes = 0
	s.config.Users = []UserPolicy{policy}
	s.state = newEmptyState()

	sess := Session{ID: 7, Username: "user", Domain: "CHILDPC", State: 0}
	s.observeLoginLocked(ctx, policy, sess, now)
	s.observeLoginLocked(ctx, policy, Session{ID: 8, Username: "user", Domain: "CHILDPC", State: 0}, now)

	st := s.state.Users["child"]
	require.NotNil(t, st.Timer)
	assert.Equal(t, 0, st.Timer.Minutes)
	assert.Equal(t, now, st.Timer.Deadline)
}

func TestPowerActionSafetyLatch(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	ctx := context.Background()

	assert.False(t, s.PowerSafetyDisarmed(), "safety must be engaged by default")
	assert.False(t, s.StatusCopy().PowerDisarmed)

	req := &PowerActionRequest{
		Action:         PowerActionShutdown,
		Force:          true,
		TimeoutSeconds: 60,
		Comment:        "test",
	}

	// Engaged latch: the action is only simulated and audited.
	result, err := s.ExecutePowerAction(ctx, req, "operator")
	require.NoError(t, err)
	assert.False(t, result.Executed)
	assert.Equal(t, "safety_latch_engaged", result.Reason)
	assert.Empty(t, platform.powerActions)

	// Disarm and execute: the action is performed and the latch re-engages.
	s.SetPowerSafety(true, "operator")
	assert.True(t, s.PowerSafetyDisarmed())

	result, err = s.ExecutePowerAction(ctx, req, "operator")
	require.NoError(t, err)
	assert.True(t, result.Executed)
	require.Len(t, platform.powerActions, 1)
	assert.Equal(t, PowerActionShutdown, platform.powerActions[0].Action)
	assert.False(t, s.PowerSafetyDisarmed(), "latch must re-engage after the action")
	assert.False(t, s.StatusCopy().PowerDisarmed)

	// A repeated attempt without a fresh disarm is simulated again.
	result, err = s.ExecutePowerAction(ctx, req, "operator")
	require.NoError(t, err)
	assert.False(t, result.Executed)
	assert.Len(t, platform.powerActions, 1)
}

func TestPowerActionAbortBypassesLatch(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	ctx := context.Background()

	result, err := s.ExecutePowerAction(ctx, &PowerActionRequest{Action: PowerActionAbort}, "operator")
	require.NoError(t, err)
	assert.True(t, result.Executed)
	require.Len(t, platform.powerActions, 1)
	assert.Equal(t, PowerActionAbort, platform.powerActions[0].Action)
	assert.False(t, s.PowerSafetyDisarmed(), "abort must not consume or toggle the latch")
}

func TestPowerActionLogoff(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{
		sessions: []Session{
			{ID: 1, Username: ""},
			{ID: 2, Username: "user", Domain: "CHILDPC"},
			{ID: 3, Username: "sadmin", Domain: "CHILDPC"},
		},
	}
	s := newTestService(t, platform, now)
	ctx := context.Background()

	s.SetPowerSafety(true, "operator")
	result, err := s.ExecutePowerAction(ctx, &PowerActionRequest{Action: PowerActionLogoff}, "operator")
	require.NoError(t, err)
	assert.True(t, result.Executed)
	assert.Equal(t, []uint32{2, 3}, result.AffectedSessions)
	assert.Equal(t, []uint32{2, 3}, platform.logoffs, "system sessions without accounts must be skipped")
	assert.Empty(t, platform.powerActions, "logoff must not go through shutdown.exe")
}

func TestPowerActionValidation(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	ctx := context.Background()

	_, err := s.ExecutePowerAction(ctx, &PowerActionRequest{Action: "bogus"}, "operator")
	require.Error(t, err)

	_, err = s.ExecutePowerAction(ctx, &PowerActionRequest{
		Action:         PowerActionReboot,
		TimeoutSeconds: -5,
	}, "operator")
	require.Error(t, err)

	_, err = s.ExecutePowerAction(ctx, &PowerActionRequest{
		Action:         PowerActionReboot,
		TimeoutSeconds: maxPowerTimeoutSeconds + 1,
	}, "operator")
	require.Error(t, err)

	assert.Empty(t, platform.powerActions)
}

func TestPowerActionLockLocksSessions(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{
		sessions: []Session{
			{ID: 1, Username: "user", State: 0},
			{ID: 2, Username: "", State: 0},
		},
	}
	s := newTestService(t, platform, now)
	require.NoError(t, s.Start(t.Context()))
	defer s.Close(t.Context())

	// Engaged latch: simulation only.
	res, err := s.ExecutePowerAction(t.Context(), &PowerActionRequest{Action: PowerActionLock}, "tester")
	require.NoError(t, err)
	assert.False(t, res.Executed)
	assert.Empty(t, platform.locks)

	// Disarmed once: lock executes for user sessions only.
	s.SetPowerSafety(true, "tester")
	res, err = s.ExecutePowerAction(t.Context(), &PowerActionRequest{Action: PowerActionLock}, "tester")
	require.NoError(t, err)
	assert.True(t, res.Executed)
	assert.Equal(t, []uint32{1}, platform.locks)
	assert.Equal(t, []uint32{1}, res.AffectedSessions)
	assert.False(t, s.PowerSafetyDisarmed(), "latch must re-engage")
}

func TestSetUserBlockedLocksImmediatelyAndPersists(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{
		sessions: []Session{
			{ID: 3, Username: "user", Domain: "CHILDPC", State: 0},
			{ID: 4, Username: "other", Domain: "CHILDPC", State: 0},
		},
	}
	s := newTestService(t, platform, now)
	require.NoError(t, s.Start(t.Context()))
	defer s.Close(t.Context())

	conf := s.ConfigCopy()
	conf.Enabled = true
	conf.Monitor.Enabled = true
	conf.DryRun = false
	conf.Users = []UserPolicy{testUserPolicy()}
	require.NoError(t, s.UpdateConfig(t.Context(), conf, "tester"))
	platform.logoffs = nil
	platform.locks = nil

	require.NoError(t, s.SetUserBlocked(t.Context(), "child", true, "tester"))
	assert.Equal(t, []uint32{3}, platform.locks, "only the blocked user's session must be locked")

	persisted := s.ConfigCopy()
	require.Len(t, persisted.Users, 1)
	assert.True(t, persisted.Users[0].Blocked)

	// Re-blocking scan must lock reconnecting sessions too.
	platform.locks = nil
	platform.sessions[0].State = 0
	s.scanOnce(t.Context())
	assert.NotEmpty(t, platform.locks)

	require.NoError(t, s.SetUserBlocked(t.Context(), "child", false, "tester"))
	assert.False(t, s.ConfigCopy().Users[0].Blocked)

	platform.locks = nil
	s.scanOnce(t.Context())
	assert.Empty(t, platform.locks, "unblocked user must not be locked")
}

func TestSetUserBlockedDryRunDoesNotLock(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{
		sessions: []Session{{ID: 3, Username: "user", Domain: "CHILDPC", State: 0}},
	}
	s := newTestService(t, platform, now)
	require.NoError(t, s.Start(t.Context()))
	defer s.Close(t.Context())

	conf := s.ConfigCopy()
	conf.DryRun = true
	conf.Users = []UserPolicy{testUserPolicy()}
	require.NoError(t, s.UpdateConfig(t.Context(), conf, "tester"))

	platform.locks = nil
	require.NoError(t, s.SetUserBlocked(t.Context(), "child", true, "tester"))
	assert.Empty(t, platform.locks, "dry run must not lock sessions")
}

func TestExhaustedActionLock(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{
		sessions: []Session{{ID: 5, Username: "user", Domain: "CHILDPC", State: 0}},
	}
	s := newTestService(t, platform, now)
	require.NoError(t, s.Start(t.Context()))
	defer s.Close(t.Context())

	policy := testUserPolicy()
	policy.ExhaustedAction = ExhaustedActionLock
	policy.LoginLimit.Count = 1

	conf := s.ConfigCopy()
	conf.Enabled = true
	conf.Monitor.Enabled = true
	conf.DryRun = false
	conf.Users = []UserPolicy{policy}
	require.NoError(t, s.UpdateConfig(t.Context(), conf, "tester"))

	// First login: counted.  Second distinct session exceeds the quota.
	platform.locks = nil
	s.scanOnce(t.Context())
	platform.sessions = append(platform.sessions, Session{ID: 6, Username: "user", Domain: "CHILDPC", State: 0})
	s.scanOnce(t.Context())
	assert.Contains(t, platform.locks, uint32(6), "quota exhaustion with lock action must lock the session")
}

func TestFirewallInventoryCaching(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	platform := &fakePlatform{}
	s := newTestService(t, platform, now)
	require.NoError(t, s.Start(t.Context()))
	defer s.Close(t.Context())

	inv, err := s.FirewallInventory(t.Context(), false)
	require.NoError(t, err)
	require.Len(t, inv.Rules, 1)
	assert.Equal(t, "test-rule", inv.Rules[0].Name)
	assert.False(t, inv.CollectedAt.IsZero())

	cached, err := s.FirewallInventory(t.Context(), false)
	require.NoError(t, err)
	assert.Equal(t, inv.CollectedAt, cached.CollectedAt)
}

func readAuditTypes(t *testing.T, s *Service) (types []string) {
	t.Helper()
	events, err := s.AuditEvents(500)
	require.NoError(t, err)
	for _, e := range events {
		types = append(types, e.Type)
	}
	return types
}

func budgetTestPolicy() UserPolicy {
	return UserPolicy{
		ID:       "child",
		Username: "CHILDPC\\user",
		Enabled:  true,
		LoginLimit: LoginLimit{
			Count:  0,
			Period: PeriodDay,
		},
		Shutdown:              ShutdownRule{Enabled: false},
		DailyMinutes:          60,
		ExhaustedAction:       ExhaustedActionLock,
		ExhaustedGraceMinutes: 1,
	}
}

func newBudgetService(t *testing.T, platform *fakePlatform) (s *Service) {
	t.Helper()

	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s = newTestService(t, platform, now)
	require.NoError(t, s.Start(t.Context()))

	conf := s.ConfigCopy()
	conf.Enabled = true
	conf.Monitor.Enabled = true
	conf.Monitor.ScanIntervalSeconds = 300
	conf.DryRun = false
	conf.Users = []UserPolicy{budgetTestPolicy()}
	require.NoError(t, s.UpdateConfig(t.Context(), conf, "tester"))

	return s
}

// rewindLastScan moves the last-scan watermark backwards so that the next
// scan accrues the given duration, simulating real time passing.
func rewindLastScan(s *Service, d time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.state.LastScanAt = s.state.LastScanAt.Add(-d)
}

func TestTimeBudgetAccruesOnlyForActiveSessions(t *testing.T) {
	platform := &fakePlatform{
		sessions: []Session{{ID: 3, Username: "user", Domain: "CHILDPC", State: 0}},
	}
	s := newBudgetService(t, platform)
	defer s.Close(t.Context())

	// Prime scan establishes the watermark; the first scan accrues nothing.
	s.scanOnce(t.Context())
	assert.Equal(t, 0, s.StatusCopy().Users[0].BudgetUsedSeconds)

	// Five minutes pass with an active session.
	rewindLastScan(s, 5*time.Minute)
	s.scanOnce(t.Context())
	assert.Equal(t, 300, s.StatusCopy().Users[0].BudgetUsedSeconds)

	// The session disconnects (locked): the budget stops consuming.
	platform.sessions[0].State = 4
	rewindLastScan(s, 5*time.Minute)
	s.scanOnce(t.Context())
	assert.Equal(t, 300, s.StatusCopy().Users[0].BudgetUsedSeconds,
		"disconnected session must not consume the budget")
}

func TestTimeBudgetExhaustionLocksAndAuditsOnce(t *testing.T) {
	platform := &fakePlatform{
		sessions: []Session{{ID: 3, Username: "user", Domain: "CHILDPC", State: 0}},
	}
	s := newBudgetService(t, platform)
	defer s.Close(t.Context())

	s.scanOnce(t.Context())

	// Consume 65 minutes of the 60-minute budget in one go — impossible in
	// practice because of the 3x-interval cap, so consume in two steps.
	rewindLastScan(s, 10*time.Minute)
	s.scanOnce(t.Context())
	rewindLastScan(s, 10*time.Minute)
	s.scanOnce(t.Context())
	assert.Equal(t, 1200, s.StatusCopy().Users[0].BudgetUsedSeconds)
	assert.Empty(t, platform.locks, "budget not yet exhausted")

	// Push past 60 minutes.
	for i := 0; i < 5; i++ {
		rewindLastScan(s, 10*time.Minute)
		s.scanOnce(t.Context())
	}

	// 2x10min priming + 5x10min loop = 4200 seconds against the 3600s budget.
	assert.Equal(t, 4200, s.StatusCopy().Users[0].BudgetUsedSeconds)
	require.NotEmpty(t, platform.locks, "over-budget active session must be locked")
	// Enforcement repeats on every scan while the session stays active — the
	// fake platform does not disconnect it like real tsdiscon would.
	assert.Equal(t, uint32(3), platform.locks[0])

	// The exhaustion audit entry is written once per day, not on every scan.
	events := readAuditTypes(t, s)
	count := 0
	for _, e := range events {
		if e == "time_budget_exhausted" {
			count++
		}
	}
	assert.Equal(t, 1, count, "exhaustion audit must fire exactly once per day")
}

func TestTimeBudgetCapRejectsClockJumps(t *testing.T) {
	platform := &fakePlatform{
		sessions: []Session{{ID: 3, Username: "user", Domain: "CHILDPC", State: 0}},
	}
	s := newBudgetService(t, platform)
	defer s.Close(t.Context())

	s.scanOnce(t.Context())

	// A jump far beyond three scan intervals must accrue nothing.
	rewindLastScan(s, 24*time.Hour)
	s.scanOnce(t.Context())
	assert.Equal(t, 0, s.StatusCopy().Users[0].BudgetUsedSeconds)
}

func TestGrantMinutesExtendsBudgetAndLiftsEnforcement(t *testing.T) {
	platform := &fakePlatform{
		sessions: []Session{{ID: 3, Username: "user", Domain: "CHILDPC", State: 0}},
	}
	s := newBudgetService(t, platform)
	defer s.Close(t.Context())

	s.scanOnce(t.Context())

	// Exhaust the budget.
	for i := 0; i < 7; i++ {
		rewindLastScan(s, 10*time.Minute)
		s.scanOnce(t.Context())
	}
	require.NotEmpty(t, platform.locks)

	// Grant 30 minutes: bonus is visible in status and persisted.
	require.NoError(t, s.GrantMinutes(t.Context(), "child", 30, "tester"))
	us := s.StatusCopy().Users[0]
	assert.Equal(t, 30, us.BudgetBonusMinutes)
	assert.Equal(t, 90, us.BudgetTotalMinutes)
	assert.Positive(t, us.BudgetRemainSeconds)

	// The next scan does not lock any more because consumed < total again.
	platform.locks = nil
	rewindLastScan(s, 5*time.Minute)
	s.scanOnce(t.Context())
	assert.Empty(t, platform.locks, "granted time must lift the enforcement")

	// Consumed time keeps accruing against the extended budget.
	assert.Equal(t, 4200+300, s.StatusCopy().Users[0].BudgetUsedSeconds)

	// Validation: zero, negative and absurd grants are rejected.
	assert.Error(t, s.GrantMinutes(t.Context(), "child", 0, "tester"))
	assert.Error(t, s.GrantMinutes(t.Context(), "child", 721, "tester"))
	assert.Error(t, s.GrantMinutes(t.Context(), "unknown-user", 30, "tester"))

	events := readAuditTypes(t, s)
	assert.Contains(t, events, "time_granted")
}

func TestDailyMinutesValidation(t *testing.T) {
	platform := &fakePlatform{}
	s := newBudgetService(t, platform)
	defer s.Close(t.Context())

	conf := s.ConfigCopy()
	conf.Users[0].DailyMinutes = 1441
	assert.Error(t, s.UpdateConfig(t.Context(), conf, "tester"))

	conf.Users[0].DailyMinutes = -5
	assert.Error(t, s.UpdateConfig(t.Context(), conf, "tester"))

	conf.Users[0].DailyMinutes = 120
	assert.NoError(t, s.UpdateConfig(t.Context(), conf, "tester"))
}

func TestBudgetStateSurvivesServiceRestart(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)

	platform := &fakePlatform{
		sessions: []Session{{ID: 3, Username: "user", Domain: "CHILDPC", State: 0}},
	}

	newSvc := func() *Service {
		return NewService(&ServiceConfig{
			Store: NewStoreWithPaths(
				filepath.Join(dir, "config.json"),
				filepath.Join(dir, "state.json"),
				filepath.Join(dir, "audit.jsonl"),
			),
			Platform: platform,
			Logger:   slog.New(slog.NewTextHandler(io.Discard, nil)),
			Now:      func() time.Time { return now },
		})
	}

	s := newSvc()
	require.NoError(t, s.Start(t.Context()))
	conf := s.ConfigCopy()
	conf.Enabled = true
	conf.Monitor.Enabled = true
	conf.Monitor.ScanIntervalSeconds = 300
	conf.DryRun = false
	conf.Users = []UserPolicy{budgetTestPolicy()}
	require.NoError(t, s.UpdateConfig(t.Context(), conf, "tester"))

	s.scanOnce(t.Context())
	rewindLastScan(s, 10*time.Minute)
	s.scanOnce(t.Context())
	require.Equal(t, 600, s.StatusCopy().Users[0].BudgetUsedSeconds)
	s.Close(t.Context())

	// A new service over the same store files must see the consumed time —
	// this is the power-loss persistence guarantee.
	s2 := newSvc()
	require.NoError(t, s2.Start(t.Context()))
	defer s2.Close(t.Context())
	assert.Equal(t, 600, s2.StatusCopy().Users[0].BudgetUsedSeconds)
}

func TestSetAccountEnabledTogglesAndAudits(t *testing.T) {
	platform := &fakePlatform{
		accounts: []LocalAccount{
			{Name: "admin1", Enabled: true, IsAdmin: true},
			{Name: "child", Enabled: false, IsAdmin: false},
		},
	}
	s := newTestService(t, platform, time.Now())
	s.config = &Config{}

	err := s.SetAccountEnabled(context.Background(), "child", true, "tester")
	if err != nil {
		t.Fatalf("enable account: %v", err)
	}
	if !platform.enabledSets["child"] {
		t.Fatal("expected platform enable call for child")
	}

	types := readAuditTypes(t, s)
	found := false
	for _, typ := range types {
		if typ == "account_enabled" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected account_enabled audit event, got %v", types)
	}
}

func TestSetAccountEnabledRefusesLastAdmin(t *testing.T) {
	platform := &fakePlatform{
		accounts: []LocalAccount{
			{Name: "admin1", Enabled: true, IsAdmin: true},
			{Name: "child", Enabled: true, IsAdmin: false},
		},
	}
	s := newTestService(t, platform, time.Now())
	s.config = &Config{}

	err := s.SetAccountEnabled(context.Background(), "admin1", false, "tester")
	if err == nil {
		t.Fatal("expected refusal to disable the last enabled administrator")
	}
	if platform.enabledSets["admin1"] {
		t.Fatal("platform must not be called for the refused disable")
	}

	// A second enabled admin lifts the protection.
	platform.accounts = append(platform.accounts, LocalAccount{Name: "admin2", Enabled: true, IsAdmin: true})
	if err = s.SetAccountEnabled(context.Background(), "admin1", false, "tester"); err != nil {
		t.Fatalf("disable with backup admin present: %v", err)
	}
}

func TestSetAccountEnabledUnknownAccount(t *testing.T) {
	platform := &fakePlatform{
		accounts: []LocalAccount{{Name: "child", Enabled: true}},
	}
	s := newTestService(t, platform, time.Now())
	s.config = &Config{}

	if err := s.SetAccountEnabled(context.Background(), "ghost", true, "tester"); err == nil {
		t.Fatal("expected error for unknown account")
	}
}

func TestSetAccountPasswordNeverAuditsPassword(t *testing.T) {
	platform := &fakePlatform{
		accounts: []LocalAccount{{Name: "child", Enabled: true}},
	}
	s := newTestService(t, platform, time.Now())
	s.config = &Config{}

	secret := "super-secret-password"
	err := s.SetAccountPassword(context.Background(), "child", secret, "tester")
	if err != nil {
		t.Fatalf("set password: %v", err)
	}
	if len(platform.passwordSets) != 1 || platform.passwordSets[0] != "child" {
		t.Fatalf("expected one platform password call for child, got %v", platform.passwordSets)
	}

	types := readAuditTypes(t, s)
	found := false
	for _, typ := range types {
		if typ == "account_password_set" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected account_password_set audit event, got %v", types)
	}

	// The audit events must never contain the password itself.
	events, aerr := s.AuditEvents(500)
	if aerr != nil {
		t.Fatalf("read audit: %v", aerr)
	}
	serialized, merr := json.Marshal(events)
	if merr != nil {
		t.Fatalf("marshal audit: %v", merr)
	}
	if strings.Contains(string(serialized), secret) {
		t.Fatal("password leaked into the audit log")
	}

	if err = s.SetAccountPassword(context.Background(), "child", "", "tester"); err == nil {
		t.Fatal("expected error for empty password")
	}
}

func TestAccountActionsDryRun(t *testing.T) {
	platform := &fakePlatform{
		accounts: []LocalAccount{
			{Name: "admin1", Enabled: true, IsAdmin: true},
			{Name: "child", Enabled: false},
		},
	}
	s := newTestService(t, platform, time.Now())
	s.config = &Config{DryRun: true}

	if err := s.SetAccountEnabled(context.Background(), "child", true, "tester"); err != nil {
		t.Fatalf("dry-run enable: %v", err)
	}
	if err := s.SetAccountPassword(context.Background(), "child", "secret", "tester"); err != nil {
		t.Fatalf("dry-run password: %v", err)
	}

	if len(platform.enabledSets) != 0 || len(platform.passwordSets) != 0 {
		t.Fatal("platform must not be mutated in dry run")
	}

	types := readAuditTypes(t, s)
	dry := 0
	for _, typ := range types {
		if typ == "account_dry_run" {
			dry++
		}
	}
	if dry != 2 {
		t.Fatalf("expected 2 account_dry_run events, got %d in %v", dry, types)
	}
}
