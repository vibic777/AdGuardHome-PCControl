package pccontrol

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/netip"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/AdguardTeam/AdGuardHome/internal/version"
)

// ServiceConfig is the configuration of Service.
type ServiceConfig struct {
	// Store persists configuration, state, and audit events. It must not be nil.
	Store *Store

	// Platform performs operating-system operations. It must not be nil.
	Platform Platform

	// Logger is used for service logs. It must not be nil.
	Logger *slog.Logger

	// Now optionally overrides time source for tests.
	Now func() time.Time
}

// Service is the PC Control policy engine.
type Service struct {
	store    *Store
	platform Platform
	logger   *slog.Logger
	now      func() time.Time

	mu            sync.Mutex
	config        *Config
	state         *State
	lastSessions  []Session
	lastProcesses []ProcessInfo
	terminated    map[string]time.Time

	// powerDisarmed is the one-shot manual power action safety latch.  It is
	// deliberately kept only in memory: a service restart always re-engages
	// the safety.
	powerDisarmed bool

	// firewallCache is the most recent read-only firewall inventory snapshot.
	firewallCache *FirewallInventory

	// notifiedSent dedupes delivered session notifications.  Keys are
	// kind/userID/sessionID/timerStartedUnix[/minutes]; entries are pruned
	// when their timer disappears so a restarted timer notifies again.
	notifiedSent map[string]bool

	cancel context.CancelFunc
	wg     sync.WaitGroup
}

// NewService returns a new service. Start must be called before use.
func NewService(conf *ServiceConfig) (s *Service) {
	now := conf.Now
	if now == nil {
		now = time.Now
	}

	return &Service{
		store:        conf.Store,
		platform:     conf.Platform,
		logger:       conf.Logger,
		now:          now,
		config:       defaultConfig(),
		state:        newEmptyState(),
		terminated:   map[string]time.Time{},
		notifiedSent: map[string]bool{},
	}
}

// Start loads persistent data and starts monitor loops.
func (s *Service) Start(ctx context.Context) (err error) {
	conf, err := s.store.LoadConfig()
	if err != nil {
		return err
	}

	state, err := s.store.LoadState()
	if err != nil {
		return err
	}

	s.mu.Lock()
	s.config = conf.normalized()
	s.state = state
	if s.config.Enabled {
		// A service restart must not silently cancel an already requested
		// shutdown.  Re-apply the earliest persisted timer; when it expired
		// while the service was down this schedules the action immediately.
		if restoreErr := s.applySystemShutdownLocked(ctx); restoreErr != nil {
			s.logger.Error("restoring pccontrol shutdown timer", "error", restoreErr)
		}
	}
	s.mu.Unlock()
	if err := s.reconcileManagedAutologon(ctx, "service_start"); err != nil {
		s.logger.Error("reconciling managed automatic logon at startup", "error", err)
	}

	runCtx, cancel := context.WithCancel(context.Background())
	s.mu.Lock()
	s.cancel = cancel
	s.mu.Unlock()

	s.appendAudit(AuditEvent{
		Type:    "service_started",
		Message: "PC Control service started",
		Fields: map[string]any{
			"enabled": conf.Enabled,
			"dry_run": conf.DryRun,
		},
	})

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.monitorLoop(runCtx)
	}()

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.watchdogLoop(runCtx)
	}()

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.notificationLoop(runCtx)
	}()

	return nil
}

// Close stops loops and persists state.
func (s *Service) Close(_ context.Context) {
	s.mu.Lock()
	cancel := s.cancel
	s.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	s.wg.Wait()

	s.mu.Lock()
	state := s.state
	s.mu.Unlock()
	if state != nil {
		if err := s.store.SaveState(state); err != nil {
			s.logger.Error("saving pccontrol state", "error", err)
		}
	}

	s.appendAudit(AuditEvent{
		Type:    "service_stopped",
		Message: "PC Control service stopped",
	})
}

func (s *Service) monitorLoop(ctx context.Context) {
	for {
		s.scanOnce(ctx)

		s.mu.Lock()
		conf := s.config
		oneShotPending := s.state.AutologonOnce != nil && s.state.AutologonOnce.Pending
		s.mu.Unlock()
		interval := time.Duration(conf.Monitor.ScanIntervalSeconds) * time.Second
		if interval < time.Second {
			interval = time.Second
		}
		for _, user := range conf.Users {
			if user.AutologonManaged {
				interval = min(interval, 5*time.Second)
				break
			}
		}
		if oneShotPending {
			interval = min(interval, 5*time.Second)
		}

		select {
		case <-ctx.Done():
			return
		case <-time.After(interval):
		}
	}
}

func (s *Service) watchdogLoop(ctx context.Context) {
	for {
		s.mu.Lock()
		conf := s.config
		s.mu.Unlock()

		if conf.Enabled && conf.Watchdog.Enabled {
			if err := s.platform.EnsureTasks(ctx, conf.Watchdog.MainTaskName, conf.Watchdog.WatchdogTaskName); err != nil {
				s.logger.Error("ensuring pccontrol tasks", "error", err)
				s.appendAudit(AuditEvent{
					Type:    "watchdog_error",
					Message: "failed to ensure scheduled tasks",
					Fields:  map[string]any{"error": err.Error()},
				})
			}
		}

		interval := time.Duration(conf.Watchdog.RepairIntervalSeconds) * time.Second
		if interval < 10*time.Second {
			interval = 10 * time.Second
		}

		select {
		case <-ctx.Done():
			return
		case <-time.After(interval):
		}
	}
}

func (s *Service) scanOnce(ctx context.Context) {
	s.mu.Lock()
	conf := s.config
	s.mu.Unlock()

	if !conf.Enabled || !conf.Monitor.Enabled {
		return
	}

	sessions, err := s.platform.Sessions(ctx)
	if err != nil {
		s.logger.Error("enumerating sessions", "error", err)
		return
	}

	processes, err := s.platform.Processes(ctx)
	if err != nil {
		s.logger.Error("enumerating processes", "error", err)
		processes = nil
	}

	now := s.now()
	bootAt, bootErr := s.platform.BootTime(ctx)
	if bootErr != nil {
		s.logger.Debug("reading Windows boot time", "error", bootErr)
	}

	elapsed := time.Duration(0)

	s.mu.Lock()
	bootChanged := false
	if !bootAt.IsZero() {
		// Windows commonly reuses the same WTS session ID after a reboot.
		// Drop only the per-session deduplication markers so this boot's
		// autologon is counted again; keep each period's accumulated Count.
		bootChanged = s.state.LastBootAt.IsZero() || bootAt.After(s.state.LastBootAt.Add(5*time.Second))
		if bootChanged {
			for _, userState := range s.state.Users {
				userState.CountedSessions = map[string]time.Time{}
				for _, quota := range userState.LoginQuotas {
					if quota != nil {
						quota.CountedSessions = map[string]time.Time{}
					}
				}
				for _, periods := range userState.ScheduleLoginQuotas {
					for _, quota := range periods {
						if quota != nil {
							quota.CountedSessions = map[string]time.Time{}
						}
					}
				}
			}
		}
		if !s.state.LastBootAt.IsZero() && bootAt.Sub(s.state.LastBootAt) > time.Minute &&
			!s.state.LastScanAt.IsZero() && bootAt.After(s.state.LastScanAt) {
			s.addPowerDurationLocked(s.state.LastScanAt, bootAt, false)
		}
		s.state.LastBootAt = bootAt
	}
	if !s.state.LastScanAt.IsZero() {
		elapsed = now.Sub(s.state.LastScanAt)
		// Guard against clock jumps: legitimate elapsed time is about one
		// scan interval, so anything beyond three intervals is a clock
		// artifact and must not accrue.
		cap3x := time.Duration(conf.Monitor.ScanIntervalSeconds) * 3 * time.Second
		if cap3x < time.Minute {
			cap3x = time.Minute
		}
		if elapsed < 0 || elapsed > cap3x {
			elapsed = 0
		}
	}
	if elapsed > 0 {
		s.addPowerDurationLocked(now.Add(-elapsed), now, true)
	}
	s.state.LastScanAt = now

	s.scanSessionsLocked(ctx, sessions, now)
	s.consumeOneShotAutologonLocked(ctx, sessions, bootAt)
	s.consumeScheduledAutologonLocked(ctx, sessions, bootAt, now)
	s.scanApplicationActivityLocked(sessions, processes, now)
	s.scanApplicationsLocked(ctx, sessions, processes, now)
	s.scanBudgetsLocked(ctx, sessions, now, elapsed)
	s.lastSessions = append([]Session(nil), sessions...)
	s.lastProcesses = append([]ProcessInfo(nil), processes...)
	state := s.state
	s.mu.Unlock()

	if err := s.store.SaveState(state); err != nil {
		s.logger.Error("saving pccontrol state", "error", err)
	}
	if err := s.reconcileManagedAutologon(ctx, "quota_scan"); err != nil {
		s.logger.Error("reconciling managed automatic logon", "error", err)
	}
}

// loginQuotaAllowsAutologon returns true while every configured login quota
// still has room. A stale period is treated as a reset even before the next
// session is observed, which is what re-enables autologon on a new day.
func loginQuotaAllowsAutologon(policy UserPolicy, st *UserState, now time.Time) (allowed bool) {
	if policy.LoginLimit.Daily <= 0 {
		return false
	}
	limits := []struct {
		period Period
		limit  int
	}{
		{PeriodDay, policy.LoginLimit.Daily},
		{PeriodWeek, policy.LoginLimit.Weekly},
		{PeriodMonth, policy.LoginLimit.Monthly},
		{PeriodYear, policy.LoginLimit.Yearly},
	}
	for _, item := range limits {
		if item.limit <= 0 || st == nil {
			continue
		}
		quota := st.LoginQuotas[item.period]
		if quota == nil || !quota.PeriodStart.Equal(periodStart(now, item.period)) {
			continue
		}
		if quota.Count >= item.limit {
			return false
		}
	}
	return true
}

// reconcileManagedAutologon applies the selected user's quota to the single
// machine-wide Windows AutoAdminLogon flag. The registry password is retained
// when the flag is turned off so it can be restored after a quota reset.
func (s *Service) reconcileManagedAutologon(ctx context.Context, reason string) (err error) {
	s.mu.Lock()
	var policy *UserPolicy
	var userState *UserState
	oneShot := cloneJSON(s.state.AutologonOnce)
	for i := range s.config.Users {
		if s.config.Users[i].AutologonManaged {
			copy := s.config.Users[i]
			policy = &copy
			userState = cloneJSON(s.state.Users[copy.ID])
			break
		}
	}
	globalEnabled := s.config.Enabled
	now := s.now()
	s.mu.Unlock()
	if policy == nil {
		return nil
	}

	status, err := s.platform.AutologonStatus(ctx)
	if err != nil {
		return err
	}
	if status.PasswordSet && (policy.Username != "" && !sameAccount(policy.Username, status.Domain+"\\"+status.Username)) {
		s.mu.Lock()
		for i := range s.config.Users {
			candidate := s.config.Users[i]
			if candidate.AutologonManaged && sameAccount(candidate.Username, status.Domain+"\\"+status.Username) {
				policy = &candidate
				userState = cloneJSON(s.state.Users[candidate.ID])
				break
			}
		}
		s.mu.Unlock()
	}
	domainUser := policy.Username
	if i := strings.IndexAny(domainUser, "\\/"); i >= 0 {
		domainUser = domainUser[i+1:]
	}
	if !status.PasswordSet || !strings.EqualFold(status.Username, domainUser) ||
		(strings.ContainsAny(policy.Username, "\\/") && !sameAccount(policy.Username, status.Domain+"\\"+status.Username)) {
		if reason != "quota_scan" {
			err = fmt.Errorf("managed automatic logon is configured for a different account or has no stored password")
			s.appendAudit(AuditEvent{Type: "autologon_conflict", UserID: policy.ID, Message: "managed automatic logon does not match the selected account", Fields: map[string]any{"reason": reason, "configured_user": status.Domain + "\\" + status.Username}})
			return err
		}
		return nil
	}

	var selectedSchedule *AutologonSchedule
	var windowEnd time.Time
	if len(policy.AutologonSchedules) > 0 {
		selectedSchedule, windowEnd = activeAutologonSchedule(*policy, now)
	}
	desired := globalEnabled && policy.Enabled
	if len(policy.AutologonSchedules) > 0 {
		desired = desired && selectedSchedule != nil && scheduleQuotaAllows(*selectedSchedule, userState, now)
	} else {
		desired = desired && loginQuotaAllowsAutologon(*policy, userState, now)
	}
	if oneShot != nil {
		if oneShot.QuotaPaused {
			return nil
		}
		if oneShot.Pending {
			desired = globalEnabled
		}
	}
	armScheduled := func() {
		if selectedSchedule == nil || !desired {
			return
		}
		bootAt, _ := s.platform.BootTime(ctx)
		domain := status.Domain
		if i := strings.IndexAny(policy.Username, "\\/"); i >= 0 {
			domain = policy.Username[:i]
		}
		s.mu.Lock()
		current := s.state.AutologonSchedule
		changed := current == nil || !current.Pending || current.UserID != policy.ID || current.ScheduleID != selectedSchedule.ID
		if changed {
			s.state.AutologonSchedule = &ScheduledAutologonState{UserID: policy.ID, ScheduleID: selectedSchedule.ID, Username: status.Username, Domain: domain, ArmedBootAt: bootAt, WindowEnds: windowEnd, Pending: true}
		}
		state := cloneJSON(s.state)
		s.mu.Unlock()
		if changed {
			if saveErr := s.store.SaveState(state); saveErr != nil {
				s.logger.Error("saving scheduled automatic logon state", "error", saveErr)
			}
		}
	}
	if status.Enabled == desired {
		armScheduled()
		return nil
	}
	if err = s.platform.SetAutologonEnabled(ctx, desired); err != nil {
		s.appendAudit(AuditEvent{Type: "autologon_error", UserID: policy.ID, Message: "failed to update automatic logon from quota", Fields: map[string]any{"enabled": desired, "reason": reason, "error": err.Error()}})
		return err
	}
	if selectedSchedule != nil && desired {
		armScheduled()
	} else if !desired {
		s.mu.Lock()
		s.state.AutologonSchedule = nil
		s.mu.Unlock()
	}
	s.appendAudit(AuditEvent{Type: "autologon_quota_updated", UserID: policy.ID, Message: "automatic logon updated from login quota", Fields: map[string]any{"enabled": desired, "reason": reason}})
	return nil
}

