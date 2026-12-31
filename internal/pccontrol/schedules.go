package pccontrol

import (
	"sort"
	"time"
)

// activeAutologonSchedule returns the highest-priority enabled profile whose
// weekday or exact-date selector and one of its local time windows match now.
func activeAutologonSchedule(policy UserPolicy, now time.Time) (profile *AutologonSchedule, windowEnd time.Time) {
	profiles := make([]AutologonSchedule, 0, len(policy.AutologonSchedules))
	for _, candidate := range policy.AutologonSchedules {
		if candidate.Enabled && scheduleMatchesDate(candidate, now) {
			profiles = append(profiles, candidate)
		}
	}
	sort.Slice(profiles, func(i, j int) bool {
		if profiles[i].HighestPriority != profiles[j].HighestPriority {
			return profiles[i].HighestPriority
		}
		if profiles[i].Priority != profiles[j].Priority {
			return profiles[i].Priority < profiles[j].Priority
		}
		return profiles[i].ID < profiles[j].ID
	})

	for i := range profiles {
		if end, ok := scheduleWindowAt(profiles[i], now); ok {
			return &profiles[i], end
		}
	}

	return nil, time.Time{}
}

func scheduleMatchesDate(schedule AutologonSchedule, day time.Time) (matches bool) {
	date := day.Format("2006-01-02")
	for _, exactDate := range schedule.Dates {
		if exactDate == date {
			return true
		}
	}
	for _, weekday := range schedule.Weekdays {
		if weekday == int(day.Weekday()) {
			return true
		}
	}

	return false
}

func scheduleWindowAt(schedule AutologonSchedule, now time.Time) (end time.Time, active bool) {
	local := now.In(now.Location())
	year, month, day := local.Date()
	for _, window := range schedule.Windows {
		startClock, startErr := time.Parse("15:04", window.Start)
		endClock, endErr := time.Parse("15:04", window.End)
		if startErr != nil || endErr != nil {
			continue
		}
		start := time.Date(year, month, day, startClock.Hour(), startClock.Minute(), 0, 0, local.Location())
		candidateEnd := time.Date(year, month, day, endClock.Hour(), endClock.Minute(), 0, 0, local.Location())
		if !local.Before(start) && local.Before(candidateEnd) {
			return candidateEnd, true
		}
	}

	return time.Time{}, false
}

func nextAutologonWindow(schedule AutologonSchedule, now time.Time) (next time.Time) {
	local := now.In(now.Location())
	startOfDay := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, local.Location())
	for offset := 0; offset <= 366*5; offset++ {
		day := startOfDay.AddDate(0, 0, offset)
		if !scheduleMatchesDate(schedule, day) {
			continue
		}
		for _, window := range schedule.Windows {
			startClock, err := time.Parse("15:04", window.Start)
			if err != nil {
				continue
			}
			candidate := time.Date(day.Year(), day.Month(), day.Day(), startClock.Hour(), startClock.Minute(), 0, 0, day.Location())
			if candidate.After(local) && (next.IsZero() || candidate.Before(next)) {
				next = candidate
			}
		}
		if !next.IsZero() && offset > 7 && len(schedule.Dates) == 0 {
			break
		}
	}

	return next
}

func scheduleQuotaAllows(profile AutologonSchedule, state *UserState, now time.Time) (allowed bool) {
	limits := []struct {
		period Period
		limit  int
	}{
		{PeriodDay, profile.LoginLimit.Daily},
		{PeriodWeek, profile.LoginLimit.Weekly},
		{PeriodMonth, profile.LoginLimit.Monthly},
		{PeriodYear, profile.LoginLimit.Yearly},
	}
	for _, item := range limits {
		if item.limit <= 0 || state == nil {
			continue
		}
		quota := state.ScheduleLoginQuotas[profile.ID][item.period]
		if quota != nil && quota.PeriodStart.Equal(periodStart(now, item.period)) && quota.Count >= item.limit {
			return false
		}
	}

	return true
}

func scheduleQuotaSummaries(profile AutologonSchedule, state *UserState, now time.Time) (summaries []LoginQuotaSummary) {
	for _, item := range []struct {
		period Period
		limit  int
	}{
		{PeriodDay, profile.LoginLimit.Daily},
		{PeriodWeek, profile.LoginLimit.Weekly},
		{PeriodMonth, profile.LoginLimit.Monthly},
		{PeriodYear, profile.LoginLimit.Yearly},
	} {
		used := 0
		if state != nil {
			if quota := state.ScheduleLoginQuotas[profile.ID][item.period]; quota != nil && quota.PeriodStart.Equal(periodStart(now, item.period)) {
				used = quota.Count
			}
		}
		remaining := -1
		if item.limit > 0 {
			remaining = max(0, item.limit-used)
		}
		summaries = append(summaries, LoginQuotaSummary{Period: item.period, Limit: item.limit, Used: used, Remaining: remaining})
	}

	return summaries
}
