package pccontrol

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupNotificationService(t *testing.T, now time.Time, dryRun bool) (s *Service, platform *fakePlatform) {
	t.Helper()

	platform = &fakePlatform{
		sessions: []Session{{ID: 7, Username: "user", Domain: "CHILDPC", State: 0}},
	}
	s = newTestService(t, platform, now)
	s.config = defaultConfig()
	s.config.Enabled = true
	s.config.DryRun = dryRun
	s.config.Users = []UserPolicy{testUserPolicy()}
	s.state = newEmptyState()

	return s, platform
}

func startTestTimer(t *testing.T, s *Service, minutes int) {
	t.Helper()
	require.NoError(t, s.StartTimer(context.Background(), "child", minutes, "", "test"))
}

func TestRenderNotificationTemplate(t *testing.T) {
	deadline := time.Date(2026, 12, 27, 17, 38, 0, 0, time.Local)

	out := renderNotificationTemplate(
		"Осталось {{TIME}} мин до {{DEADLINE}}, {{USER}}!",
		9*time.Minute+30*time.Second,
		deadline,
		"user",
	)
	assert.Equal(t, "Осталось 10 мин до 17:38, user!", out)

	// Rounded up: 30 seconds still count as a whole minute.
	out = renderNotificationTemplate("{{TIME}}", 30*time.Second, deadline, "user")
	assert.Equal(t, "1", out)

	// Past deadlines render zero, never a negative number.
	out = renderNotificationTemplate("{{TIME}}", -5*time.Minute, deadline, "user")
	assert.Equal(t, "0", out)

	// Unknown macros survive untouched.
	out = renderNotificationTemplate("{{UNKNOWN}}", time.Minute, deadline, "user")
	assert.Equal(t, "{{UNKNOWN}}", out)
}

func TestRenderTimerAdjustmentTemplate(t *testing.T) {
	deadline := time.Date(2026, 12, 29, 21, 44, 0, 0, time.Local)
	out := renderTimerAdjustmentTemplate(
		"{{USER}}, время {{CHANGE}}. Выключение в {{DEADLINE}}, осталось {{TIME}} минут.",
		64*time.Minute+30*time.Second,
		deadline,
		"CHILDPC\\user",
		"добавлено 15 минут",
	)
	assert.Equal(t, "CHILDPC\\user, время добавлено 15 минут. Выключение в 21:44, осталось 65 минут.", out)
}

func TestAdjustTimerNotifiesUserForBothDirections(t *testing.T) {
	now := time.Date(2026, 12, 29, 20, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, false)
	require.NoError(t, s.StartTimer(context.Background(), "child", 65, "", "test"))

	require.NoError(t, s.AdjustTimer(context.Background(), "child", 15, "", "test"))
	require.Len(t, platform.messages, 1)
	added := platform.messages[0]
	assert.Equal(t, uint32(7), added.sessionID)
	assert.False(t, added.warning)
	assert.Contains(t, added.text, "добавлено 15 минут; компьютер выключится")
	assert.Contains(t, added.text, "Осталось 80 минут")
	assert.Contains(t, added.text, now.Add(80*time.Minute).Format("15:04"))

	require.NoError(t, s.AdjustTimer(context.Background(), "child", -20, "", "test"))
	require.Len(t, platform.messages, 2)
	reduced := platform.messages[1]
	assert.Equal(t, uint32(7), reduced.sessionID)
	assert.True(t, reduced.warning)
	assert.Contains(t, reduced.text, "убавлено 20 минут; компьютер выключится")
	assert.Contains(t, reduced.text, "Осталось 60 минут")
	assert.Contains(t, reduced.text, now.Add(60*time.Minute).Format("15:04"))
}

func TestDefaultShutdownTemplateRendersUserActionTimeAndDeadline(t *testing.T) {
	now := time.Date(2026, 12, 29, 20, 0, 0, 0, time.Local)
	s, _ := setupNotificationService(t, now, false)
	s.config.Users[0].Shutdown.Comment = DefaultShutdownCommentTemplate
	require.NoError(t, s.StartTimer(context.Background(), "child", 65, "", "test"))

	comment := s.state.Users["child"].Timer.Comment
	assert.Contains(t, comment, "user")
	assert.Contains(t, comment, "компьютер выключится")
	assert.Contains(t, comment, now.Add(65*time.Minute).Format("15:04"))
	assert.Contains(t, comment, "65 минут")
}

func TestLoginNotificationSentOncePerTimer(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, false)
	ctx := context.Background()

	startTestTimer(t, s, 65)

	s.scanNotifications(ctx)
	require.Len(t, platform.messages, 1)
	msg := platform.messages[0]
	assert.Equal(t, uint32(7), msg.sessionID)
	assert.False(t, msg.warning)
	assert.Contains(t, msg.text, "user")
	assert.Contains(t, msg.text, "65")
	assert.Contains(t, msg.text, now.Add(65*time.Minute).Format("15:04"))

	// Same tick again — dedupe, no repeats.
	s.scanNotifications(ctx)
	assert.Len(t, platform.messages, 1)
}