// consumeScheduledAutologonLocked counts a successful scheduled Winlogon
// session once per profile and disables automatic logon after it is consumed.
func (s *Service) consumeScheduledAutologonLocked(ctx context.Context, sessions []Session, bootAt, now time.Time) {
	armed := s.state.AutologonSchedule
	if armed == nil || !armed.Pending {
		return
	}
	if bootAt.IsZero() {
		return
	}
	bootChanged := bootAt.After(armed.ArmedBootAt.Add(5 * time.Second))
	for _, sess := range sessions {
		if !bootChanged {
			break
		}
		if sess.Username == "" || !isUserSessionState(sess.State) || !sameAccount(armed.Domain+"\\"+armed.Username, sess.Account()) {
			continue
		}
		policy, ok := s.userPolicyLocked(armed.UserID)
		if !ok {
			s.state.AutologonSchedule = nil
			return
		}
		var profile *AutologonSchedule
		for i := range policy.AutologonSchedules {
			if policy.AutologonSchedules[i].ID == armed.ScheduleID {
				profile = &policy.AutologonSchedules[i]
				break
			}
		}
		if profile == nil {
			s.state.AutologonSchedule = nil
			return
		}
		st := s.userStateLocked(policy.ID)
		if st.ScheduleLoginQuotas[profile.ID] == nil {
			st.ScheduleLoginQuotas[profile.ID] = map[Period]*LoginQuotaState{}
		}
		for _, item := range []struct {
			period Period
			limit  int
		}{{PeriodDay, profile.LoginLimit.Daily}, {PeriodWeek, profile.LoginLimit.Weekly}, {PeriodMonth, profile.LoginLimit.Monthly}, {PeriodYear, profile.LoginLimit.Yearly}} {
			if item.limit <= 0 {
				continue
			}
			quota := st.ScheduleLoginQuotas[profile.ID][item.period]
			if quota == nil {
				quota = &LoginQuotaState{}
				st.ScheduleLoginQuotas[profile.ID][item.period] = quota
			}
			start := periodStart(now, item.period)
			if !quota.PeriodStart.Equal(start) {
				quota.Count = 0
				quota.PeriodStart = start
				quota.CountedSessions = map[string]time.Time{}
			}
			if quota.CountedSessions == nil {
				quota.CountedSessions = map[string]time.Time{}
			}
			if _, counted := quota.CountedSessions[sessionKey(sess.ID)]; !counted {
				quota.Count++
				quota.CountedSessions[sessionKey(sess.ID)] = now
			}
		}
		if !s.config.DryRun {
			if err := s.platform.SetAutologonEnabled(ctx, false); err != nil {
				s.logger.Error("disabling scheduled automatic logon after sign-in", "error", err)
				return
			}
		}
		s.state.AutologonSchedule = nil
		s.appendAudit(AuditEvent{Type: "scheduled_autologon_consumed", UserID: policy.ID, Message: "scheduled automatic logon consumed", Fields: map[string]any{"schedule_id": profile.ID, "session_id": sess.ID}})
		return
	}
	if !armed.WindowEnds.IsZero() && !now.Before(armed.WindowEnds) {
		if !s.config.DryRun {
			if err := s.platform.SetAutologonEnabled(ctx, false); err != nil {
				s.logger.Error("disabling expired scheduled automatic logon", "error", err)
				return
			}
		}
		s.state.AutologonSchedule = nil
	}
}

// consumeOneShotAutologonLocked turns AutoAdminLogon back off after the
// requested account has signed in during a later Windows boot.  For a
// quota-managed account, the pause remains until the operator resumes quota
// control explicitly.
func (s *Service) consumeOneShotAutologonLocked(ctx context.Context, sessions []Session, bootAt time.Time) {
	once := s.state.AutologonOnce
	if once == nil || !once.Pending || bootAt.IsZero() ||
		!bootAt.After(once.ArmedBootAt.Add(5*time.Second)) {
		return
	}

	for _, sess := range sessions {
		account := once.Username
		if once.Domain != "" {
			account = once.Domain + "\\" + once.Username
		}
		if sess.Username == "" || !isUserSessionState(sess.State) ||
			!sameAccount(account, sess.Account()) {
			continue
		}

		if s.config.DryRun {
			s.appendAudit(AuditEvent{
				Type:    "autologon_once_dry_run",
				UserID:  once.UserID,
				Message: "dry run: one-time automatic logon would be disabled after sign-in",
				Fields:  map[string]any{"username": once.Username, "session_id": sess.ID},
			})

			return
		}

		if err := s.platform.SetAutologonEnabled(ctx, false); err != nil {
			s.logger.Error("disabling one-time automatic logon after sign-in", "user", once.UserID, "error", err)
			s.appendAudit(AuditEvent{
				Type:    "autologon_once_error",
				UserID:  once.UserID,
				Message: "failed to disable one-time automatic logon after sign-in",
				Fields:  map[string]any{"error": err.Error()},
			})

			return
		}

		if once.UserID != "" {
			*once = AutologonOnceState{
				Username:    once.Username,
				Domain:      once.Domain,
				UserID:      once.UserID,
				QuotaPaused: true,
			}
		} else {
			s.state.AutologonOnce = nil
		}
		s.appendAudit(AuditEvent{
			Type:    "autologon_once_consumed",
			UserID:  once.UserID,
			Message: "one-time automatic logon disabled after sign-in",
			Fields:  map[string]any{"username": once.Username, "session_id": sess.ID},
		})

		return
	}
}

func isUserSessionState(state uint32) (ok bool) {
	// WTSActive, WTSConnected, and WTSDisconnected are real user sessions.
	return state == 0 || state == 1 || state == 4
}

func (s *Service) scanSessionsLocked(ctx context.Context, sessions []Session, now time.Time) {
	for _, sess := range sessions {
		if sess.Username == "" || !isUserSessionState(sess.State) {
			continue
		}

		account := sess.Account()
		for _, policy := range s.config.Users {
			if !policy.Enabled || !sameAccount(policy.Username, account) {
				continue
			}

			s.observeLoginLocked(ctx, policy, sess, now)
			s.enforceBlockedLocked(ctx, policy, sess)
		}
	}
	for _, policy := range s.config.Users {
		st := s.state.Users[policy.ID]
		if st == nil {
			continue
		}
		active := map[string]bool{}
		for _, sess := range sessions {
			if sess.Username != "" && isUserSessionState(sess.State) && sameAccount(policy.Username, sess.Account()) {
				active[sessionKey(sess.ID)] = true
			}
		}
		for key := range st.CountedSessions {
			if !active[key] {
				delete(st.CountedSessions, key)
			}
		}
		for _, quota := range st.LoginQuotas {
			for key := range quota.CountedSessions {
				if !active[key] {
					delete(quota.CountedSessions, key)
				}
			}
		}
	}
}

// enforceBlockedLocked locks active sessions of a blocked user.  Locking
// disconnects the session to the logon screen while applications keep
// running, so an enforced break never destroys application progress.  Already
// disconnected sessions need no action, which makes the enforcement
// self-throttling: each new active session is locked exactly once.
func (s *Service) enforceBlockedLocked(ctx context.Context, policy UserPolicy, sess Session) {
	if !policy.Blocked {
		return
	}

	// Only WTSActive and WTSConnected sessions can be locked; disconnected
	// ones already sit at the logon screen.
	if sess.State != 0 && sess.State != 1 {
		return
	}

	if s.config.DryRun {
		s.appendAudit(AuditEvent{
			Type:    "lock_dry_run",
			UserID:  policy.ID,
			Message: "dry run: session would be locked (user is blocked)",
			Fields:  map[string]any{"session_id": sess.ID},
		})

		return
	}

	err := s.platform.LockSession(ctx, sess.ID)
	if err != nil {
		s.appendAudit(AuditEvent{
			Type:    "lock_error",
			UserID:  policy.ID,
			Message: "failed to lock session of blocked user",
			Fields:  map[string]any{"session_id": sess.ID, "error": err.Error()},
		})

		return
	}

	s.appendAudit(AuditEvent{
		Type:    "session_locked",
		UserID:  policy.ID,
		Message: "session locked because the user is blocked",
		Fields:  map[string]any{"session_id": sess.ID},
	})
}

func (s *Service) observeLoginLocked(
	ctx context.Context,
	policy UserPolicy,
	sess Session,
	now time.Time,
) {
	st := s.userStateLocked(policy.ID)
	currentStart := periodStart(now, policy.LoginLimit.Period)
	key := sessionKey(sess.ID)
	newSession := false
	if !st.PeriodStart.Equal(currentStart) {
		_, wasActive := st.CountedSessions[key]
		st.PeriodStart = currentStart
		st.LoginCount = 0
		st.CountedSessions = map[string]time.Time{}
		if wasActive {
			st.CountedSessions[key] = now
		}
	}
	if _, ok := st.CountedSessions[key]; !ok {
		st.CountedSessions[key] = now
		st.LoginCount++
		newSession = true
	}
	activeSchedule, _ := activeAutologonSchedule(policy, now)
	if len(policy.AutologonSchedules) > 0 && activeSchedule != nil {
		if st.ScheduleLoginQuotas[activeSchedule.ID] == nil {
			st.ScheduleLoginQuotas[activeSchedule.ID] = map[Period]*LoginQuotaState{}
		}
		for _, item := range []struct {
			period Period
			limit  int
		}{{PeriodDay, activeSchedule.LoginLimit.Daily}, {PeriodWeek, activeSchedule.LoginLimit.Weekly}, {PeriodMonth, activeSchedule.LoginLimit.Monthly}, {PeriodYear, activeSchedule.LoginLimit.Yearly}} {
			if item.limit <= 0 {
				continue
			}
			quota := st.ScheduleLoginQuotas[activeSchedule.ID][item.period]
			if quota == nil {
				quota = &LoginQuotaState{}
				st.ScheduleLoginQuotas[activeSchedule.ID][item.period] = quota
			}
			start := periodStart(now, item.period)
			if !quota.PeriodStart.Equal(start) {
				quota.Count = 0
				quota.PeriodStart = start
				quota.CountedSessions = map[string]time.Time{}
			}
			if quota.CountedSessions == nil {
				quota.CountedSessions = map[string]time.Time{}
			}
			if _, counted := quota.CountedSessions[key]; !counted {
				quota.CountedSessions[key] = now
				quota.Count++
			}
		}
	}

	limits := []struct {
		period Period
		limit  int
	}{
		{PeriodDay, policy.LoginLimit.Daily},
		{PeriodWeek, policy.LoginLimit.Weekly},
		{PeriodMonth, policy.LoginLimit.Monthly},
		{PeriodYear, policy.LoginLimit.Yearly},
	}
	quotaExceeded := false
	if st.LoginQuotas == nil {
		st.LoginQuotas = map[Period]*LoginQuotaState{}
	}
	for _, item := range limits {
		if len(policy.AutologonSchedules) > 0 {
			continue
		}
		if item.limit <= 0 {
			continue
		}
		quota := st.LoginQuotas[item.period]
		if quota == nil {
			quota = &LoginQuotaState{CountedSessions: map[string]time.Time{}}
			st.LoginQuotas[item.period] = quota
		}
		if quota.CountedSessions == nil {
			quota.CountedSessions = map[string]time.Time{}
		}
		start := periodStart(now, item.period)
		if !quota.PeriodStart.Equal(start) {
			quota.PeriodStart = start
			quota.Count = 0
		}
		if _, counted := quota.CountedSessions[key]; !counted {
			quota.CountedSessions[key] = now
			quota.Count++
			newSession = true
		}
		if quota.Count > item.limit {
			quotaExceeded = true
		}
	}
	if !newSession {
		return
	}

	account := sess.Account()
	quotaCounts := map[string]int{}
	for _, item := range limits {
		if quota := st.LoginQuotas[item.period]; quota != nil {
			quotaCounts[string(item.period)] = quota.Count
		}
	}
	s.appendAudit(AuditEvent{
		Type:    "login_observed",
		UserID:  policy.ID,
		Message: "observed a new Windows session",
		Fields: map[string]any{
			"account":        account,
			"session_id":     sess.ID,
			"login_count":    st.LoginCount,
			"login_limit":    policy.LoginLimit.Count,
			"period":         policy.LoginLimit.Period,
			"period_start":   st.PeriodStart,
			"period_counts":  quotaCounts,
			"shutdown_after": policy.Shutdown.Minutes,
		},
	})

	if len(policy.AutologonSchedules) == 0 && ((policy.LoginLimit.Count > 0 && st.LoginCount > policy.LoginLimit.Count) || quotaExceeded) {
		s.handleQuotaExhaustedLocked(ctx, policy, sess, now)

		return
	}

	if policy.Shutdown.Enabled {
		err := s.startTimerLocked(ctx, policy.ID, policy.Shutdown.Minutes, policy.Shutdown.Comment, "login", "system")
		if err != nil {
			s.logger.Error("starting shutdown timer", "user", policy.ID, "error", err)
		}
	}
}

