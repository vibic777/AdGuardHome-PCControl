package home

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/AdguardTeam/AdGuardHome/internal/aghuser"
	"github.com/AdguardTeam/AdGuardHome/internal/pccontrol"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeWindowsAuthenticator struct {
	passwords map[string]string
	admins    map[string]bool
}

func (a *fakeWindowsAuthenticator) Authenticate(
	_ context.Context,
	username, password string,
) (account *pccontrol.WindowsAccount, err error) {
	if a.passwords[username] != password {
		return nil, fmt.Errorf("invalid credentials")
	}

	return &pccontrol.WindowsAccount{
		Username: username,
		IsAdmin:  a.admins[username],
	}, nil
}

func (a *fakeWindowsAuthenticator) IsAdmin(_ context.Context, username string) (bool, error) {
	_, exists := a.passwords[username]
	if !exists {
		return false, fmt.Errorf("unknown user")
	}

	return a.admins[username], nil
}

func testWindowsAuthDB(
	t *testing.T,
	authenticator *fakeWindowsAuthenticator,
	conf pccontrol.WindowsAuthConfig,
) (db aghuser.DB) {
	t.Helper()

	return newWindowsAuthDB(aghuser.NewDefaultDB(), authenticator, conf)
}

func TestWindowsAuthDBAdminOnly(t *testing.T) {
	ctx := context.Background()
	authenticator := &fakeWindowsAuthenticator{
		passwords: map[string]string{
			"admin": "admin-password",
			"child": "child-password",
		},
		admins: map[string]bool{
			"admin": true,
			"child": false,
		},
	}
	db := testWindowsAuthDB(t, authenticator, pccontrol.WindowsAuthConfig{
		Enabled:       true,
		AdminOnly:     true,
		AllowFallback: false,
	})

	admin, err := db.ByLogin(ctx, "admin")
	require.NoError(t, err)
	require.NotNil(t, admin)
	assert.True(t, admin.Password.Authenticate(ctx, "admin-password"))
	assert.False(t, admin.Password.Authenticate(ctx, "wrong"))

	child, err := db.ByLogin(ctx, "child")
	require.NoError(t, err)
	assert.Nil(t, child, "non-admin Windows users must not even resolve as web users")
}

func TestWindowsAuthDBNonAdminWhenAdminOnlyDisabled(t *testing.T) {
	ctx := context.Background()
	authenticator := &fakeWindowsAuthenticator{
		passwords: map[string]string{"child": "child-password"},
		admins:    map[string]bool{"child": false},
	}
	db := testWindowsAuthDB(t, authenticator, pccontrol.WindowsAuthConfig{
		Enabled:       true,
		AdminOnly:     false,
		AllowFallback: false,
	})

	child, err := db.ByLogin(ctx, "child")
	require.NoError(t, err)
	require.NotNil(t, child)
	assert.True(t, child.Password.Authenticate(ctx, "child-password"))
}

func TestWindowsPasswordDoesNotFallbackForValidNonAdmin(t *testing.T) {
	ctx := context.Background()
	authenticator := &fakeWindowsAuthenticator{
		passwords: map[string]string{"child": "child-password"},
		admins:    map[string]bool{"child": false},
	}

	fallback := aghuser.NewDefaultPassword("$2a$10$invalid")
	password := &windowsPassword{
		username:      "child",
		authenticator: authenticator,
		adminOnly:     true,
		fallback:      fallback,
	}

	assert.False(t, password.Authenticate(ctx, "child-password"))
}

func TestWindowsAuthMiddlewareRequiresAuthentication(t *testing.T) {
	mw := newAuthMiddlewareDefault(&authMiddlewareDefaultConfig{
		windowsAuthEnabled: true,
	})

	assert.True(t, mw.needsAuthentication(context.Background()))
}