func TestWarningNotificationAtThreshold(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, false)
	ctx := context.Background()

	// 11 minutes remaining — above the 10-minute threshold, only login fires.
	startTestTimer(t, s, 11)
	s.scanNotifications(ctx)
	require.Len(t, platform.messages, 1)
	assert.False(t, platform.messages[0].warning)

	// Move the deadline into the 10-minute window.
	s.state.Users["child"].Timer.Deadline = now.Add(9 * time.Minute)
	s.scanNotifications(ctx)
	require.Len(t, platform.messages, 2)
	warning := platform.messages[1]
	assert.True(t, warning.warning)
	assert.Contains(t, warning.text, "9")
	assert.NotContains(t, warning.text, "{{TIME}}")

	// The 5-minute threshold fires later with real remaining time.
	s.state.Users["child"].Timer.Deadline = now.Add(4 * time.Minute)
	s.scanNotifications(ctx)
	require.Len(t, platform.messages, 3)
	assert.Contains(t, platform.messages[2].text, "4")
}

func TestNotificationsSuppressedInDryRun(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, true)
	ctx := context.Background()

	// A dry-run timer never schedules shutdowns, but StartTimer itself is a
	// manual action that works in dry-run; force state directly instead.
	st := s.userStateLocked("child")
	st.Timer = &TimerState{
		UserID:    "child",
		StartedAt: now,
		Deadline:  now.Add(65 * time.Minute),
		Minutes:   65,
		Reason:    "test",
	}

	s.scanNotifications(ctx)
	assert.Empty(t, platform.messages)
}

func TestNotificationMarkersPrunedAfterTimerRestart(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, false)
	ctx := context.Background()

	startTestTimer(t, s, 65)
	s.scanNotifications(ctx)
	require.Len(t, platform.messages, 1)

	// Cancel and restart — a fresh timer must notify again.
	require.NoError(t, s.CancelTimer(ctx, "child", "test"))
	s.scanNotifications(ctx)
	startTestTimer(t, s, 65)
	s.scanNotifications(ctx)
	assert.Len(t, platform.messages, 2)
}

func TestTestNotificationBypassesDryRun(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, true)
	ctx := context.Background()

	sent, err := s.TestNotification(ctx, "tester")
	require.NoError(t, err)
	assert.Equal(t, 1, sent)
	require.Len(t, platform.messages, 1)
	assert.True(t, platform.messages[0].warning)
	// No timer — the sample substitution fills in plausible values.
	assert.NotContains(t, platform.messages[0].text, "{{TIME}}")
	assert.NotContains(t, platform.messages[0].text, "{{DEADLINE}}")
}

func TestTestNotificationUsesLiveTimerValues(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, false)
	ctx := context.Background()

	startTestTimer(t, s, 42)

	sent, err := s.TestNotification(ctx, "tester")
	require.NoError(t, err)
	assert.Equal(t, 1, sent)
	require.Len(t, platform.messages, 1)
	assert.Contains(t, platform.messages[0].text, "42")
}

func TestNotificationConfigValidation(t *testing.T) {
	conf := defaultConfig()
	conf.Users = []UserPolicy{testUserPolicy()}
	require.NoError(t, conf.normalized().validate())

	bad := defaultConfig()
	bad.Users = []UserPolicy{testUserPolicy()}
	bad.Notifications.WarningMinutes = []int{0}
	require.Error(t, bad.normalized().validate())

	bad = defaultConfig()
	bad.Users = []UserPolicy{testUserPolicy()}
	bad.Notifications.WarningMinutes = []int{500}
	require.Error(t, bad.normalized().validate())
}

func TestNotificationDefaultsFilled(t *testing.T) {
	conf := &Config{}
	normalized := conf.normalized()
	assert.True(t, normalized.Notifications.Enabled)
	assert.NotEmpty(t, normalized.Notifications.LoginTemplate)
	assert.NotEmpty(t, normalized.Notifications.WarningTemplate)
	assert.Equal(t, []int{10, 5}, normalized.Notifications.WarningMinutes)
}

func TestSendCustomNotification(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.Local)
	s, platform := setupNotificationService(t, now, false)
	ctx := context.Background()

	err := s.SendCustomNotification(ctx, 7, "  Произвольное сообщение  ", "tester")
	require.NoError(t, err)
	require.Len(t, platform.messages, 1)
	assert.Equal(t, uint32(7), platform.messages[0].sessionID)
	assert.Equal(t, "Произвольное сообщение", platform.messages[0].text)

	require.Error(t, s.SendCustomNotification(ctx, 7, "   ", "tester"))
	require.Error(t, s.SendCustomNotification(ctx, 7, strings.Repeat("x", 801), "tester"))
	assert.Len(t, platform.messages, 1)
}