func (s *Service) handleQuotaExhaustedLocked(
	ctx context.Context,
	policy UserPolicy,
	sess Session,
	now time.Time,
) {
	s.appendAudit(AuditEvent{
		Type:    "login_quota_exhausted",
		UserID:  policy.ID,
		Message: "login quota exhausted",
		Fields: map[string]any{
			"account":    sess.Account(),
			"session_id": sess.ID,
			"action":     policy.ExhaustedAction,
		},
	})

	s.enforceExhaustedLocked(ctx, policy, sess, "quota_exhausted")

	_ = now
}

// enforceExhaustedLocked applies the configured exhausted action to a
// session.  It is shared by the login-quota path and the daily time-budget
// path.
func (s *Service) enforceExhaustedLocked(
	ctx context.Context,
	policy UserPolicy,
	sess Session,
	reason string,
) {
	switch policy.ExhaustedAction {
	case ExhaustedActionNone:
		return
	case ExhaustedActionLogoff:
		if s.config.DryRun {
			s.appendAudit(AuditEvent{
				Type:    "logoff_dry_run",
				UserID:  policy.ID,
				Message: "dry run: session would be logged off",
				Fields:  map[string]any{"session_id": sess.ID},
			})

			return
		}
		if err := s.platform.LogoffSession(ctx, sess.ID); err != nil {
			s.appendAudit(AuditEvent{
				Type:    "logoff_error",
				UserID:  policy.ID,
				Message: "failed to log off session",
				Fields:  map[string]any{"session_id": sess.ID, "error": err.Error()},
			})
		}
	case ExhaustedActionLock:
		if s.config.DryRun {
			s.appendAudit(AuditEvent{
				Type:    "lock_dry_run",
				UserID:  policy.ID,
				Message: "dry run: session would be locked",
				Fields:  map[string]any{"session_id": sess.ID},
			})

			return
		}
		if err := s.platform.LockSession(ctx, sess.ID); err != nil {
			s.appendAudit(AuditEvent{
				Type:    "lock_error",
				UserID:  policy.ID,
				Message: "failed to lock session",
				Fields:  map[string]any{"session_id": sess.ID, "error": err.Error()},
			})
		}
	case ExhaustedActionShutdown:
		comment := policy.Shutdown.Comment
		if comment == "" {
			comment = "Лимит времени на сегодня исчерпан. Компьютер будет выключен."
		}
		err := s.startTimerLocked(
			ctx,
			policy.ID,
			policy.ExhaustedGraceMinutes,
			comment,
			reason,
			"system",
		)
		if err != nil {
			s.logger.Error("starting exhausted shutdown timer", "user", policy.ID, "error", err)
		}
	}
}

// scanBudgetsLocked accrues elapsed active-session time into daily budgets
// and enforces the exhausted action while a user is over budget.  A locked
// or disconnected session does not consume the budget, so a lock is a real
// pause: the remaining minutes wait for the user to come back.
func (s *Service) scanBudgetsLocked(
	ctx context.Context,
	sessions []Session,
	now time.Time,
	elapsed time.Duration,
) {
	today := now.Format("2006-01-02")

	for _, policy := range s.config.Users {
		if !policy.Enabled {
			continue
		}

		st := s.userStateLocked(policy.ID)
		if st.BudgetDate != today {
			st.BudgetDate = today
			st.BudgetUsedSeconds = 0
			st.BudgetBonusMinutes = 0
			st.BudgetExhaustedNotified = false
		}

		var active []Session
		for _, sess := range sessions {
			if sess.Username == "" || !sameAccount(policy.Username, sess.Account()) {
				continue
			}
			// Only active and connected sessions consume time; a session
			// disconnected by the lock enforcement is paused.
			if sess.State == 0 || sess.State == 1 {
				active = append(active, sess)
			}
		}

		if len(active) > 0 {
			st.BudgetUsedSeconds += int(elapsed / time.Second)
		}

		if policy.DailyMinutes <= 0 {
			continue
		}

		limitSeconds := (policy.DailyMinutes + st.BudgetBonusMinutes) * 60
		if st.BudgetUsedSeconds < limitSeconds {
			continue
		}

		if !st.BudgetExhaustedNotified {
			st.BudgetExhaustedNotified = true
			s.appendAudit(AuditEvent{
				Type:    "time_budget_exhausted",
				UserID:  policy.ID,
				Message: "daily time budget exhausted",
				Fields: map[string]any{
					"used_seconds":  st.BudgetUsedSeconds,
					"limit_minutes": policy.DailyMinutes + st.BudgetBonusMinutes,
					"action":        policy.ExhaustedAction,
				},
			})
		}

		for _, sess := range active {
			s.enforceExhaustedLocked(ctx, policy, sess, "time_budget_exhausted")
		}
	}
}

func (s *Service) userStateLocked(userID string) (st *UserState) {
	st = s.state.Users[userID]
	if st == nil {
		st = &UserState{
			CountedSessions:     map[string]time.Time{},
			AppUsage:            map[string]*AppUsageState{},
			ScheduleLoginQuotas: map[string]map[Period]*LoginQuotaState{},
		}
		s.state.Users[userID] = st
	}
	if st.CountedSessions == nil {
		st.CountedSessions = map[string]time.Time{}
	}
	if st.AppUsage == nil {
		st.AppUsage = map[string]*AppUsageState{}
	}
	if st.ScheduleLoginQuotas == nil {
		st.ScheduleLoginQuotas = map[string]map[Period]*LoginQuotaState{}
	}

	return st
}

func (s *Service) startTimerLocked(
	ctx context.Context,
	userID string,
	minutes int,
	comment string,
	reason string,
	actor string,
) (err error) {
	if minutes < 0 {
		return fmt.Errorf("minutes must be non-negative")
	}

	policy, ok := s.userPolicyLocked(userID)
	if !ok {
		return fmt.Errorf("unknown user id %q", userID)
	}

	if comment == "" {
		comment = policy.Shutdown.Comment
	}
	if comment == "" {
		comment = DefaultShutdownCommentTemplate
	}
	now := s.now()
	deadline := now.Add(time.Duration(minutes) * time.Minute)
	hasTimeMacro := strings.Contains(comment, "{{TIME}}") || strings.Contains(comment, "{{DEADLINE}}")
	comment = renderTimerAdjustmentTemplate(
		comment,
		deadline.Sub(now),
		deadline,
		policy.Username,
		"компьютер выключится",
	)
	comment = sanitizeShutdownComment(comment)
	if !hasTimeMacro {
		notice := fmt.Sprintf(" Выключение в %s (примерно через %d мин.).", deadline.Format("15:04"), minutes)
		comment = truncateShutdownComment(comment, 450-len(notice)) + notice
	}

	timer := &TimerState{
		UserID:    userID,
		StartedAt: now,
		Deadline:  deadline,
		Minutes:   minutes,
		Comment:   comment,
		Reason:    reason,
	}

	st := s.userStateLocked(userID)
	st.Timer = timer

	err = s.applySystemShutdownLocked(ctx)
	if err != nil {
		st.Timer = nil

		return err
	}

	s.appendAudit(AuditEvent{
		Type:    "timer_started",
		Actor:   actor,
		UserID:  userID,
		Message: "shutdown timer started",
		Fields: map[string]any{
			"minutes":  minutes,
			"deadline": timer.Deadline,
			"reason":   reason,
			"comment":  comment,
		},
	})
	return nil
}

func sanitizeShutdownComment(comment string) (out string) {
	out = strings.ReplaceAll(comment, "\r", " ")
	out = strings.ReplaceAll(out, "\n", " ")
	out = strings.TrimSpace(out)
	const maxLen = 450
	return truncateShutdownComment(out, maxLen)
}

func truncateShutdownComment(comment string, maxBytes int) (out string) {
	out = strings.TrimSpace(comment)
	for len(out) > maxBytes {
		_, size := utf8.DecodeLastRuneInString(out)
		out = out[:len(out)-size]
	}

	return strings.TrimSpace(out)
}

func (s *Service) applySystemShutdownLocked(ctx context.Context) (err error) {
	var earliest *TimerState
	for _, st := range s.state.Users {
		if st.Timer == nil {
			continue
		}
		if earliest == nil || st.Timer.Deadline.Before(earliest.Deadline) {
			earliest = st.Timer
		}
	}

	if earliest == nil {
		if s.state.SystemShutdown != nil {
			if !s.config.DryRun {
				_ = s.platform.CancelShutdown(ctx)
			}
			s.state.SystemShutdown = nil
		}

		return nil
	}

	if cur := s.state.SystemShutdown; cur != nil &&
		cur.UserID == earliest.UserID &&
		cur.Deadline.Sub(earliest.Deadline).Abs() < 2*time.Second {
		return nil
	}

	seconds := int(earliest.Deadline.Sub(s.now()).Seconds() + 0.5)
	if seconds < 1 {
		seconds = 1
	}

	if s.config.DryRun {
		s.appendAudit(AuditEvent{
			Type:    "system_shutdown_dry_run",
			UserID:  earliest.UserID,
			Message: "dry run: system shutdown would be scheduled",
			Fields: map[string]any{
				"seconds":  seconds,
				"deadline": earliest.Deadline,
			},
		})
	} else {
		// Windows supports only one system shutdown timer. Canceling a missing
		// timer is expected and therefore deliberately ignored.
		_ = s.platform.CancelShutdown(ctx)
		err = s.platform.Shutdown(ctx, seconds, earliest.Comment)
		if err != nil {
			s.appendAudit(AuditEvent{
				Type:    "system_shutdown_error",
				UserID:  earliest.UserID,
				Message: "failed to schedule system shutdown",
				Fields:  map[string]any{"error": err.Error()},
			})

			return fmt.Errorf("scheduling shutdown: %w", err)
		}
	}

	s.state.SystemShutdown = &SystemShutdownState{
		UserID:   earliest.UserID,
		Deadline: earliest.Deadline,
		Comment:  earliest.Comment,
	}

	return nil
}

func applicationActivityKey(proc ProcessInfo) (key string) {
	startedNano := int64(0)
	if !proc.StartedAt.IsZero() {
		startedNano = proc.StartedAt.UnixNano()
	}

	return fmt.Sprintf(
		"%d/%d/%d/%s",
		proc.SessionID,
		proc.PID,
		startedNano,
		strings.ToLower(proc.Name),
	)
}

func (s *Service) scanApplicationActivityLocked(
	sessions []Session,
	processes []ProcessInfo,
	now time.Time,
) {
	accountBySession := map[uint32]string{}
	for _, sess := range sessions {
		if sess.Username != "" {
			accountBySession[sess.ID] = sess.Account()
		}
	}

	current := map[string]struct{}{}
	for _, proc := range processes {
		if proc.Name == "" || isProtectedProcessName(proc.Name) {
			continue
		}

		account := accountBySession[proc.SessionID]
		if account == "" {
			continue
		}

		var userID string
		for _, policy := range s.config.Users {
			if policy.Enabled && sameAccount(policy.Username, account) {
				userID = policy.ID
				break
			}
		}
		if userID == "" {
			continue
		}

		key := applicationActivityKey(proc)
		current[key] = struct{}{}

		activity := s.state.ApplicationActivities[key]
		if activity == nil {
			startedAt := proc.StartedAt
			if startedAt.IsZero() {
				startedAt = now
			}

			activity = &ApplicationActivityState{
				UserID:     userID,
				Account:    account,
				PID:        proc.PID,
				SessionID:  proc.SessionID,
				Name:       proc.Name,
				Path:       proc.Path,
				StartedAt:  startedAt,
				LastSeenAt: now,
			}
			s.state.ApplicationActivities[key] = activity
			s.appendAudit(AuditEvent{
				Type:    "application_started",
				UserID:  userID,
				Message: "application started",
				Fields: map[string]any{
					"name":                proc.Name,
					"path":                proc.Path,
					"pid":                 proc.PID,
					"session_id":          proc.SessionID,
					"account":             account,
					"started_at":          startedAt,
					"exact_process_start": !proc.StartedAt.IsZero(),
				},
			})
		} else {
			if activity.Path == "" {
				activity.Path = proc.Path
			}
			activity.LastSeenAt = now
		}
	}

	for key, activity := range s.state.ApplicationActivities {
		if _, ok := current[key]; ok {
			continue
		}

		duration := now.Sub(activity.StartedAt)
		if duration < 0 {
			duration = 0
		}

		usageDate := activity.StartedAt.Local().Format("2006-01-02")
		usageKey := fmt.Sprintf("%s/%s/%s", activity.UserID, usageDate, strings.ToLower(activity.Name))
		usage := s.state.ApplicationUsage[usageKey]
		if usage == nil {
			usage = &ApplicationUsageSummary{
				UserID: activity.UserID,
				Name:   activity.Name,
				Date:   usageDate,
			}
			s.state.ApplicationUsage[usageKey] = usage
		}
		usage.RunCount++
		usage.TotalSeconds += int(duration.Seconds())
		usage.LastFinishedAt = now

		s.appendAudit(AuditEvent{
			Type:    "application_finished",
			UserID:  activity.UserID,
			Message: "application finished",
			Fields: map[string]any{
				"name":             activity.Name,
				"path":             activity.Path,
				"pid":              activity.PID,
				"session_id":       activity.SessionID,
				"account":          activity.Account,
				"started_at":       activity.StartedAt,
				"finished_at":      now,
				"last_seen_at":     activity.LastSeenAt,
				"duration_seconds": int(duration.Seconds()),
			},
		})
		delete(s.state.ApplicationActivities, key)
	}
}

