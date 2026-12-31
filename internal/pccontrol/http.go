package pccontrol

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
)

// HTTPHandler exposes Service through the AdGuard Home /control API.
type HTTPHandler struct {
	service *Service
	logger  *slog.Logger
	actor   func(r *http.Request) string
}

// NewHTTPHandler returns a new API handler. actor may be nil.
func NewHTTPHandler(
	service *Service,
	logger *slog.Logger,
	actor func(r *http.Request) string,
) (h *HTTPHandler) {
	if actor == nil {
		actor = func(*http.Request) string { return "unknown" }
	}

	return &HTTPHandler{
		service: service,
		logger:  logger,
		actor:   actor,
	}
}

// Register registers all PC Control endpoints.
func (h *HTTPHandler) Register(reg interface {
	Register(method, path string, h http.HandlerFunc)
}) {
	reg.Register(http.MethodGet, "/control/pccontrol/status", h.handleStatus)
	reg.Register(http.MethodGet, "/control/pccontrol/config", h.handleGetConfig)
	reg.Register(http.MethodPut, "/control/pccontrol/config/update", h.handlePutConfig)

	reg.Register(http.MethodGet, "/control/pccontrol/users", h.handleUsers)
	reg.Register(http.MethodPut, "/control/pccontrol/users/{id}", h.handlePutUser)
	reg.Register(http.MethodPost, "/control/pccontrol/users/{id}/reset_counter", h.handleResetCounter)

	reg.Register(http.MethodPost, "/control/pccontrol/timer/start", h.handleTimerStart)
	reg.Register(http.MethodPost, "/control/pccontrol/timer/cancel", h.handleTimerCancel)
	reg.Register(http.MethodPost, "/control/pccontrol/timer/reset", h.handleTimerReset)

	reg.Register(http.MethodGet, "/control/pccontrol/apps/policies", h.handleGetAppPolicies)
	reg.Register(http.MethodPut, "/control/pccontrol/apps/policies/update", h.handlePutAppPolicies)
	reg.Register(http.MethodGet, "/control/pccontrol/apps/installed", h.handleInstalledApps)
	reg.Register(http.MethodGet, "/control/pccontrol/apps/running", h.handleRunningApps)
	reg.Register(http.MethodGet, "/control/pccontrol/apps/usage", h.handleApplicationUsage)

	reg.Register(http.MethodPost, "/control/pccontrol/notifications/test", h.handleNotificationTest)
	reg.Register(http.MethodPost, "/control/pccontrol/notifications/send", h.handleNotificationSend)
	reg.Register(http.MethodGet, "/control/pccontrol/sessions", h.handleSessions)
	reg.Register(http.MethodGet, "/control/pccontrol/network", h.handleNetwork)
	reg.Register(http.MethodPost, "/control/pccontrol/network/apply", h.handleNetworkApply)

	reg.Register(http.MethodGet, "/control/pccontrol/audit", h.handleAudit)
	reg.Register(http.MethodPost, "/control/pccontrol/watchdog/repair", h.handleWatchdogRepair)

	reg.Register(http.MethodPost, "/control/pccontrol/power", h.handlePowerAction)
	reg.Register(http.MethodPost, "/control/pccontrol/power/safety", h.handlePowerSafety)

	reg.Register(http.MethodPost, "/control/pccontrol/users/{id}/block", h.handleUserBlock)
	reg.Register(http.MethodPost, "/control/pccontrol/users/{id}/grant", h.handleUserGrant)
	reg.Register(http.MethodPost, "/control/pccontrol/users/{id}/timer/adjust", h.handleTimerAdjust)
	reg.Register(http.MethodGet, "/control/pccontrol/firewall", h.handleFirewall)
	reg.Register(http.MethodPost, "/control/pccontrol/firewall/apply", h.handleFirewallApply)

	reg.Register(http.MethodGet, "/control/pccontrol/accounts", h.handleAccounts)
	reg.Register(http.MethodGet, "/control/pccontrol/accounts/groups", h.handleAccountGroups)
	reg.Register(http.MethodPost, "/control/pccontrol/accounts/set_enabled", h.handleAccountSetEnabled)
	reg.Register(http.MethodPost, "/control/pccontrol/accounts/groups/set_member", h.handleAccountGroupSetMember)
	reg.Register(http.MethodPost, "/control/pccontrol/accounts/set_password", h.handleAccountSetPassword)
	reg.Register(http.MethodGet, "/control/pccontrol/autologon", h.handleAutologonGet)
	reg.Register(http.MethodPost, "/control/pccontrol/autologon/update", h.handleAutologonSet)
}

