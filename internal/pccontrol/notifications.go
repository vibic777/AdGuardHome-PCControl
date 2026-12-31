package pccontrol

import (
	"context"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
)

// notificationTickInterval is the period of the fine-grained notification
// loop.  It is deliberately independent of the coarse monitor scan interval
// so warnings reach the user close to their configured thresholds even when
// scans run only once in five minutes.
const notificationTickInterval = 15 * time.Second

// notificationTitle is the fixed title of every notification message box.
const notificationTitle = "Родительский контроль"

// renderNotificationTemplate substitutes the template macros with real
// values.  {{TIME}} is the remaining time in whole minutes rounded up,
// {{DEADLINE}} is the wall-clock shutdown time, {{USER}} is the account
// name.  Unknown macros are left untouched.
func renderNotificationTemplate(
	template string,
	remaining time.Duration,
	deadline time.Time,
	username string,
) (out string) {
	minutes := 0
	if remaining > 0 {
		minutes = int((remaining + time.Minute - 1) / time.Minute)
	}

	replacer := strings.NewReplacer(
		"{{TIME}}", strconv.Itoa(minutes),
		"{{DEADLINE}}", deadline.Format("15:04"),
		"{{USER}}", username,
		"{{CHANGE}}", "",
	)

	return replacer.Replace(template)
}

func renderTimerAdjustmentTemplate(template string, remaining time.Duration, deadline time.Time, username, change string) string {
	minutes := 0
	if remaining > 0 {
		minutes = int((remaining + time.Minute - 1) / time.Minute)
	}
	return strings.NewReplacer(
		"{{TIME}}", strconv.Itoa(minutes),
		"{{DEADLINE}}", deadline.Format("15:04"),
		"{{USER}}", username,
		"{{CHANGE}}", change,
	).Replace(template)
}

// pendingNotification is one message waiting to be delivered.
type pendingNotification struct {
	key       string
	kind      string
	userID    string
	sessionID uint32
	text      string
	warning   bool
	remaining int
}

// notificationLoop ticks the fine-grained notification scan.
func (s *Service) notificationLoop(ctx context.Context) {
	for {
		s.scanNotifications(ctx)

		select {
		case <-ctx.Done():
			return
		case <-time.After(notificationTickInterval):
		}
	}
}

// scanNotifications delivers due login and warning messages.  Messages are
// never sent in dry-run mode: warnings about a shutdown that will not happen
// would teach the child to ignore them.  The operator can still preview the
// rendering with the explicit test endpoint.
func (s *Service) scanNotifications(ctx context.Context) {
	s.mu.Lock()
	if !s.config.Enabled || !s.config.Notifications.Enabled || s.config.DryRun {
		s.mu.Unlock()

		return
	}

	// Collect users with a running timer first; without any timer there is
	// nothing to notify about and the session enumeration can be skipped.
	type timerInfo struct {
		userID   string
		username string
		deadline time.Time
		started  time.Time
	}
	timers := []timerInfo{}
	for userID, st := range s.state.Users {
		if st.Timer == nil {
			continue
		}
		policy, ok := s.userPolicyLocked(userID)
		if !ok || !policy.Enabled {
			continue
		}
		timers = append(timers, timerInfo{
			userID:   userID,
			username: policy.Username,
			deadline: st.Timer.Deadline,
			started:  st.Timer.StartedAt,
		})
	}
	conf := s.config.Notifications
	now := s.now()
	s.mu.Unlock()

	// Pruning runs even with no live timers: cancellation must reset the
	// dedupe memory so a restarted timer notifies again.
	s.pruneNotificationMarkers()

	if len(timers) == 0 {
		return
	}

	sessions, err := s.platform.Sessions(ctx)
	if err != nil {
		s.logger.Error("enumerating sessions for notifications", "error", err)

		return
	}

	s.mu.Lock()
	pending := []pendingNotification{}
	for _, timer := range timers {
		remaining := timer.deadline.Sub(now)
		remainingMinutes := 0
		if remaining > 0 {
			remainingMinutes = int((remaining + time.Minute - 1) / time.Minute)
		}

		for _, sess := range sessions {
			if sess.Username == "" || !isUserSessionState(sess.State) {
				continue
			}
			if !sameAccount(timer.username, sess.Account()) {
				continue
			}

			loginKey := fmt.Sprintf("login/%s/%d/%d", timer.userID, sess.ID, timer.started.Unix())
			if !s.notifiedSent[loginKey] {
				text := renderNotificationTemplate(conf.LoginTemplate, remaining, timer.deadline, sess.Username)
				pending = append(pending, pendingNotification{
					key:       loginKey,
					kind:      "login",
					userID:    timer.userID,
					sessionID: sess.ID,
					text:      text,
					warning:   false,
					remaining: remainingMinutes,
				})
			}

			thresholds := append([]int(nil), conf.WarningMinutes...)
			sort.Sort(sort.Reverse(sort.IntSlice(thresholds)))
			for _, minutes := range thresholds {
				if remaining > time.Duration(minutes)*time.Minute {
					continue
				}
				key := fmt.Sprintf("warning/%s/%d/%d/%d", timer.userID, sess.ID, timer.started.Unix(), minutes)
				if s.notifiedSent[key] {
					continue
				}
				text := renderNotificationTemplate(conf.WarningTemplate, remaining, timer.deadline, sess.Username)
				pending = append(pending, pendingNotification{
					key:       key,
					kind:      "warning",
					userID:    timer.userID,
					sessionID: sess.ID,
					text:      text,
					warning:   true,
					remaining: remainingMinutes,
				})

				break
			}
		}
	}
	s.mu.Unlock()

	for _, msg := range pending {
		if err := s.platform.SendSessionMessage(ctx, msg.sessionID, notificationTitle, msg.text, msg.warning); err != nil {
			s.logger.Error(
				"sending session notification",
				"kind", msg.kind,
				"session_id", msg.sessionID,
				"error", err,
			)

			continue
		}

		s.mu.Lock()
		s.notifiedSent[msg.key] = true
		s.mu.Unlock()

		s.appendAudit(AuditEvent{
			Type:    "notification_sent",
			UserID:  msg.userID,
			Message: "session notification shown: " + msg.kind,
			Fields: map[string]any{
				"session_id":        msg.sessionID,
				"kind":              msg.kind,
				"minutes_remaining": msg.remaining,
				"text":              msg.text,
			},
		})
	}

}