func (s *Service) scanApplicationsLocked(
	ctx context.Context,
	sessions []Session,
	processes []ProcessInfo,
	now time.Time,
) {
	s.scanScheduledApplicationGroupsLocked(ctx, sessions, processes, now)
	if len(s.config.Applications) == 0 {
		return
	}

	accountBySession := map[uint32]string{}
	for _, sess := range sessions {
		if sess.Username != "" {
			accountBySession[sess.ID] = sess.Account()
		}
	}

	scanSeconds := s.config.Monitor.ScanIntervalSeconds
	if scanSeconds <= 0 {
		scanSeconds = DefaultScanIntervalSeconds
	}

	for _, proc := range processes {
		account := accountBySession[proc.SessionID]
		if account == "" {
			continue
		}

		for _, userPolicy := range s.config.Users {
			if !userPolicy.Enabled || !sameAccount(userPolicy.Username, account) {
				continue
			}

			s.applyApplicationRulesLocked(ctx, userPolicy, proc, scanSeconds, now)
		}
	}
}

func (s *Service) scanScheduledApplicationGroupsLocked(ctx context.Context, sessions []Session, processes []ProcessInfo, now time.Time) {
	scanSeconds := s.config.Monitor.ScanIntervalSeconds
	if scanSeconds <= 0 {
		scanSeconds = DefaultScanIntervalSeconds
	}
	accountBySession := map[uint32]string{}
	for _, session := range sessions {
		if session.Username != "" {
			accountBySession[session.ID] = session.Account()
		}
	}
	for _, policy := range s.config.Users {
		if !policy.Enabled {
			continue
		}
		profile, _ := activeAutologonSchedule(policy, now)
		if profile == nil {
			continue
		}
		for _, group := range profile.ApplicationGroups {
			if !group.Enabled || group.DailyMinutes <= 0 || len(group.Applications) == 0 {
				continue
			}
			matched := make([]ProcessInfo, 0)
			for _, proc := range processes {
				if !sameAccount(policy.Username, accountBySession[proc.SessionID]) {
					continue
				}
				for _, app := range group.Applications {
					if applicationMatches(app, proc) {
						matched = append(matched, proc)
						break
					}
				}
			}
			if len(matched) == 0 {
				continue
			}
			st := s.userStateLocked(policy.ID)
			usageID := "schedule/" + profile.ID + "/" + group.ID
			usage := st.AppUsage[usageID]
			day := now.Format("2006-01-02")
			if usage == nil || usage.Date != day {
				usage = &AppUsageState{Date: day}
				st.AppUsage[usageID] = usage
			}
			usage.LastSeenAt = now
			if !usage.LimitReached {
				usage.UsedSeconds += scanSeconds
			}
			if usage.UsedSeconds < group.DailyMinutes*60 {
				continue
			}
			usage.LimitReached = true
			rule := ApplicationPolicy{ID: usageID, UserID: policy.ID, DisplayName: group.Name, Action: ApplicationActionTimeLimit, DailyMinutes: group.DailyMinutes, Enabled: true}
			for _, proc := range matched {
				s.terminateForRule(ctx, policy, proc, rule, "schedule_group_time_limit")
			}
		}
	}
}

func (s *Service) applyApplicationRulesLocked(
	ctx context.Context,
	userPolicy UserPolicy,
	proc ProcessInfo,
	scanSeconds int,
	now time.Time,
) {
	for _, rule := range s.config.Applications {
		if !rule.Enabled || (rule.UserID != "" && rule.UserID != userPolicy.ID) {
			continue
		}
		if !applicationMatches(rule.Match, proc) {
			continue
		}

		switch rule.Action {
		case ApplicationActionAllow:
			return
		case ApplicationActionDeny:
			s.terminateForRule(ctx, userPolicy, proc, rule, "deny")
			return
		case ApplicationActionTimeLimit:
			st := s.userStateLocked(userPolicy.ID)
			usage := st.AppUsage[rule.ID]
			day := now.Format("2006-01-02")
			if usage == nil {
				usage = &AppUsageState{Date: day}
				st.AppUsage[rule.ID] = usage
			}
			if usage.Date != day {
				usage.Date = day
				usage.UsedSeconds = 0
				usage.LimitReached = false
			}

			usage.LastSeenAt = now
			if !usage.LimitReached {
				usage.UsedSeconds += scanSeconds
			}

			if usage.UsedSeconds >= rule.DailyMinutes*60 {
				usage.LimitReached = true
				s.terminateForRule(ctx, userPolicy, proc, rule, "time_limit")
			}
			return
		}
	}
}

func applicationMatches(match string, proc ProcessInfo) (ok bool) {
	match = normalizePathMatch(match)
	if match == "" {
		return false
	}

	name := strings.ToLower(proc.Name)
	path := normalizePathMatch(proc.Path)

	if strings.Contains(match, "\\") {
		return path != "" && path == match
	}

	return name == match
}

func normalizePathMatch(path string) (out string) {
	out = strings.ToLower(strings.TrimSpace(path))
	out = strings.ReplaceAll(out, "/", "\\")
	out = strings.TrimSuffix(out, ".exe") + ".exe"
	if out == ".exe" {
		return ""
	}

	return out
}

var protectedProcessNames = map[string]struct{}{
	"adguardhome.exe":             {},
	"system":                      {},
	"registry":                    {},
	"smss.exe":                    {},
	"csrss.exe":                   {},
	"wininit.exe":                 {},
	"winlogon.exe":                {},
	"services.exe":                {},
	"lsass.exe":                   {},
	"svchost.exe":                 {},
	"dwm.exe":                     {},
	"explorer.exe":                {},
	"taskhostw.exe":               {},
	"sihost.exe":                  {},
	"ctfmon.exe":                  {},
	"securityhealth.exe":          {},
	"applicationframehost.exe":    {},
	"runtimebroker.exe":           {},
	"searchhost.exe":              {},
	"startmenuexperiencehost.exe": {},
	"shellexperiencehost.exe":     {},
	"textinputhost.exe":           {},
	"backgroundtaskhost.exe":      {},
	"dllhost.exe":                 {},
	"smartscreen.exe":             {},
}

func isProtectedProcessName(name string) (ok bool) {
	_, ok = protectedProcessNames[strings.ToLower(filepath.Base(name))]

	return ok
}

func (s *Service) terminateForRule(
	ctx context.Context,
	userPolicy UserPolicy,
	proc ProcessInfo,
	rule ApplicationPolicy,
	reason string,
) {
	if isProtectedProcessName(proc.Name) {
		s.appendAudit(AuditEvent{
			Type:    "protected_process_skipped",
			UserID:  userPolicy.ID,
			Message: "protected process was not terminated",
			Fields: map[string]any{
				"pid": proc.PID, "name": proc.Name, "rule_id": rule.ID,
			},
		})

		return
	}

	key := fmt.Sprintf("%d:%s", proc.PID, rule.ID)
	if ts, ok := s.terminated[key]; ok && s.now().Sub(ts) < 10*time.Minute {
		return
	}
	s.terminated[key] = s.now()

	fields := map[string]any{
		"pid":      proc.PID,
		"name":     proc.Name,
		"path":     proc.Path,
		"rule_id":  rule.ID,
		"reason":   reason,
		"username": userPolicy.Username,
	}

	if s.config.DryRun {
		s.appendAudit(AuditEvent{
			Type:    "process_termination_dry_run",
			UserID:  userPolicy.ID,
			Message: "dry run: process would be terminated",
			Fields:  fields,
		})

		return
	}

	err := s.platform.TerminateProcess(ctx, proc.PID)
	if err != nil {
		fields["error"] = err.Error()
		s.appendAudit(AuditEvent{
			Type:    "process_termination_error",
			UserID:  userPolicy.ID,
			Message: "failed to terminate process",
			Fields:  fields,
		})

		return
	}

	s.appendAudit(AuditEvent{
		Type:    "process_terminated",
		UserID:  userPolicy.ID,
		Message: "process terminated by application policy",
		Fields:  fields,
	})
}

func (s *Service) userPolicyLocked(userID string) (policy UserPolicy, ok bool) {
	for _, u := range s.config.Users {
		if u.ID == userID {
			return u, true
		}
	}

	return UserPolicy{}, false
}

func cloneJSON[T any](v T) (out T) {
	data, _ := json.Marshal(v)
	_ = json.Unmarshal(data, &out)

	return out
}

// WindowsAuthConfig returns the current Windows-backed web authentication
// configuration.
func (s *Service) WindowsAuthConfig() (conf WindowsAuthConfig) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.config.WindowsAuth
}

// ConfigCopy returns a deep copy of the current configuration.
func (s *Service) ConfigCopy() (conf *Config) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return cloneJSON(s.config)
}

// UpdateConfig validates, saves, and applies a new configuration.
func (s *Service) UpdateConfig(ctx context.Context, conf *Config, actor string) (err error) {
	conf = conf.normalized()
	err = conf.validate()
	if err != nil {
		return err
	}
	s.mu.Lock()
	oneShotPending := s.state.AutologonOnce != nil && s.state.AutologonOnce.Pending
	s.mu.Unlock()
	if oneShotPending && (!conf.Enabled || !conf.Monitor.Enabled || conf.DryRun) {
		return fmt.Errorf("cannot disable PC Control or enable dry-run while a one-time automatic logon is pending")
	}
	s.mu.Lock()
	oldManagedID := ""
	oldManagedUsername := ""
	for _, user := range s.config.Users {
		if user.AutologonManaged {
			oldManagedID = user.ID
			oldManagedUsername = user.Username
			break
		}
	}
	s.mu.Unlock()

	err = s.store.SaveConfig(conf)
	if err != nil {
		return err
	}

	s.mu.Lock()
	s.config = conf
	s.mu.Unlock()
	newManaged := false
	for _, user := range conf.Users {
		if user.AutologonManaged {
			newManaged = true
			break
		}
	}
	if oldManagedID != "" && !newManaged {
		status, statusErr := s.platform.AutologonStatus(ctx)
		if statusErr == nil && status.PasswordSet && sameAccount(oldManagedUsername, status.Domain+"\\"+status.Username) {
			if setErr := s.platform.SetAutologon(ctx, &AutologonConfig{}); setErr != nil {
				s.logger.Error("disabling automatic logon after removing quota management", "error", setErr)
			}
		}
	} else if newManaged {
		if reconcileErr := s.reconcileManagedAutologon(ctx, "config_update"); reconcileErr != nil {
			s.logger.Warn("managed automatic logon will reconcile after account credentials are configured", "error", reconcileErr)
		}
	}

	s.appendAudit(AuditEvent{
		Type:    "config_updated",
		Actor:   actor,
		Message: "PC Control configuration updated",
		Fields: map[string]any{
			"enabled":              conf.Enabled,
			"users":                len(conf.Users),
			"application_rules":    len(conf.Applications),
			"windows_auth_enabled": conf.WindowsAuth.Enabled,
		},
	})

	_ = ctx

	return nil
}

// UserStatus is the API representation of one user's state.
type UserStatus struct {
	Policy              UserPolicy                `json:"policy"`
	LoginCount          int                       `json:"login_count"`
	LoginRemaining      int                       `json:"login_remaining"`
	LoginQuotas         []LoginQuotaSummary       `json:"login_quotas,omitempty"`
	ScheduleStatuses    []AutologonScheduleStatus `json:"schedule_statuses,omitempty"`
	PeriodStart         time.Time                 `json:"period_start"`
	ActiveSessions      []uint32                  `json:"active_sessions"`
	Timer               *TimerState               `json:"timer,omitempty"`
	AppUsage            map[string]*AppUsageState `json:"app_usage,omitempty"`
	BudgetDate          string                    `json:"budget_date,omitempty"`
	BudgetUsedSeconds   int                       `json:"budget_used_seconds"`
	BudgetBonusMinutes  int                       `json:"budget_bonus_minutes"`
	BudgetTotalMinutes  int                       `json:"budget_total_minutes"`
	BudgetRemainSeconds int                       `json:"budget_remaining_seconds"`
}

// Status is the API representation of service state.
type Status struct {
	Enabled        bool                 `json:"enabled"`
	DryRun         bool                 `json:"dry_run"`
	Version        string               `json:"version"`
	WindowsAuth    WindowsAuthConfig    `json:"windows_auth"`
	Users          []UserStatus         `json:"users"`
	SystemShutdown *SystemShutdownState `json:"system_shutdown,omitempty"`
	Sessions       []Session            `json:"sessions"`
	Now            time.Time            `json:"now"`
	LastScanAt     time.Time            `json:"last_scan_at"`
	PowerStats     []PowerPeriodSummary `json:"power_stats"`
	PowerDisarmed  bool                 `json:"power_disarmed"`
}

// StatusCopy returns a snapshot of service status.
func (s *Service) StatusCopy() (status *Status) {
	s.mu.Lock()
	defer s.mu.Unlock()

	status = &Status{
		Enabled:        s.config.Enabled,
		DryRun:         s.config.DryRun,
		Version:        version.Version(),
		WindowsAuth:    s.config.WindowsAuth,
		SystemShutdown: cloneJSON(s.state.SystemShutdown),
		Sessions:       append([]Session(nil), s.lastSessions...),
		Now:            s.now(),
		LastScanAt:     s.state.LastScanAt,
		PowerStats:     s.powerPeriodSummariesLocked(s.now()),
		PowerDisarmed:  s.powerDisarmed,
	}

	for _, policy := range s.config.Users {
		st := s.state.Users[policy.ID]
		us := UserStatus{Policy: policy, ActiveSessions: []uint32{}}
		if st != nil {
			us.LoginCount = st.LoginCount
			us.PeriodStart = st.PeriodStart
			us.Timer = cloneJSON(st.Timer)
			us.AppUsage = cloneJSON(st.AppUsage)
			us.BudgetDate = st.BudgetDate
			us.BudgetUsedSeconds = st.BudgetUsedSeconds
			us.BudgetBonusMinutes = st.BudgetBonusMinutes
		}
		if policy.DailyMinutes > 0 {
			us.BudgetTotalMinutes = policy.DailyMinutes + us.BudgetBonusMinutes
			us.BudgetRemainSeconds = max(0, us.BudgetTotalMinutes*60-us.BudgetUsedSeconds)
		} else {
			us.BudgetTotalMinutes = 0
			us.BudgetRemainSeconds = -1
		}
		us.LoginQuotas = s.loginQuotaSummariesLocked(policy, st)
		us.ScheduleStatuses = s.autologonScheduleStatusesLocked(policy, st, status.Now)
		if len(us.LoginQuotas) > 0 {
			us.LoginRemaining = -1
			for _, quota := range us.LoginQuotas {
				if us.LoginRemaining < 0 || quota.Remaining < us.LoginRemaining {
					us.LoginRemaining = quota.Remaining
				}
				us.LoginCount = max(us.LoginCount, quota.Used)
			}
		} else if policy.LoginLimit.Count > 0 {
			us.LoginRemaining = max(0, policy.LoginLimit.Count-us.LoginCount)
		} else {
			us.LoginRemaining = -1
		}

		for _, sess := range s.lastSessions {
			if sess.Username != "" && sameAccount(policy.Username, sess.Account()) {
				us.ActiveSessions = append(us.ActiveSessions, sess.ID)
			}
		}

		status.Users = append(status.Users, us)
	}

	return status
}