func (h *HTTPHandler) handleTimerAdjust(w http.ResponseWriter, r *http.Request) {
	req := &TimerAdjustmentRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}
	if err := h.service.AdjustTimer(r.Context(), r.PathValue("id"), req.MinutesDelta, req.Comment, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}
	h.writeJSON(r, w, h.service.StatusCopy())
}

// userGrantRequest is the request body of the time-grant endpoint.
type userGrantRequest struct {
	Minutes int `json:"minutes"`
}

// handleUserGrant extends today's time budget of one controlled user.
func (h *HTTPHandler) handleUserGrant(w http.ResponseWriter, r *http.Request) {
	req := &userGrantRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	err := h.service.GrantMinutes(r.Context(), r.PathValue("id"), req.Minutes, h.actor(r))
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy().Users)
}

// handleAutologonGet returns the automatic logon configuration without the
// password.
func (h *HTTPHandler) handleAutologonGet(w http.ResponseWriter, r *http.Request) {
	status, err := h.service.AutologonStatus(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, status)
}

// handleAutologonSet configures or disables automatic logon.
func (h *HTTPHandler) handleAutologonSet(w http.ResponseWriter, r *http.Request) {
	req := &AutologonConfig{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	if err := h.service.SetAutologon(r.Context(), req, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	status, err := h.service.AutologonStatus(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, status)
}

// handleAccounts returns the local Windows account inventory.
func (h *HTTPHandler) handleAccounts(w http.ResponseWriter, r *http.Request) {
	accounts, err := h.service.LocalAccounts(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}
	if accounts == nil {
		accounts = []LocalAccount{}
	}

	h.writeJSON(r, w, accounts)
}

func (h *HTTPHandler) handleAccountGroups(w http.ResponseWriter, r *http.Request) {
	groups, err := h.service.LocalGroups(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}
	if groups == nil {
		groups = []LocalGroup{}
	}
	h.writeJSON(r, w, groups)
}

func (h *HTTPHandler) handleAccountGroupSetMember(w http.ResponseWriter, r *http.Request) {
	req := &AccountGroupMemberRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}
	if err := h.service.SetAccountGroupMember(r.Context(), req.Account, req.Group, req.Add, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	groups, err := h.service.LocalGroups(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}
	if groups == nil {
		groups = []LocalGroup{}
	}
	h.writeJSON(r, w, groups)
}

// handleAccountSetEnabled enables or disables one local Windows account.
func (h *HTTPHandler) handleAccountSetEnabled(w http.ResponseWriter, r *http.Request) {
	req := &AccountEnabledRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	if err := h.service.SetAccountEnabled(r.Context(), req.Name, req.Enabled, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	accounts, err := h.service.LocalAccounts(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, accounts)
}

// handleAccountSetPassword sets a new password of one local Windows account.
func (h *HTTPHandler) handleAccountSetPassword(w http.ResponseWriter, r *http.Request) {
	req := &AccountPasswordRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	if err := h.service.SetAccountPassword(r.Context(), req.Name, req.Password, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, map[string]bool{"ok": true})
}

// userBlockRequest is the request body of the user block endpoint.
type userBlockRequest struct {
	Blocked bool `json:"blocked"`
}

// handleUserBlock sets or clears the manual blocked flag of one controlled
// user.  Blocking locks active sessions immediately and keeps locking new
// ones on every monitor scan until the flag is cleared.
func (h *HTTPHandler) handleUserBlock(w http.ResponseWriter, r *http.Request) {
	req := &userBlockRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	err := h.service.SetUserBlocked(r.Context(), r.PathValue("id"), req.Blocked, h.actor(r))
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy().Users)
}

// handleFirewall returns the read-only Windows Firewall rules inventory.
func (h *HTTPHandler) handleFirewall(w http.ResponseWriter, r *http.Request) {
	forceRefresh := r.URL.Query().Get("refresh") == "1"
	inventory, err := h.service.FirewallInventory(r.Context(), forceRefresh)
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, inventory)
}

func (h *HTTPHandler) handleFirewallApply(w http.ResponseWriter, r *http.Request) {
	change := &FirewallRuleChange{}
	if err := decodeJSON(r, change); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}
	if err := h.service.ApplyFirewallRule(r.Context(), change, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, map[string]bool{"ok": true})
}