func TestDynamicWindowsAuthDBConfigChanges(t *testing.T) {
	ctx := context.Background()
	authenticator := &fakeWindowsAuthenticator{
		passwords: map[string]string{"admin": "admin-password"},
		admins:    map[string]bool{"admin": true},
	}
	conf := pccontrol.WindowsAuthConfig{
		Enabled:       false,
		LegacyEnabled: true,
		AdminOnly:     true,
		AllowFallback: false,
	}
	db := newDynamicWindowsAuthDB(
		aghuser.NewDefaultDB(),
		authenticator,
		func() pccontrol.WindowsAuthConfig { return conf },
	)

	user, err := db.ByLogin(ctx, "admin")
	require.NoError(t, err)
	assert.Nil(t, user, "disabled Windows auth must use only the legacy database")

	conf.Enabled = true
	user, err = db.ByLogin(ctx, "admin")
	require.NoError(t, err)
	require.NotNil(t, user)
	assert.True(t, user.Password.Authenticate(ctx, "admin-password"))

	conf.AdminOnly = false
	user, err = db.ByLogin(ctx, "admin")
	require.NoError(t, err)
	require.NotNil(t, user)
	assert.True(t, user.Password.Authenticate(ctx, "admin-password"))
}

func TestLegacyAuthCanBeTurnedOffIndependently(t *testing.T) {
	ctx := context.Background()
	backend := aghuser.NewDefaultDB()
	require.NoError(t, backend.Create(ctx, &aghuser.User{
		Login:    "legacy",
		ID:       aghuser.NewUserID(),
		Password: aghuser.NewDefaultPassword("$2a$10$N32M1NM3LmWgodoy3HKgy.Eoa1Xnww7OLS/wmgYXvIcxZJ0kEZx4C"),
	}))
	db := newDynamicWindowsAuthDB(backend, &fakeWindowsAuthenticator{passwords: map[string]string{}}, func() pccontrol.WindowsAuthConfig {
		return pccontrol.WindowsAuthConfig{Enabled: false, LegacyEnabled: true}
	})

	user, err := db.ByLogin(ctx, "legacy")
	require.NoError(t, err)
	require.NotNil(t, user)

	conf := pccontrol.WindowsAuthConfig{Enabled: true, LegacyEnabled: false, AdminOnly: true}
	db.confFunc = func() pccontrol.WindowsAuthConfig { return conf }
	user, err = db.ByLogin(ctx, "legacy")
	require.NoError(t, err)
	assert.Nil(t, user, "legacy credentials are unavailable while only Windows auth is enabled")
}

func TestWindowsAuthMiddlewareDynamicEnablement(t *testing.T) {
	enabled := false
	mw := newAuthMiddlewareDefault(&authMiddlewareDefaultConfig{
		users:                  aghuser.NewDefaultDB(),
		windowsAuthEnabledFunc: func() bool { return enabled },
	})

	assert.False(t, mw.needsAuthentication(context.Background()))
	enabled = true
	assert.True(t, mw.needsAuthentication(context.Background()))
}

func TestLoadWindowsAuthConfigFileMalformedFailClosed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "pccontrol.json")
	require.NoError(t, os.WriteFile(path, []byte(`{"enabled": true,`), 0o600))

	conf, err := loadWindowsAuthConfigFile(path)
	require.Error(t, err)
	assert.True(t, conf.Enabled)
	assert.True(t, conf.AdminOnly)
	assert.False(t, conf.AllowFallback)
}

func TestLoadWindowsAuthConfigFileMissingUsesDefault(t *testing.T) {
	conf, err := loadWindowsAuthConfigFile(filepath.Join(t.TempDir(), "missing.json"))
	require.NoError(t, err)
	assert.False(t, conf.Enabled)
	assert.True(t, conf.AdminOnly)
	assert.False(t, conf.AllowFallback)
}