func (s *Service) autologonScheduleStatusesLocked(
	policy UserPolicy,
	state *UserState,
	now time.Time,
) (statuses []AutologonScheduleStatus) {
	var activeID string
	if active, _ := activeAutologonSchedule(policy, now); active != nil {
		activeID = active.ID
	}
	for _, schedule := range policy.AutologonSchedules {
		status := AutologonScheduleStatus{ScheduleID: schedule.ID}
		status.NextWindow = nextAutologonWindow(schedule, now)
		if schedule.Enabled && scheduleMatchesDate(schedule, now) {
			status.WindowEnds, status.Active = scheduleWindowAt(schedule, now)
		}
		status.Allowed = policy.Enabled && policy.AutologonManaged && status.Active &&
			schedule.ID == activeID && scheduleQuotaAllows(schedule, state, now)
		if !schedule.Enabled {
			status.Reason = "disabled"
		} else if !policy.Enabled {
			status.Reason = "policy_disabled"
		} else if !policy.AutologonManaged {
			status.Reason = "autologon_management_disabled"
		} else if !status.Active {
			status.Reason = "outside_window"
		} else if schedule.ID != activeID {
			status.Reason = "overridden_by_priority"
		} else if !scheduleQuotaAllows(schedule, state, now) {
			status.Reason = "quota_exhausted"
		}
		if s.state.AutologonSchedule != nil && s.state.AutologonSchedule.Pending &&
			s.state.AutologonSchedule.UserID == policy.ID && s.state.AutologonSchedule.ScheduleID == schedule.ID {
			status.Armed = true
		}
		status.LoginQuotas = scheduleQuotaSummaries(schedule, state, now)
		statuses = append(statuses, status)
	}

	return statuses
}

func (s *Service) loginQuotaSummariesLocked(policy UserPolicy, st *UserState) (summaries []LoginQuotaSummary) {
	limits := []struct {
		period Period
		limit  int
	}{
		{PeriodDay, policy.LoginLimit.Daily},
		{PeriodWeek, policy.LoginLimit.Weekly},
		{PeriodMonth, policy.LoginLimit.Monthly},
		{PeriodYear, policy.LoginLimit.Yearly},
	}
	for _, item := range limits {
		limit := item.limit
		if limit == 0 && policy.LoginLimit.Count > 0 && policy.LoginLimit.Period == item.period {
			limit = policy.LoginLimit.Count
		}
		used := 0
		if st != nil {
			if quota := st.LoginQuotas[item.period]; quota != nil {
				used = quota.Count
			} else if policy.LoginLimit.Count > 0 && policy.LoginLimit.Period == item.period {
				used = st.LoginCount
			}
		}
		summaries = append(summaries, LoginQuotaSummary{
			Period: item.period, Limit: limit, Used: used,
			Remaining: func() int {
				if limit <= 0 {
					return -1
				}
				return max(0, limit-used)
			}(),
		})
	}
	return summaries
}

func (s *Service) addPowerDurationLocked(start, end time.Time, online bool) {
	if start.IsZero() || !end.After(start) {
		return
	}
	if s.state.PowerUsageByDate == nil {
		s.state.PowerUsageByDate = map[string]*PowerUsageDaily{}
	}
	for start.Before(end) {
		y, month, day := start.Date()
		boundary := time.Date(y, month, day+1, 0, 0, 0, 0, start.Location())
		segmentEnd := boundary
		if end.Before(boundary) {
			segmentEnd = end
		}
		seconds := int64(segmentEnd.Sub(start).Seconds())
		if seconds > 0 {
			key := start.Format("2006-01-02")
			entry := s.state.PowerUsageByDate[key]
			if entry == nil {
				entry = &PowerUsageDaily{}
				s.state.PowerUsageByDate[key] = entry
			}
			if online {
				entry.OnlineSeconds += seconds
			} else {
				entry.OfflineSeconds += seconds
			}
		}
		start = segmentEnd
	}
}

func (s *Service) powerPeriodSummariesLocked(now time.Time) (summaries []PowerPeriodSummary) {
	for _, period := range []Period{PeriodDay, PeriodWeek, PeriodMonth, PeriodYear} {
		start := periodStart(now, period)
		summary := PowerPeriodSummary{Period: period}
		for date, usage := range s.state.PowerUsageByDate {
			parsed, err := time.ParseInLocation("2006-01-02", date, now.Location())
			if err != nil || parsed.Before(start) || parsed.After(now) {
				continue
			}
			summary.OnlineSeconds += usage.OnlineSeconds
			summary.OfflineSeconds += usage.OfflineSeconds
		}
		if !s.state.LastScanAt.IsZero() && now.After(s.state.LastScanAt) {
			from := s.state.LastScanAt
			if from.Before(start) {
				from = start
			}
			if now.After(from) {
				summary.OnlineSeconds += int64(now.Sub(from).Seconds())
			}
		}
		summaries = append(summaries, summary)
	}

	return summaries
}

// AutologonStatus returns the current Windows automatic logon configuration.
// The stored password is never exposed — only whether one is set.
func (s *Service) AutologonStatus(ctx context.Context) (status *AutologonInfo, err error) {
	status, err = s.platform.AutologonStatus(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, policy := range s.config.Users {
		if policy.AutologonManaged {
			status.ManagedUserID = policy.ID
			break
		}
	}
	if once := s.state.AutologonOnce; once != nil {
		status.OneShotPending = once.Pending
		status.QuotaPaused = once.QuotaPaused
	}
	return status, nil
}

// SetAutologon configures or disables Windows automatic logon.  Enabling
// requires a username and a password; disabling clears the stored password
// from the registry.  The password is write-only, never logged, never
// returned by any endpoint.
func (s *Service) SetAutologon(
	ctx context.Context,
	cfg *AutologonConfig,
	actor string,
) (err error) {
	if cfg.OneShotAction != "" {
		return s.setOneShotAutologon(ctx, cfg, actor)
	}

	s.mu.Lock()
	oneShotActive := s.state.AutologonOnce != nil
	s.mu.Unlock()
	if oneShotActive {
		return fmt.Errorf("finish or cancel the one-time automatic logon before changing its account")
	}

	if cfg.ManagedUserID == "" {
		s.mu.Lock()
		managed := ""
		for _, policy := range s.config.Users {
			if policy.AutologonManaged {
				managed = policy.Username
				break
			}
		}
		s.mu.Unlock()
		if managed != "" {
			return fmt.Errorf("automatic logon is controlled by the quota policy for %s", managed)
		}
	}
	if cfg.ManagedUserID != "" {
		s.mu.Lock()
		var policy *UserPolicy
		for i := range s.config.Users {
			if s.config.Users[i].ID == cfg.ManagedUserID {
				copy := s.config.Users[i]
				policy = &copy
				break
			}
		}
		var userState *UserState
		if policy != nil {
			userState = cloneJSON(s.state.Users[policy.ID])
		}
		globalEnabled := s.config.Enabled
		now := s.now()
		s.mu.Unlock()
		if policy == nil || !policy.AutologonManaged || !sameAccount(policy.Username, cfg.Username) {
			return fmt.Errorf("automatic logon management must match one saved controlled user")
		}
		status, statusErr := s.platform.AutologonStatus(ctx)
		if statusErr != nil {
			return statusErr
		}
		if status.PasswordSet && !sameAccount(policy.Username, status.Domain+"\\"+status.Username) && cfg.Password == "" {
			return fmt.Errorf("stored automatic logon credentials belong to another account; provide credentials to switch the machine-wide logon target")
		}
		cfg.Enabled = globalEnabled && policy.Enabled && loginQuotaAllowsAutologon(*policy, userState, now)
		if len(policy.AutologonSchedules) > 0 {
			profile, _ := activeAutologonSchedule(*policy, now)
			cfg.Enabled = globalEnabled && policy.Enabled && profile != nil && scheduleQuotaAllows(*profile, userState, now)
		}
	} else if cfg.Enabled {
		if strings.TrimSpace(cfg.Username) == "" {
			return fmt.Errorf("username is required to enable autologon")
		}
		if cfg.Password == "" {
			return fmt.Errorf("password is required to enable autologon")
		}
	}

	if s.config.DryRun {
		s.appendAudit(AuditEvent{
			Type:    "autologon_dry_run",
			Actor:   actor,
			Message: "dry run: autologon configuration would be updated",
			Fields:  map[string]any{"enabled": cfg.Enabled, "username": cfg.Username, "managed_user_id": cfg.ManagedUserID},
		})

		return nil
	}

	if err := s.platform.SetAutologon(ctx, cfg); err != nil {
		s.appendAudit(AuditEvent{
			Type:    "autologon_error",
			Actor:   actor,
			Message: "failed to configure automatic logon",
			Fields:  map[string]any{"enabled": cfg.Enabled, "error": err.Error()},
		})

		return err
	}

	s.appendAudit(AuditEvent{
		Type:    "autologon_updated",
		Actor:   actor,
		Message: "automatic logon configuration updated",
		Fields:  map[string]any{"enabled": cfg.Enabled, "username": cfg.Username, "managed_user_id": cfg.ManagedUserID},
	})
	if cfg.ManagedUserID != "" {
		return s.reconcileManagedAutologon(ctx, "credentials_updated")
	}

	return nil
}

func (s *Service) setOneShotAutologon(ctx context.Context, cfg *AutologonConfig, actor string) (err error) {
	action := cfg.OneShotAction
	switch action {
	case "arm":
	case "cancel":
	case "resume":
	default:
		return fmt.Errorf("unsupported one-time automatic logon action")
	}

	if action == "arm" {
		cfg.Username = strings.TrimSpace(cfg.Username)
		if cfg.Username == "" || cfg.Password == "" {
			return fmt.Errorf("choose a Windows account and enter its password to arm one-time automatic logon")
		}
		s.mu.Lock()
		if !s.config.Enabled || !s.config.Monitor.Enabled {
			s.mu.Unlock()
			return fmt.Errorf("PC Control monitoring must be enabled for one-time automatic logon")
		}
		if s.config.DryRun {
			s.mu.Unlock()
			return fmt.Errorf("one-time automatic logon cannot be armed in dry-run mode")
		}
		if s.state.AutologonOnce != nil {
			s.mu.Unlock()
			return fmt.Errorf("one-time automatic logon is already pending or quota management is paused")
		}
		var managed *UserPolicy
		for i := range s.config.Users {
			if s.config.Users[i].AutologonManaged {
				copy := s.config.Users[i]
				managed = &copy
				break
			}
		}
		policyID := ""
		if managed != nil {
			policyID = managed.ID
		}
		s.mu.Unlock()

		if managed != nil && !samePolicyAccount(managed.Username, cfg.Username) {
			return fmt.Errorf("selected account must match the controlled user whose quota manages automatic logon")
		}
		bootAt, bootErr := s.platform.BootTime(ctx)
		if bootErr != nil || bootAt.IsZero() {
			return fmt.Errorf("cannot determine the current Windows boot time")
		}
		domain := ""
		if i := strings.IndexAny(cfg.Username, "\\/"); i >= 0 {
			domain = cfg.Username[:i]
		}

		s.mu.Lock()
		if s.state.AutologonOnce != nil {
			s.mu.Unlock()
			return fmt.Errorf("one-time automatic logon is already pending or quota management is paused")
		}
		s.state.AutologonOnce = &AutologonOnceState{
			Username:    cfg.Username,
			Domain:      domain,
			UserID:      policyID,
			ArmedBootAt: bootAt,
			Pending:     true,
		}
		if err = s.store.SaveState(s.state); err != nil {
			s.state.AutologonOnce = nil
			s.mu.Unlock()
			return err
		}
		err = s.platform.SetAutologon(ctx, &AutologonConfig{
			Enabled:  true,
			Username: cfg.Username,
			Password: cfg.Password,
		})
		if err != nil {
			_ = s.platform.SetAutologonEnabled(ctx, false)
			s.state.AutologonOnce = nil
			_ = s.store.SaveState(s.state)
			s.mu.Unlock()
			return err
		}
		s.mu.Unlock()

		s.appendAudit(AuditEvent{
			Type:    "autologon_once_armed",
			Actor:   actor,
			UserID:  policyID,
			Message: "one-time automatic logon armed for the next Windows boot",
			Fields:  map[string]any{"username": cfg.Username},
		})
		return nil
	}

	s.mu.Lock()
	once := s.state.AutologonOnce
	if once == nil {
		s.mu.Unlock()
		return fmt.Errorf("there is no one-time automatic logon to update")
	}
	if action == "cancel" && !once.Pending {
		s.mu.Unlock()
		return fmt.Errorf("the one-time automatic logon has already been used")
	}
	if action == "resume" && (!once.QuotaPaused || once.Pending) {
		s.mu.Unlock()
		return fmt.Errorf("quota management is not paused after a completed one-time logon")
	}

	if action == "cancel" && !s.config.DryRun {
		if err = s.platform.SetAutologonEnabled(ctx, false); err != nil {
			s.mu.Unlock()
			return err
		}
	}
	s.state.AutologonOnce = nil
	if err = s.store.SaveState(s.state); err != nil {
		s.state.AutologonOnce = once
		s.mu.Unlock()
		return err
	}
	s.mu.Unlock()

	if action == "resume" || (action == "cancel" && once.UserID != "") {
		if err = s.reconcileManagedAutologon(ctx, "one_shot_"+action); err != nil {
			return err
		}
	}
	s.appendAudit(AuditEvent{
		Type:    "autologon_once_" + action,
		Actor:   actor,
		UserID:  once.UserID,
		Message: "one-time automatic logon " + action,
	})

	return nil
}

// LocalAccounts returns the inventory of local Windows accounts.
func (s *Service) LocalAccounts(ctx context.Context) (accounts []LocalAccount, err error) {
	return s.platform.LocalAccounts(ctx)
}

// LocalGroups returns the current local Windows group membership inventory.
func (s *Service) LocalGroups(ctx context.Context) (groups []LocalGroup, err error) {
	return s.platform.LocalGroups(ctx)
}

// SetAccountGroupMember adds or removes one local account from a local group.
func (s *Service) SetAccountGroupMember(
	ctx context.Context,
	accountName string,
	groupName string,
	add bool,
	actor string,
) (err error) {
	accountName = strings.TrimSpace(accountName)
	groupName = strings.TrimSpace(groupName)
	if accountName == "" || groupName == "" {
		return fmt.Errorf("account and group are required")
	}

	accounts, err := s.platform.LocalAccounts(ctx)
	if err != nil {
		return fmt.Errorf("enumerate local accounts: %w", err)
	}
	target := findLocalAccount(accounts, accountName)
	if target == nil {
		return fmt.Errorf("unknown local account %q", accountName)
	}

	groups, err := s.platform.LocalGroups(ctx)
	if err != nil {
		return fmt.Errorf("enumerate local groups: %w", err)
	}
	var group *LocalGroup
	for i := range groups {
		if strings.EqualFold(groups[i].Name, groupName) {
			group = &groups[i]
			break
		}
	}
	if group == nil {
		return fmt.Errorf("unknown local group %q", groupName)
	}

	isMember := false
	for _, member := range group.Members {
		name := member.Name
		if slash := strings.LastIndexAny(name, `\/`); slash >= 0 {
			name = name[slash+1:]
		}
		if strings.EqualFold(name, target.Name) {
			isMember = true
			break
		}
	}
	if isMember == add {
		return nil
	}

	const administratorsSID = "S-1-5-32-544"
	if !add && target.Enabled && target.IsAdmin && strings.EqualFold(group.SID, administratorsSID) {
		enabledAdmins := 0
		for i := range accounts {
			if accounts[i].Enabled && accounts[i].IsAdmin {
				enabledAdmins++
			}
		}
		if enabledAdmins <= 1 {
			return fmt.Errorf("refusing to remove the last enabled administrator from the Administrators group")
		}
	}

	fields := map[string]any{"account": target.Name, "group": group.Name, "add": add}
	if s.config.DryRun {
		s.appendAudit(AuditEvent{
			Type: "account_group_dry_run", Actor: actor,
			Message: "dry run: local group membership would change", Fields: fields,
		})
		return nil
	}

	if err = s.platform.SetLocalGroupMember(ctx, group.Name, target.Name, add); err != nil {
		s.appendAudit(AuditEvent{
			Type: "account_group_error", Actor: actor,
			Message: "failed to change local group membership",
			Fields:  map[string]any{"account": target.Name, "group": group.Name, "add": add, "error": err.Error()},
		})
		return err
	}

	eventType := "account_group_member_removed"
	message := "local account removed from group"
	if add {
		eventType = "account_group_member_added"
		message = "local account added to group"
	}
	s.appendAudit(AuditEvent{Type: eventType, Actor: actor, Message: message, Fields: fields})
	return nil
}

// findLocalAccount returns the account with the given case-insensitive name.
func findLocalAccount(accounts []LocalAccount, name string) (account *LocalAccount) {
	for i := range accounts {
		if strings.EqualFold(accounts[i].Name, name) {
			return &accounts[i]
		}
	}

	return nil
}

// SetAccountEnabled enables or disables one local Windows account.  Disabling
// the last enabled administrator is refused: that mistake would lock every
// privileged management path out of the machine.
func (s *Service) SetAccountEnabled(
	ctx context.Context,
	name string,
	enabled bool,
	actor string,
) (err error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return fmt.Errorf("account name is required")
	}

	accounts, err := s.platform.LocalAccounts(ctx)
	if err != nil {
		return fmt.Errorf("enumerate local accounts: %w", err)
	}

	target := findLocalAccount(accounts, name)
	if target == nil {
		return fmt.Errorf("unknown local account %q", name)
	}

	if !enabled && target.IsAdmin {
		enabledAdmins := 0
		for i := range accounts {
			if accounts[i].IsAdmin && accounts[i].Enabled {
				enabledAdmins++
			}
		}
		if enabledAdmins <= 1 {
			return fmt.Errorf("refusing to disable the last enabled administrator account")
		}
	}

	fields := map[string]any{"name": target.Name, "enabled": enabled}
	if s.config.DryRun {
		s.appendAudit(AuditEvent{
			Type:    "account_dry_run",
			Actor:   actor,
			Message: "dry run: account enabled state would change",
			Fields:  fields,
		})

		return nil
	}

	if err := s.platform.SetLocalAccountEnabled(ctx, target.Name, enabled); err != nil {
		s.appendAudit(AuditEvent{
			Type:    "account_error",
			Actor:   actor,
			Message: "failed to change account enabled state",
			Fields:  map[string]any{"name": target.Name, "error": err.Error()},
		})

		return err
	}

	eventType := "account_disabled"
	message := "local account disabled"
	if enabled {
		eventType = "account_enabled"
		message = "local account enabled"
	}
	s.appendAudit(AuditEvent{
		Type:    eventType,
		Actor:   actor,
		Message: message,
		Fields:  fields,
	})

	return nil
}