// powerSafetyRequest is the request body of the power safety latch endpoint.
type powerSafetyRequest struct {
	Disarmed bool `json:"disarmed"`
}

// handlePowerSafety toggles the manual power action safety latch.
func (h *HTTPHandler) handlePowerSafety(w http.ResponseWriter, r *http.Request) {
	req := &powerSafetyRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	h.service.SetPowerSafety(req.Disarmed, h.actor(r))
	h.writeJSON(r, w, map[string]bool{"disarmed": h.service.PowerSafetyDisarmed()})
}

// handlePowerAction executes or simulates a manual power action depending on
// the safety latch state.
func (h *HTTPHandler) handlePowerAction(w http.ResponseWriter, r *http.Request) {
	req := &PowerActionRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	result, err := h.service.ExecutePowerAction(r.Context(), req, h.actor(r))
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, result)
}

func (h *HTTPHandler) writeError(
	r *http.Request,
	w http.ResponseWriter,
	code int,
	err error,
) {
	aghhttp.ErrorAndLog(r.Context(), h.logger, r, w, code, "%s", err)
}

func (h *HTTPHandler) writeJSON(r *http.Request, w http.ResponseWriter, v any) {
	aghhttp.WriteJSONResponseOK(r.Context(), h.logger, w, r, v)
}

func decodeJSON(r *http.Request, v any) (err error) {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	err = dec.Decode(v)
	if err != nil {
		return fmt.Errorf("decoding json: %w", err)
	}

	return nil
}

func (h *HTTPHandler) handleStatus(w http.ResponseWriter, r *http.Request) {
	h.writeJSON(r, w, h.service.StatusCopy())
}

func (h *HTTPHandler) handleGetConfig(w http.ResponseWriter, r *http.Request) {
	h.writeJSON(r, w, h.service.ConfigCopy())
}

func (h *HTTPHandler) handlePutConfig(w http.ResponseWriter, r *http.Request) {
	conf := &Config{}
	if err := decodeJSON(r, conf); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	if err := h.service.UpdateConfig(r.Context(), conf, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.ConfigCopy())
}

func (h *HTTPHandler) handleUsers(w http.ResponseWriter, r *http.Request) {
	h.writeJSON(r, w, h.service.StatusCopy().Users)
}

func (h *HTTPHandler) handlePutUser(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	policy := &UserPolicy{}
	if err := decodeJSON(r, policy); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}
	if policy.ID == "" {
		policy.ID = id
	}
	if policy.ID != id {
		h.writeError(r, w, http.StatusBadRequest, fmt.Errorf("path id %q does not match body id %q", id, policy.ID))
		return
	}

	conf := h.service.ConfigCopy()
	updated := false
	for i := range conf.Users {
		if conf.Users[i].ID == id {
			conf.Users[i] = *policy
			updated = true
			break
		}
	}
	if !updated {
		conf.Users = append(conf.Users, *policy)
	}

	if err := h.service.UpdateConfig(r.Context(), conf, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy().Users)
}

func (h *HTTPHandler) handleResetCounter(w http.ResponseWriter, r *http.Request) {
	if err := h.service.ResetCounter(r.Context(), r.PathValue("id"), h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy().Users)
}

type timerRequest struct {
	UserID  string `json:"user_id"`
	Minutes int    `json:"minutes,omitempty"`
	Comment string `json:"comment,omitempty"`
}

func (h *HTTPHandler) handleTimerStart(w http.ResponseWriter, r *http.Request) {
	req := &timerRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}
	if req.UserID == "" {
		h.writeError(r, w, http.StatusBadRequest, fmt.Errorf("empty user_id"))
		return
	}

	if err := h.service.StartTimer(r.Context(), req.UserID, req.Minutes, req.Comment, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy())
}

func (h *HTTPHandler) handleTimerCancel(w http.ResponseWriter, r *http.Request) {
	req := &timerRequest{}
	if r.Body != nil && r.ContentLength != 0 {
		if err := decodeJSON(r, req); err != nil {
			h.writeError(r, w, http.StatusBadRequest, err)
			return
		}
	}

	if err := h.service.CancelTimer(r.Context(), req.UserID, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy())
}