// pruneNotificationMarkers drops dedupe keys whose timer no longer exists so
// a restarted timer notifies again.
func (s *Service) pruneNotificationMarkers() {
	s.mu.Lock()
	defer s.mu.Unlock()

	live := map[string]bool{}
	for userID, st := range s.state.Users {
		if st.Timer == nil {
			continue
		}
		live[fmt.Sprintf("%s/%d", userID, st.Timer.StartedAt.Unix())] = true
	}

	for key := range s.notifiedSent {
		// Keys are shaped kind/userID/sessionID/timerStartedUnix[/minutes].
		parts := strings.Split(key, "/")
		if len(parts) < 4 {
			delete(s.notifiedSent, key)

			continue
		}
		identity := parts[1] + "/" + parts[3]
		if !live[identity] {
			delete(s.notifiedSent, key)
		}
	}
}

// TestNotification renders the configured warning template with live timer
// or sample values and sends it to the active sessions of controlled users.
// It works regardless of dry-run so the operator can validate the end-to-end
// pipeline before enforcement goes live.
func (s *Service) TestNotification(ctx context.Context, actor string) (sent int, err error) {
	s.mu.Lock()
	conf := s.config.Notifications
	usernames := []string{}
	for _, policy := range s.config.Users {
		if policy.Enabled {
			usernames = append(usernames, policy.Username)
		}
	}
	now := s.now()
	timers := map[string]*TimerState{}
	for userID, st := range s.state.Users {
		if st.Timer != nil {
			policy, ok := s.userPolicyLocked(userID)
			if ok {
				timers[policy.Username] = st.Timer
			}
		}
	}
	s.mu.Unlock()

	if len(usernames) == 0 {
		return 0, fmt.Errorf("no enabled controlled users")
	}

	sessions, err := s.platform.Sessions(ctx)
	if err != nil {
		return 0, fmt.Errorf("enumerating sessions: %w", err)
	}

	delivered := 0
	for _, sess := range sessions {
		if sess.Username == "" || !isUserSessionState(sess.State) {
			continue
		}
		matched := ""
		for _, username := range usernames {
			if sameAccount(username, sess.Account()) {
				matched = username

				break
			}
		}
		if matched == "" {
			continue
		}

		remaining := 15 * time.Minute
		deadline := now.Add(remaining)
		if timer, ok := timers[matched]; ok {
			deadline = timer.Deadline
			remaining = deadline.Sub(now)
			if remaining < 0 {
				remaining = 0
			}
		}

		text := renderNotificationTemplate(conf.WarningTemplate, remaining, deadline, sess.Username)
		if err := s.platform.SendSessionMessage(ctx, sess.ID, notificationTitle, text, true); err != nil {
			s.logger.Error("sending test notification", "session_id", sess.ID, "error", err)

			continue
		}
		delivered++
	}

	if delivered == 0 {
		return 0, fmt.Errorf("no active controlled-user session found")
	}

	s.appendAudit(AuditEvent{
		Type:    "notification_test",
		Actor:   actor,
		Message: "test notification sent",
		Fields:  map[string]any{"sessions": delivered},
	})

	return delivered, nil
}

// ActiveSessions enumerates the current Windows sessions for the message
// sender UI.  It is a thin read-only passthrough.
func (s *Service) ActiveSessions(ctx context.Context) (sessions []Session, err error) {
	return s.platform.Sessions(ctx)
}

// SendCustomNotification delivers an operator-written message into the
// chosen session.  The text is capped to keep the message box readable and
// to mirror the template length validation.
func (s *Service) SendCustomNotification(
	ctx context.Context,
	sessionID uint32,
	text string,
	actor string,
) (err error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return fmt.Errorf("message text is required")
	}
	if len(text) > 800 {
		return fmt.Errorf("message text too long")
	}

	if err := s.platform.SendSessionMessage(ctx, sessionID, notificationTitle, text, true); err != nil {
		s.appendAudit(AuditEvent{
			Type:    "notification_error",
			Actor:   actor,
			Message: "failed to send custom session message",
			Fields:  map[string]any{"session_id": sessionID, "error": err.Error()},
		})

		return fmt.Errorf("sending session message: %w", err)
	}

	s.appendAudit(AuditEvent{
		Type:    "notification_manual",
		Actor:   actor,
		Message: "custom session message sent",
		Fields:  map[string]any{"session_id": sessionID, "text": text},
	})

	return nil
}