// SetAccountPassword sets a new password of one local Windows account.  The
// password itself is never written to the audit log.
func (s *Service) SetAccountPassword(
	ctx context.Context,
	name, password string,
	actor string,
) (err error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return fmt.Errorf("account name is required")
	}
	if password == "" {
		return fmt.Errorf("password must not be empty")
	}

	accounts, err := s.platform.LocalAccounts(ctx)
	if err != nil {
		return fmt.Errorf("enumerate local accounts: %w", err)
	}

	target := findLocalAccount(accounts, name)
	if target == nil {
		return fmt.Errorf("unknown local account %q", name)
	}

	fields := map[string]any{"name": target.Name}
	if s.config.DryRun {
		s.appendAudit(AuditEvent{
			Type:    "account_dry_run",
			Actor:   actor,
			Message: "dry run: account password would be changed",
			Fields:  fields,
		})

		return nil
	}

	if err := s.platform.SetLocalAccountPassword(ctx, target.Name, password); err != nil {
		s.appendAudit(AuditEvent{
			Type:    "account_error",
			Actor:   actor,
			Message: "failed to change account password",
			Fields:  map[string]any{"name": target.Name, "error": err.Error()},
		})

		return err
	}

	s.appendAudit(AuditEvent{
		Type:    "account_password_set",
		Actor:   actor,
		Message: "local account password changed",
		Fields:  fields,
	})

	return nil
}

// GrantMinutes extends today's time budget for a user by the given number
// of minutes.  The grant is persisted immediately, audit-logged, and lifts
// the exhaustion enforcement on the next scan because the budget total
// grows past the consumed time again.
func (s *Service) GrantMinutes(
	ctx context.Context,
	userID string,
	minutes int,
	actor string,
) (err error) {
	if minutes < 1 || minutes > 720 {
		return fmt.Errorf("minutes out of range 1..720")
	}

	s.mu.Lock()

	policy, ok := s.userPolicyLocked(userID)
	if !ok {
		s.mu.Unlock()
		return fmt.Errorf("unknown user id %q", userID)
	}

	today := s.now().Format("2006-01-02")
	st := s.userStateLocked(userID)
	if st.BudgetDate != today {
		st.BudgetDate = today
		st.BudgetUsedSeconds = 0
		st.BudgetBonusMinutes = 0
	}
	st.BudgetBonusMinutes += minutes
	st.BudgetExhaustedNotified = false

	s.appendAudit(AuditEvent{
		Type:    "time_granted",
		UserID:  userID,
		Actor:   actor,
		Message: "daily time budget extended manually",
		Fields: map[string]any{
			"granted_minutes": minutes,
			"bonus_total":     st.BudgetBonusMinutes,
			"daily_minutes":   policy.DailyMinutes,
		},
	})

	state := s.state
	s.mu.Unlock()

	if err := s.store.SaveState(state); err != nil {
		s.logger.Error("saving state after time grant", "error", err)
	}

	_ = ctx

	return nil
}

// StartTimer starts or replaces a user's shutdown timer.
func (s *Service) StartTimer(
	ctx context.Context,
	userID string,
	minutes int,
	comment string,
	actor string,
) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if minutes <= 0 {
		policy, ok := s.userPolicyLocked(userID)
		if !ok {
			return fmt.Errorf("unknown user id %q", userID)
		}
		minutes = policy.Shutdown.Minutes
	}
	if minutes < 1 {
		return fmt.Errorf("timer minutes must be positive; set a policy time or enter minutes")
	}

	err = s.startTimerLocked(ctx, userID, minutes, comment, "manual", actor)
	if err != nil {
		return err
	}

	return s.store.SaveState(s.state)
}

// AdjustTimer changes the remaining time of an active user's shutdown timer.
// The Windows shutdown is re-armed from the new deadline and the affected
// user receives an immediate message with the new deadline and remaining time.
func (s *Service) AdjustTimer(
	ctx context.Context,
	userID string,
	deltaMinutes int,
	comment string,
	actor string,
) (err error) {
	if deltaMinutes == 0 || deltaMinutes < -720 || deltaMinutes > 720 {
		return fmt.Errorf("time adjustment must be between -720 and 720 minutes, excluding zero")
	}

	s.mu.Lock()
	policy, ok := s.userPolicyLocked(userID)
	if !ok {
		s.mu.Unlock()
		return fmt.Errorf("unknown user id %q", userID)
	}
	st := s.userStateLocked(userID)
	if st.Timer == nil {
		s.mu.Unlock()
		return fmt.Errorf("user has no active shutdown timer")
	}
	remaining := st.Timer.Deadline.Sub(s.now())
	remainingMinutes := int((remaining + time.Minute - 1) / time.Minute)
	newMinutes := remainingMinutes + deltaMinutes
	if newMinutes < 1 || newMinutes > 1440 {
		s.mu.Unlock()
		return fmt.Errorf("adjusted time must remain between 1 and 1440 minutes")
	}
	reason := st.Timer.Reason
	if strings.TrimSpace(comment) == "" {
		comment = policy.Shutdown.Comment
	}
	if strings.TrimSpace(comment) == "" {
		comment = DefaultShutdownCommentTemplate
	}
	username := policy.Username
	if err = s.startTimerLocked(ctx, userID, newMinutes, comment, reason, actor); err != nil {
		s.mu.Unlock()
		return err
	}
	timer := cloneJSON(*st.Timer)
	sessions := append([]Session(nil), s.lastSessions...)
	state := s.state
	s.mu.Unlock()

	if err = s.store.SaveState(state); err != nil {
		return err
	}
	if currentSessions, sessionsErr := s.platform.Sessions(ctx); sessionsErr == nil {
		sessions = currentSessions
	} else {
		s.logger.Error("listing sessions for timer adjustment notification", "user", userID, "error", sessionsErr)
	}

	verb := "добавлено"
	warning := false
	adjusted := deltaMinutes
	if deltaMinutes < 0 {
		verb = "убавлено"
		warning = true
		adjusted = -deltaMinutes
	}
	messageTemplate := policy.Shutdown.Comment
	if strings.TrimSpace(messageTemplate) == "" {
		messageTemplate = "{{USER}}, время {{CHANGE}}. Выключение в {{DEADLINE}}, осталось {{TIME}} минут."
	} else {
		if !strings.Contains(messageTemplate, "{{CHANGE}}") {
			messageTemplate += " Изменено на {{CHANGE}}."
		}
		if !strings.Contains(messageTemplate, "{{TIME}}") {
			messageTemplate += " Осталось {{TIME}} минут."
		}
		if !strings.Contains(messageTemplate, "{{DEADLINE}}") {
			messageTemplate += " Выключение в {{DEADLINE}}."
		}
	}
	message := renderTimerAdjustmentTemplate(
		messageTemplate,
		timer.Deadline.Sub(s.now()), timer.Deadline, username,
		fmt.Sprintf("%s %d минут; компьютер выключится", verb, adjusted),
	)
	message = sanitizeShutdownComment(message)
	for _, session := range sessions {
		if session.Username == "" || !sameAccount(username, session.Account()) ||
			(session.State != 0 && session.State != 1) {
			continue
		}
		if sendErr := s.platform.SendSessionMessage(ctx, session.ID, notificationTitle, message, warning); sendErr != nil {
			s.logger.Error("sending timer adjustment notification", "user", userID, "session_id", session.ID, "error", sendErr)
		}
	}

	return nil
}