func TestWindowsAuthDBLegacyFallbackForNonWindowsLogin(t *testing.T) {
	ctx := context.Background()
	authenticator := &fakeWindowsAuthenticator{
		passwords: map[string]string{"admin": "admin-password"},
		admins:    map[string]bool{"admin": true},
	}

	backend := aghuser.NewDefaultDB()
	legacyHash := "$2a$10$N32M1NM3LmWgodoy3HKgy.Eoa1Xnww7OLS/wmgYXvIcxZJ0kEZx4C"
	err := backend.Create(ctx, &aghuser.User{
		Login:    "testadmin",
		ID:       aghuser.NewUserID(),
		Password: aghuser.NewDefaultPassword(legacyHash),
	})
	require.NoError(t, err)

	db := newWindowsAuthDB(backend, authenticator, pccontrol.WindowsAuthConfig{
		Enabled:       true,
		LegacyEnabled: true,
		AdminOnly:     true,
		AllowFallback: true,
	})

	// testadmin is not a Windows account at all: the legacy rescue password
	// must still authenticate, or the fallback is dead weight.
	user, err := db.ByLogin(ctx, "testadmin")
	require.NoError(t, err)
	require.NotNil(t, user, "legacy rescue account must resolve even when it is not a Windows admin")
	assert.True(t, user.Password.Authenticate(ctx, "testtest123"))
	assert.False(t, user.Password.Authenticate(ctx, "wrong-password"))
}

func TestWindowsAuthDBNoFallbackMeansNoResolution(t *testing.T) {
	ctx := context.Background()
	authenticator := &fakeWindowsAuthenticator{
		passwords: map[string]string{"admin": "admin-password"},
		admins:    map[string]bool{"admin": true},
	}

	backend := aghuser.NewDefaultDB()
	legacyHash := "$2a$10$N32M1NM3LmWgodoy3HKgy.Eoa1Xnww7OLS/wmgYXvIcxZJ0kEZx4C"
	err := backend.Create(ctx, &aghuser.User{
		Login:    "testadmin",
		ID:       aghuser.NewUserID(),
		Password: aghuser.NewDefaultPassword(legacyHash),
	})
	require.NoError(t, err)

	db := newWindowsAuthDB(backend, authenticator, pccontrol.WindowsAuthConfig{
		Enabled:       true,
		LegacyEnabled: false,
		AdminOnly:     true,
		AllowFallback: false,
	})

	user, err := db.ByLogin(ctx, "testadmin")
	require.NoError(t, err)
	assert.Nil(t, user, "without fallback a non-admin login must not resolve")
}

func TestWindowsAuthDBNonAdminWindowsPasswordStillRejectedWithFallback(t *testing.T) {
	ctx := context.Background()
	authenticator := &fakeWindowsAuthenticator{
		passwords: map[string]string{"child": "child-password"},
		admins:    map[string]bool{"child": false},
	}

	backend := aghuser.NewDefaultDB()
	legacyHash := "$2a$10$N32M1NM3LmWgodoy3HKgy.Eoa1Xnww7OLS/wmgYXvIcxZJ0kEZx4C"
	err := backend.Create(ctx, &aghuser.User{
		Login:    "child",
		ID:       aghuser.NewUserID(),
		Password: aghuser.NewDefaultPassword(legacyHash),
	})
	require.NoError(t, err)

	db := newWindowsAuthDB(backend, authenticator, pccontrol.WindowsAuthConfig{
		Enabled:       true,
		LegacyEnabled: true,
		AdminOnly:     true,
		AllowFallback: true,
	})

	user, err := db.ByLogin(ctx, "child")
	require.NoError(t, err)
	require.NotNil(t, user, "legacy rescue account resolves for a same-named non-admin Windows user")

	// The Windows password of the non-administrator stays rejected even
	// though the login now resolves for the legacy rescue path.
	assert.False(t, user.Password.Authenticate(ctx, "child-password"))
	assert.True(t, user.Password.Authenticate(ctx, "testtest123"))
}
