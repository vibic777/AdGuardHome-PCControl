package home

import (
	"context"
	"encoding/json"
	"net/http"
	"unicode/utf8"

	"github.com/AdguardTeam/AdGuardHome/internal/aghhttp"
	"github.com/AdguardTeam/AdGuardHome/internal/aghuser"
	"golang.org/x/crypto/bcrypt"
)

// usersListEntry is the API representation of one legacy web user.  It never
// exposes the password hash.
type usersListEntry struct {
	// Name is the legacy user login.
	Name string `json:"name"`

	// WindowsBacked reports whether the login currently resolves to a
	// Windows-backed sign-in: the account exists locally and satisfies the
	// administrator restriction.  For such logins the Windows password is
	// checked first and the legacy password only acts as the fallback.
	WindowsBacked bool `json:"windows_backed"`

	// Effective reports whether the legacy password can actually sign in
	// under the current authentication configuration.  A legacy user that is
	// not Windows-backed is inert while Windows authentication is enabled,
	// because Windows-backed resolution hides it.
	Effective bool `json:"effective"`
}

// windowsAuthSettings is the PC Control Windows authentication state relevant
// to legacy user semantics.
type windowsAuthSettings struct {
	Enabled       bool `json:"enabled"`
	LegacyEnabled bool `json:"legacy_enabled"`
	AdminOnly     bool `json:"admin_only"`
	AllowFallback bool `json:"allow_fallback"`
}

// usersListResponse is the response of the GET /control/users/list endpoint.
type usersListResponse struct {
	Users       []usersListEntry    `json:"users"`
	WindowsAuth windowsAuthSettings `json:"windows_auth"`
}

// probeLegacyUser inspects how the login resolves in the current
// authentication pipeline.  web must not be nil.
func probeLegacyUser(
	ctx context.Context,
	web *webAPI,
	login aghuser.Login,
	allowFallback bool,
) (entry usersListEntry) {
	entry = usersListEntry{Name: string(login)}

	probed, err := web.auth.users.ByLogin(ctx, login)
	if err != nil || probed == nil {
		// Not resolvable at all: either not a local administrator under the
		// admin-only restriction or no such local account.  The legacy
		// password is inert in both cases.
		return entry
	}

	switch probed.Password.(type) {
	case *windowsPassword:
		entry.WindowsBacked = true
		entry.Effective = allowFallback
	default:
		// A plain legacy password surfaces only when Windows authentication
		// does not intercept the login.
		entry.Effective = true
	}

	return entry
}

// handleGetUsersList is the handler for the GET /control/users/list endpoint.
func (web *webAPI) handleGetUsersList(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	l := web.baseLogger

	waConf := windowsAuthSettings{Enabled: web.auth.isWindowsAuthEnabled()}
	if web.conf.pcControl != nil {
		conf := web.conf.pcControl.WindowsAuthConfig()
		waConf.AdminOnly = conf.AdminOnly
		waConf.LegacyEnabled = conf.LegacyEnabled
		waConf.AllowFallback = conf.AllowFallback
	}

	users, err := web.auth.users.All(ctx)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusInternalServerError, "listing users: %s", err)

		return
	}

	resp := &usersListResponse{
		Users:       []usersListEntry{},
		WindowsAuth: waConf,
	}
	for _, u := range users {
		resp.Users = append(resp.Users, probeLegacyUser(ctx, web, u.Login, waConf.AllowFallback))
	}

	aghhttp.WriteJSONResponseOK(ctx, l, w, r, resp)
}

// userPasswordUpdateRequest is the request body of the PUT
// /control/users/password endpoint.
type userPasswordUpdateRequest struct {
	Name        string `json:"name"`
	NewPassword string `json:"new_password"`
}

// handlePutUserPassword is the handler for the PUT /control/users/password
// endpoint.  It replaces the legacy password of an existing legacy user and
// persists the configuration.  Existing sessions are intentionally left
// intact, matching the behavior of the initial setup flow.
func (web *webAPI) handlePutUserPassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	l := web.baseLogger

	req := &userPasswordUpdateRequest{}
	err := json.NewDecoder(r.Body).Decode(req)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusBadRequest, "reading req: %s", err)

		return
	}

	if req.Name == "" {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusBadRequest, "empty user name")

		return
	}

	if utf8.RuneCountInString(req.NewPassword) < PasswordMinRunes {
		aghhttp.ErrorAndLog(
			ctx, l, r, w, http.StatusBadRequest,
			"password must be at least %d symbols long",
			PasswordMinRunes,
		)

		return
	}

	login, err := aghuser.NewLogin(req.Name)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusBadRequest, "%s", err)

		return
	}

	// All returns only real legacy users, so the lookup never resolves to a
	// synthetic Windows-backed account.
	users, err := web.auth.users.All(ctx)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusInternalServerError, "listing users: %s", err)

		return
	}

	var existing *aghuser.User
	for _, u := range users {
		if u.Login == login {
			existing = u

			break
		}
	}
	if existing == nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusNotFound, "no legacy user with login %q", req.Name)

		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusInternalServerError, "generating hash: %s", err)

		return
	}

	updated := &aghuser.User{
		Password: aghuser.NewDefaultPassword(string(hash)),
		Login:    existing.Login,
		ID:       existing.ID,
	}
	err = web.auth.users.Update(ctx, updated)
	if err != nil {
		aghhttp.ErrorAndLog(ctx, l, r, w, http.StatusInternalServerError, "updating user: %s", err)

		return
	}

	web.confModifier.Apply(ctx)

	l.InfoContext(ctx, "legacy user password updated", "login", req.Name)

	aghhttp.WriteJSONResponseOK(ctx, l, w, r, struct{}{})
}