// CancelTimer cancels one user's timer or all timers when userID is empty.
func (s *Service) CancelTimer(ctx context.Context, userID string, actor string) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cancelled := 0
	if userID == "" {
		for _, st := range s.state.Users {
			if st.Timer != nil {
				st.Timer = nil
				cancelled++
			}
		}
	} else {
		st := s.userStateLocked(userID)
		if st.Timer != nil {
			st.Timer = nil
			cancelled++
		}
	}

	if !s.config.DryRun {
		_ = s.platform.CancelShutdown(ctx)
	}
	s.state.SystemShutdown = nil

	err = s.applySystemShutdownLocked(ctx)
	if err != nil {
		return err
	}

	s.appendAudit(AuditEvent{
		Type:    "timer_cancelled",
		Actor:   actor,
		UserID:  userID,
		Message: "shutdown timer cancelled",
		Fields:  map[string]any{"cancelled_count": cancelled},
	})

	return s.store.SaveState(s.state)
}

// ResetTimer restarts the timer using the current policy values.
func (s *Service) ResetTimer(ctx context.Context, userID string, actor string) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	policy, ok := s.userPolicyLocked(userID)
	if !ok {
		return fmt.Errorf("unknown user id %q", userID)
	}

	err = s.startTimerLocked(ctx, userID, policy.Shutdown.Minutes, policy.Shutdown.Comment, "manual_reset", actor)
	if err != nil {
		return err
	}

	return s.store.SaveState(s.state)
}

// ResetCounter resets the login counter of a user in the current period.
func (s *Service) ResetCounter(_ context.Context, userID string, actor string) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	policy, ok := s.userPolicyLocked(userID)
	if !ok {
		return fmt.Errorf("unknown user id %q", userID)
	}

	st := s.userStateLocked(userID)
	st.PeriodStart = periodStart(s.now(), policy.LoginLimit.Period)
	st.LoginCount = 0
	st.CountedSessions = map[string]time.Time{}
	for _, sessionID := range s.lastSessions {
		if sessionID.Username != "" && sameAccount(policy.Username, sessionID.Account()) {
			st.CountedSessions[sessionKey(sessionID.ID)] = s.now()
		}
	}
	for period, quota := range st.LoginQuotas {
		quota.Count = 0
		quota.PeriodStart = periodStart(s.now(), period)
		quota.CountedSessions = map[string]time.Time{}
		for _, sessionID := range s.lastSessions {
			if sessionID.Username != "" && sameAccount(policy.Username, sessionID.Account()) {
				quota.CountedSessions[sessionKey(sessionID.ID)] = s.now()
			}
		}
	}
	for _, periods := range st.ScheduleLoginQuotas {
		for period, quota := range periods {
			if quota == nil {
				continue
			}
			quota.Count = 0
			quota.PeriodStart = periodStart(s.now(), period)
			quota.CountedSessions = map[string]time.Time{}
			for _, session := range s.lastSessions {
				if session.Username != "" && sameAccount(policy.Username, session.Account()) {
					quota.CountedSessions[sessionKey(session.ID)] = s.now()
				}
			}
		}
	}
	st.BudgetUsedSeconds = 0
	st.BudgetBonusMinutes = 0
	st.BudgetDate = s.now().Format("2006-01-02")
	st.BudgetExhaustedNotified = false
	st.AppUsage = map[string]*AppUsageState{}

	s.appendAudit(AuditEvent{
		Type:    "counter_reset",
		Actor:   actor,
		UserID:  userID,
		Message: "login counter manually reset",
	})

	return s.store.SaveState(s.state)
}

// RunningProcesses returns the latest observed process list.
func (s *Service) RunningProcesses() (processes []ProcessInfo) {
	s.mu.Lock()
	defer s.mu.Unlock()

	accountBySession := map[uint32]string{}
	for _, sess := range s.lastSessions {
		if sess.Username != "" {
			accountBySession[sess.ID] = sess.Account()
		}
	}

	processes = append([]ProcessInfo(nil), s.lastProcesses...)
	for i := range processes {
		processes[i].Account = accountBySession[processes[i].SessionID]
	}

	return processes
}

// InstalledApplications returns inventory of installed or discoverable
// applications suitable as suggestions for application-control rules.
func (s *Service) InstalledApplications(ctx context.Context) (applications []InstalledApplication, err error) {
	return s.platform.InstalledApplications(ctx)
}

// ApplicationUsage returns persistent per-day application usage summaries,
// sorted with the most recently finished applications first.
func (s *Service) ApplicationUsage() (usage []ApplicationUsageSummary) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.now()
	byKey := map[string]*ApplicationUsageSummary{}
	for _, item := range s.state.ApplicationUsage {
		copy := cloneJSON(*item)
		byKey[copy.UserID+"/"+copy.Date+"/"+strings.ToLower(copy.Name)] = &copy
	}
	for _, activity := range s.state.ApplicationActivities {
		date := activity.StartedAt.Local().Format("2006-01-02")
		key := activity.UserID + "/" + date + "/" + strings.ToLower(activity.Name)
		item := byKey[key]
		if item == nil {
			item = &ApplicationUsageSummary{UserID: activity.UserID, Name: activity.Name, Date: date}
			byKey[key] = item
		}
		elapsed := now.Sub(activity.StartedAt)
		if elapsed > 0 {
			item.TotalSeconds += int(elapsed.Seconds())
		}
		item.RunCount++
		item.LastFinishedAt = now
	}
	for _, item := range byKey {
		usage = append(usage, *item)
	}
	sort.Slice(usage, func(i, j int) bool {
		if usage[i].LastFinishedAt.Equal(usage[j].LastFinishedAt) {
			return usage[i].Name < usage[j].Name
		}

		return usage[i].LastFinishedAt.After(usage[j].LastFinishedAt)
	})

	return usage
}

// AuditEvents returns recent audit events.
func (s *Service) AuditEvents(limit int) (events []AuditEvent, err error) {
	return s.store.ReadAudit(limit)
}

// NetworkSnapshot returns current network inventory.
func (s *Service) NetworkSnapshot(ctx context.Context) (inventory *NetworkInventory, err error) {
	s.mu.Lock()
	enabled := s.config.Network.Enabled
	s.mu.Unlock()
	if !enabled {
		return nil, fmt.Errorf("network inventory is disabled")
	}

	return s.platform.NetworkInventory(ctx)
}

// firewallCacheTTL is the minimum interval between firewall inventory
// refreshes.  Enumeration spawns a PowerShell COM query, so repeated UI
// polling must not hammer the system.
const firewallCacheTTL = time.Minute

// FirewallInventory returns the read-only firewall rules snapshot.  Results
// are cached for firewallCacheTTL unless forceRefresh is set.
func (s *Service) FirewallInventory(
	ctx context.Context,
	forceRefresh bool,
) (inventory *FirewallInventory, err error) {
	s.mu.Lock()
	cached := s.firewallCache
	s.mu.Unlock()

	if !forceRefresh && cached != nil && s.now().Sub(cached.CollectedAt) < firewallCacheTTL {
		return cached, nil
	}

	rules, err := s.platform.FirewallRules(ctx)
	if err != nil {
		if cached != nil {
			s.logger.Error("refreshing firewall inventory; serving cached snapshot", "error", err)

			return cached, nil
		}

		return nil, err
	}

	inventory = &FirewallInventory{
		Rules:       rules,
		CollectedAt: s.now(),
	}

	s.mu.Lock()
	s.firewallCache = inventory
	s.mu.Unlock()

	return inventory, nil
}

func validateFirewallRuleChange(change *FirewallRuleChange) (err error) {
	if change == nil {
		return fmt.Errorf("empty firewall rule change")
	}
	if !change.Confirmed {
		return fmt.Errorf("firewall rule change requires explicit confirmation")
	}
	switch change.Operation {
	case "delete":
		if strings.TrimSpace(change.Rule.ID) == "" {
			return fmt.Errorf("firewall rule id is required")
		}
	case "create", "update":
		if change.Operation == "update" && strings.TrimSpace(change.Rule.ID) == "" {
			return fmt.Errorf("firewall rule id is required")
		}
		if strings.TrimSpace(change.Rule.Name) == "" || len(change.Rule.Name) > 256 {
			return fmt.Errorf("firewall rule name must contain 1..256 characters")
		}
		if change.Rule.Direction != "in" && change.Rule.Direction != "out" {
			return fmt.Errorf("firewall rule direction must be in or out")
		}
		if change.Rule.Action != "allow" && change.Rule.Action != "block" {
			return fmt.Errorf("firewall rule action must be allow or block")
		}
		switch strings.ToLower(change.Rule.Protocol) {
		case "", "any", "tcp", "udp", "icmpv4", "icmpv6", "1", "6", "17", "58", "256":
		default:
			return fmt.Errorf("unsupported firewall protocol %q", change.Rule.Protocol)
		}
		for _, profile := range strings.Split(change.Rule.Profiles, ",") {
			profile = strings.TrimSpace(profile)
			if profile != "" && !strings.EqualFold(profile, "Any") &&
				!strings.EqualFold(profile, "Domain") && !strings.EqualFold(profile, "Private") &&
				!strings.EqualFold(profile, "Public") {
				return fmt.Errorf("unsupported firewall profile %q", profile)
			}
		}
	default:
		return fmt.Errorf("unsupported firewall operation %q", change.Operation)
	}
	if len(change.Rule.Program) > 2048 || len(change.Rule.Description) > 2048 {
		return fmt.Errorf("firewall rule program or description is too long")
	}

	return nil
}

// ApplyFirewallRule validates and applies one explicitly confirmed Windows
// Firewall rule mutation. Mutation is disabled until an operator enables it.
func (s *Service) ApplyFirewallRule(
	ctx context.Context,
	change *FirewallRuleChange,
	actor string,
) (err error) {
	if err = validateFirewallRuleChange(change); err != nil {
		return err
	}

	s.mu.Lock()
	allowMutation := s.config.Firewall.AllowMutation
	dryRun := s.config.DryRun
	s.mu.Unlock()
	if !allowMutation {
		return fmt.Errorf("firewall rule changes are disabled")
	}

	fields := map[string]any{
		"operation": change.Operation,
		"rule_id":   change.Rule.ID,
		"name":      change.Rule.Name,
		"dry_run":   dryRun,
	}
	if dryRun {
		s.appendAudit(AuditEvent{
			Type:    "firewall_rule_dry_run",
			Actor:   actor,
			Message: "dry run: firewall rule change validated",
			Fields:  fields,
		})

		return nil
	}

	if err = s.platform.ApplyFirewallRule(ctx, change); err != nil {
		fields["error"] = err.Error()
		s.appendAudit(AuditEvent{
			Type:    "firewall_rule_error",
			Actor:   actor,
			Message: "failed to apply firewall rule change",
			Fields:  fields,
		})

		return err
	}

	s.mu.Lock()
	s.firewallCache = nil
	s.mu.Unlock()
	s.appendAudit(AuditEvent{
		Type:    "firewall_rule_updated",
		Actor:   actor,
		Message: "Windows Firewall rule changed",
		Fields:  fields,
	})

	return nil
}

// SetUserBlocked sets the manual blocked flag of one controlled user and
// persists the configuration.  When blocking is enabled, all currently active
// sessions of the user are locked immediately instead of waiting for the next
// monitor scan; the enforcement then repeats on every scan for newly opened
// sessions until the flag is cleared.
func (s *Service) SetUserBlocked(ctx context.Context, userID string, blocked bool, actor string) (err error) {
	conf := s.ConfigCopy()
	if conf == nil {
		return fmt.Errorf("pccontrol configuration is not loaded")
	}

	found := false
	for i := range conf.Users {
		if conf.Users[i].ID == userID {
			conf.Users[i].Blocked = blocked
			found = true

			break
		}
	}
	if !found {
		return fmt.Errorf("unknown user id %q", userID)
	}

	err = s.UpdateConfig(ctx, conf, actor)
	if err != nil {
		return err
	}

	eventType := "user_unblocked"
	message := "user block removed"
	if blocked {
		eventType = "user_blocked"
		message = "user blocked manually"
	}
	s.appendAudit(AuditEvent{
		Type:    eventType,
		Actor:   actor,
		UserID:  userID,
		Message: message,
		Fields:  map[string]any{"blocked": blocked},
	})

	if !blocked {
		return nil
	}

	// Immediately lock active sessions of the user instead of waiting for the
	// next scan, which can be minutes away.
	sessions, sessErr := s.platform.Sessions(ctx)
	if sessErr != nil {
		return fmt.Errorf("enumerating sessions for immediate lock: %w", sessErr)
	}

	var policy UserPolicy
	for _, u := range conf.Users {
		if u.ID == userID {
			policy = u

			break
		}
	}

	s.mu.Lock()
	for _, sess := range sessions {
		if sess.Username == "" || !sameAccount(policy.Username, sess.Account()) {
			continue
		}
		s.enforceBlockedLocked(ctx, policy, sess)
	}
	s.mu.Unlock()

	return nil
}

// RepairTasks forces scheduled task repair.
func (s *Service) RepairTasks(ctx context.Context, actor string) (err error) {
	s.mu.Lock()
	conf := s.config
	s.mu.Unlock()

	err = s.platform.EnsureTasks(ctx, conf.Watchdog.MainTaskName, conf.Watchdog.WatchdogTaskName)
	if err != nil {
		return err
	}

	s.appendAudit(AuditEvent{
		Type:    "watchdog_manual_repair",
		Actor:   actor,
		Message: "scheduled tasks manually repaired",
	})

	return nil
}