func (h *HTTPHandler) handleTimerReset(w http.ResponseWriter, r *http.Request) {
	req := &timerRequest{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}
	if req.UserID == "" {
		h.writeError(r, w, http.StatusBadRequest, fmt.Errorf("empty user_id"))
		return
	}

	if err := h.service.ResetTimer(r.Context(), req.UserID, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy())
}

func (h *HTTPHandler) handleGetAppPolicies(w http.ResponseWriter, r *http.Request) {
	h.writeJSON(r, w, h.service.ConfigCopy().Applications)
}

func (h *HTTPHandler) handlePutAppPolicies(w http.ResponseWriter, r *http.Request) {
	var policies []ApplicationPolicy
	if err := decodeJSON(r, &policies); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	conf := h.service.ConfigCopy()
	conf.Applications = policies
	if err := h.service.UpdateConfig(r.Context(), conf, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, h.service.ConfigCopy().Applications)
}

func (h *HTTPHandler) handleInstalledApps(w http.ResponseWriter, r *http.Request) {
	applications, err := h.service.InstalledApplications(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusInternalServerError, err)
		return
	}

	h.writeJSON(r, w, applications)
}

func (h *HTTPHandler) handleRunningApps(w http.ResponseWriter, r *http.Request) {
	h.writeJSON(r, w, h.service.RunningProcesses())
}

func (h *HTTPHandler) handleApplicationUsage(w http.ResponseWriter, r *http.Request) {
	h.writeJSON(r, w, h.service.ApplicationUsage())
}

func (h *HTTPHandler) handleSessions(w http.ResponseWriter, r *http.Request) {
	sessions, err := h.service.ActiveSessions(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusInternalServerError, err)
		return
	}

	h.writeJSON(r, w, sessions)
}

func (h *HTTPHandler) handleNotificationSend(w http.ResponseWriter, r *http.Request) {
	req := &struct {
		SessionID uint32 `json:"session_id"`
		Text      string `json:"text"`
	}{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	if err := h.service.SendCustomNotification(r.Context(), req.SessionID, req.Text, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, map[string]any{"sent": 1})
}

func (h *HTTPHandler) handleNotificationTest(w http.ResponseWriter, r *http.Request) {
	sent, err := h.service.TestNotification(r.Context(), h.actor(r))
	if err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	h.writeJSON(r, w, map[string]any{"sent": sent})
}

func (h *HTTPHandler) handleNetwork(w http.ResponseWriter, r *http.Request) {
	inventory, err := h.service.NetworkSnapshot(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusInternalServerError, err)
		return
	}

	h.writeJSON(r, w, inventory)
}

func (h *HTTPHandler) handleNetworkApply(w http.ResponseWriter, r *http.Request) {
	req := &NetworkChange{}
	if err := decodeJSON(r, req); err != nil {
		h.writeError(r, w, http.StatusBadRequest, err)
		return
	}

	if err := h.service.ApplyNetworkChange(r.Context(), req, h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusUnprocessableEntity, err)
		return
	}

	inventory, err := h.service.NetworkSnapshot(r.Context())
	if err != nil {
		h.writeError(r, w, http.StatusInternalServerError, err)
		return
	}

	h.writeJSON(r, w, inventory)
}

func (h *HTTPHandler) handleAudit(w http.ResponseWriter, r *http.Request) {
	limit := 200
	if raw := r.URL.Query().Get("limit"); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v < 1 || v > 2000 {
			h.writeError(r, w, http.StatusBadRequest, fmt.Errorf("invalid limit %q", raw))
			return
		}
		limit = v
	}

	events, err := h.service.AuditEvents(limit)
	if err != nil {
		h.writeError(r, w, http.StatusInternalServerError, err)
		return
	}

	h.writeJSON(r, w, events)
}

func (h *HTTPHandler) handleWatchdogRepair(w http.ResponseWriter, r *http.Request) {
	if err := h.service.RepairTasks(r.Context(), h.actor(r)); err != nil {
		h.writeError(r, w, http.StatusInternalServerError, err)
		return
	}

	h.writeJSON(r, w, h.service.StatusCopy())
}