func validateNetworkChange(change *NetworkChange, requireIPConfirmation bool) (err error) {
	if change == nil {
		return fmt.Errorf("empty network change")
	}
	if change.InterfaceIndex <= 0 {
		return fmt.Errorf("interface_index must be positive")
	}
	if !change.SetDNS && !change.SetGateway && !change.SetIPv4 && !change.SetDHCP {
		return fmt.Errorf("no network fields selected")
	}
	if change.SetDHCP && !change.ConfirmNetworkChange {
		return fmt.Errorf("DHCP change requires explicit confirmation")
	}
	if change.SetDHCP && change.SetIPv4 {
		return fmt.Errorf("change DHCP and static IPv4 in separate operations")
	}

	if change.SetDNS {
		for _, server := range change.DNS {
			addr, parseErr := netip.ParseAddr(server)
			if parseErr != nil || !addr.IsValid() {
				return fmt.Errorf("invalid dns server %q", server)
			}
		}
	}

	if change.SetGateway && change.Gateway != "" {
		addr, parseErr := netip.ParseAddr(change.Gateway)
		if parseErr != nil || !addr.Is4() {
			return fmt.Errorf("invalid ipv4 gateway %q", change.Gateway)
		}
	}

	if change.SetIPv4 {
		if requireIPConfirmation && !change.ConfirmIPChange {
			return fmt.Errorf("ipv4 change requires explicit confirmation")
		}
		if len(change.IPv4Addresses) == 0 {
			return fmt.Errorf("at least one ipv4 address/prefix is required")
		}
		for _, value := range change.IPv4Addresses {
			prefix, parseErr := netip.ParsePrefix(value)
			if parseErr != nil || !prefix.Addr().Is4() {
				return fmt.Errorf("invalid ipv4 address/prefix %q", value)
			}
		}
	}

	return nil
}

// ApplyNetworkChange validates and applies a network mutation. A pre-change
// inventory backup is always written before platform mutation is attempted.
func (s *Service) ApplyNetworkChange(
	ctx context.Context,
	change *NetworkChange,
	actor string,
) (err error) {
	s.mu.Lock()
	networkConf := s.config.Network
	dryRun := s.config.DryRun
	s.mu.Unlock()

	if !networkConf.Enabled {
		return fmt.Errorf("network management is disabled")
	}
	if !networkConf.AllowMutation {
		return fmt.Errorf("network mutation is disabled")
	}

	err = validateNetworkChange(change, networkConf.RequireIPConfirmation)
	if err != nil {
		return err
	}

	inventory, err := s.platform.NetworkInventory(ctx)
	if err != nil {
		return fmt.Errorf("getting pre-change network inventory: %w", err)
	}

	interfaceExists := false
	for _, iface := range inventory.Interfaces {
		if iface.Index == change.InterfaceIndex {
			interfaceExists = true
			break
		}
	}
	if !interfaceExists {
		return fmt.Errorf("network interface index %d not found", change.InterfaceIndex)
	}

	backupPath, err := s.store.SaveNetworkBackup(inventory)
	if err != nil {
		return fmt.Errorf("saving network backup: %w", err)
	}

	fields := map[string]any{
		"change":      change,
		"backup_path": backupPath,
		"dry_run":     dryRun,
	}

	if dryRun {
		s.appendAudit(AuditEvent{
			Type:    "network_change_dry_run",
			Actor:   actor,
			Message: "dry run: network change validated and backed up",
			Fields:  fields,
		})

		return nil
	}

	err = s.platform.ApplyNetworkChange(ctx, change)
	if err != nil {
		fields["error"] = err.Error()
		s.appendAudit(AuditEvent{
			Type:    "network_change_error",
			Actor:   actor,
			Message: "failed to apply network change",
			Fields:  fields,
		})

		return err
	}

	s.appendAudit(AuditEvent{
		Type:    "network_changed",
		Actor:   actor,
		Message: "network configuration changed",
		Fields:  fields,
	})

	return nil
}

// PowerSafetyDisarmed returns the current state of the manual power action
// safety latch.
func (s *Service) PowerSafetyDisarmed() (disarmed bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return s.powerDisarmed
}

// SetPowerSafety toggles the manual power action safety latch.  Disarming is
// one-shot: it is consumed by the next power action attempt, and a service
// restart always re-engages the safety.
func (s *Service) SetPowerSafety(disarmed bool, actor string) {
	s.mu.Lock()
	previous := s.powerDisarmed
	s.powerDisarmed = disarmed
	s.mu.Unlock()

	if previous == disarmed {
		return
	}

	eventType := "power_safety_armed"
	message := "manual power action safety engaged"
	if disarmed {
		eventType = "power_safety_disarmed"
		message = "manual power action safety disarmed; the next power action will be executed for real"
	}

	s.appendAudit(AuditEvent{
		Type:    eventType,
		Actor:   actor,
		Message: message,
		Fields:  map[string]any{"disarmed": disarmed},
	})
}

// validatePowerActionRequest validates a manual power action request.
func validatePowerActionRequest(req *PowerActionRequest) (err error) {
	if !powerActionTypes[req.Action] {
		return fmt.Errorf("unsupported power action %q", req.Action)
	}
	if req.TimeoutSeconds < 0 {
		return fmt.Errorf("timeout_seconds must not be negative")
	}
	if req.TimeoutSeconds > maxPowerTimeoutSeconds {
		return fmt.Errorf("timeout_seconds must not exceed %d", maxPowerTimeoutSeconds)
	}

	return nil
}

// ExecutePowerAction validates and performs a manual power action.  While the
// safety latch is engaged the action is only audited.  The abort action always
// executes regardless of the latch, because cancelling a pending shutdown must
// never be blocked.  A successful disarmed attempt consumes the latch before
// execution, so every real action requires a fresh deliberate disarm.
func (s *Service) ExecutePowerAction(
	ctx context.Context,
	req *PowerActionRequest,
	actor string,
) (result *PowerActionResult, err error) {
	if err = validatePowerActionRequest(req); err != nil {
		return nil, err
	}

	fields := map[string]any{
		"action":          req.Action,
		"force":           req.Force,
		"timeout_seconds": req.TimeoutSeconds,
		"comment":         req.Comment,
	}

	// Abort is a pure safety action: it can only cancel a pending shutdown,
	// so it must never be blocked by the latch or consume it.
	if req.Action == PowerActionAbort {
		execErr := s.platform.ExecutePowerAction(ctx, req)
		fields["executed"] = execErr == nil
		if execErr != nil {
			fields["error"] = execErr.Error()
		}
		s.appendAudit(AuditEvent{
			Type:    "power_action",
			Actor:   actor,
			Message: "shutdown abort requested",
			Fields:  fields,
		})

		if execErr != nil {
			return nil, fmt.Errorf("aborting shutdown: %w", execErr)
		}

		return &PowerActionResult{Executed: true}, nil
	}

	s.mu.Lock()
	disarmed := s.powerDisarmed
	if disarmed {
		// Consume the one-shot permission before executing, so even a failed
		// attempt cannot be repeated without a fresh deliberate disarm.
		s.powerDisarmed = false
	}
	s.mu.Unlock()

	if disarmed {
		s.appendAudit(AuditEvent{
			Type:    "power_safety_armed",
			Actor:   actor,
			Message: "manual power action safety automatically re-engaged",
			Fields:  map[string]any{"disarmed": false},
		})
	}

	if !disarmed {
		s.appendAudit(AuditEvent{
			Type:    "power_action_simulated",
			Actor:   actor,
			Message: "power action not executed: safety latch is engaged",
			Fields:  fields,
		})

		return &PowerActionResult{Executed: false, Reason: "safety_latch_engaged"}, nil
	}

	result = &PowerActionResult{}

	var execErr error
	switch req.Action {
	case PowerActionLogoff:
		execErr = s.logoffInteractiveSessions(ctx, result)
	case PowerActionLock:
		execErr = s.lockInteractiveSessions(ctx, result)
	default:
		execErr = s.executeManualPowerAction(ctx, req, actor)
	}

	fields["executed"] = execErr == nil
	fields["affected_sessions"] = result.AffectedSessions
	if execErr != nil {
		fields["error"] = execErr.Error()
	}

	s.appendAudit(AuditEvent{
		Type:    "power_action",
		Actor:   actor,
		Message: "power action executed",
		Fields:  fields,
	})

	if execErr != nil {
		return nil, fmt.Errorf("executing power action %q: %w", req.Action, execErr)
	}

	result.Executed = true

	return result, nil
}

// executeManualPowerAction lets an explicit shutdown or restart replace an
// active PC Control timer. Windows permits only one pending shutdown, so the
// timer must be canceled before the manual action is submitted. If the
// requested action fails, the saved PC Control timers are restored.
func (s *Service) executeManualPowerAction(
	ctx context.Context,
	req *PowerActionRequest,
	actor string,
) (err error) {
	if req.Action != PowerActionShutdown && req.Action != PowerActionReboot &&
		req.Action != PowerActionRebootApps && req.Action != PowerActionRebootRecovery {
		return s.platform.ExecutePowerAction(ctx, req)
	}

	s.mu.Lock()
	previousTimers := make(map[string]*TimerState)
	for userID, userState := range s.state.Users {
		if userState != nil && userState.Timer != nil {
			previousTimers[userID] = cloneJSON(userState.Timer)
		}
	}
	previousSystemShutdown := cloneJSON(s.state.SystemShutdown)
	hadTrackedShutdown := len(previousTimers) > 0 || previousSystemShutdown != nil

	if hadTrackedShutdown {
		for userID := range previousTimers {
			s.state.Users[userID].Timer = nil
		}
		s.state.SystemShutdown = nil
		if err = s.store.SaveState(s.state); err != nil {
			for userID, timer := range previousTimers {
				s.state.Users[userID].Timer = timer
			}
			s.state.SystemShutdown = previousSystemShutdown
			s.mu.Unlock()
			return fmt.Errorf("preparing manual power action: %w", err)
		}
		// There may be no OS-level shutdown, or the tracked countdown may
		// already have expired. In either case the requested action is next.
		_ = s.platform.CancelShutdown(ctx)
	}

	err = s.platform.ExecutePowerAction(ctx, req)
	if err != nil && strings.Contains(err.Error(), "1190") {
		// A shutdown can also be pending outside PC Control, or be created
		// concurrently with this request. Retry once after aborting it.
		if cancelErr := s.platform.CancelShutdown(ctx); cancelErr == nil {
			err = s.platform.ExecutePowerAction(ctx, req)
		}
	}
	if err == nil {
		s.mu.Unlock()
		if hadTrackedShutdown {
			s.appendAudit(AuditEvent{
				Type:    "timer_preempted_by_manual_power",
				Actor:   actor,
				Message: "active PC Control shutdown timer was replaced by a manual power action",
				Fields:  map[string]any{"action": req.Action, "cancelled_timers": len(previousTimers)},
			})
		}

		return nil
	}

	for userID, timer := range previousTimers {
		s.state.Users[userID].Timer = timer
	}
	s.state.SystemShutdown = nil
	if hadTrackedShutdown {
		if len(previousTimers) > 0 {
			if restoreErr := s.applySystemShutdownLocked(ctx); restoreErr != nil {
				s.logger.Error("restoring PC Control shutdown timer after failed manual power action", "error", restoreErr)
			}
		} else if previousSystemShutdown != nil {
			seconds := int(previousSystemShutdown.Deadline.Sub(s.now()).Seconds() + 0.5)
			if seconds < 1 {
				seconds = 1
			}
			if !s.config.DryRun {
				if restoreErr := s.platform.Shutdown(ctx, seconds, previousSystemShutdown.Comment); restoreErr != nil {
					s.logger.Error("restoring system shutdown after failed manual power action", "error", restoreErr)
				} else {
					s.state.SystemShutdown = previousSystemShutdown
				}
			} else {
				s.state.SystemShutdown = previousSystemShutdown
			}
		}
		if saveErr := s.store.SaveState(s.state); saveErr != nil {
			s.logger.Error("saving restored PC Control shutdown timer after failed manual power action", "error", saveErr)
		}
	}
	s.mu.Unlock()

	return err
}

// logoffInteractiveSessions logs off all interactive user sessions.  System
// and service sessions without an associated account are skipped.
func (s *Service) logoffInteractiveSessions(ctx context.Context, result *PowerActionResult) (err error) {
	sessions, err := s.platform.Sessions(ctx)
	if err != nil {
		return fmt.Errorf("enumerating sessions: %w", err)
	}

	var errs []error
	for _, sess := range sessions {
		if sess.Username == "" {
			continue
		}

		if logoffErr := s.platform.LogoffSession(ctx, sess.ID); logoffErr != nil {
			errs = append(errs, fmt.Errorf("session %d (%s): %w", sess.ID, sess.Account(), logoffErr))

			continue
		}

		result.AffectedSessions = append(result.AffectedSessions, sess.ID)
	}

	if len(errs) != 0 {
		return fmt.Errorf("logging off sessions: %v", errs)
	}

	return nil
}

// lockInteractiveSessions locks all interactive user sessions.  System and
// service sessions without an associated account are skipped.  Applications
// keep running in the locked sessions.
func (s *Service) lockInteractiveSessions(ctx context.Context, result *PowerActionResult) (err error) {
	sessions, err := s.platform.Sessions(ctx)
	if err != nil {
		return fmt.Errorf("enumerating sessions: %w", err)
	}

	var errs []error
	for _, sess := range sessions {
		if sess.Username == "" {
			continue
		}

		if lockErr := s.platform.LockSession(ctx, sess.ID); lockErr != nil {
			errs = append(errs, fmt.Errorf("session %d (%s): %w", sess.ID, sess.Account(), lockErr))

			continue
		}

		result.AffectedSessions = append(result.AffectedSessions, sess.ID)
	}

	if len(errs) != 0 {
		return fmt.Errorf("locking sessions: %v", errs)
	}

	return nil
}

func (s *Service) appendAudit(event AuditEvent) {
	if event.Time.IsZero() {
		event.Time = s.now()
	}
	if err := s.store.AppendAudit(event); err != nil {
		s.logger.Error("appending pccontrol audit", "error", err)
	}
}
