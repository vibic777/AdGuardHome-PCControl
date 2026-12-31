package home

import (
	"context"
	"strings"
	"sync"

	"github.com/AdguardTeam/AdGuardHome/internal/aghuser"
	"github.com/AdguardTeam/AdGuardHome/internal/pccontrol"
)

func loadWindowsAuthConfigFile(path string) (conf pccontrol.WindowsAuthConfig, err error) {
	pcConf, err := pccontrol.LoadConfigFile(path)
	if err != nil {
		return pccontrol.WindowsAuthConfig{
			Enabled:       true,
			AdminOnly:     true,
			AllowFallback: false,
		}, err
	}

	return pcConf.WindowsAuth, nil
}

// windowsAuthDB is an aghuser.DB adapter which dynamically validates users
// against local Windows accounts. It keeps the underlying DB for optional
// legacy-password fallback, but does not expose synthetic Windows users in All,
// so they are never written back to AdGuardHome.yaml.
type windowsAuthDB struct {
	backend       aghuser.DB
	authenticator pccontrol.Authenticator
	conf          pccontrol.WindowsAuthConfig
	confFunc      func() pccontrol.WindowsAuthConfig

	mu  sync.Mutex
	ids map[string]aghuser.UserID
}

// newWindowsAuthDB returns a Windows-backed user DB adapter.
func newWindowsAuthDB(
	backend aghuser.DB,
	authenticator pccontrol.Authenticator,
	conf pccontrol.WindowsAuthConfig,
) (db *windowsAuthDB) {
	return &windowsAuthDB{
		backend:       backend,
		authenticator: authenticator,
		conf:          conf,
		ids:           map[string]aghuser.UserID{},
	}
}

// newDynamicWindowsAuthDB returns a Windows-backed user DB adapter which reads
// the current authentication configuration on every lookup.
func newDynamicWindowsAuthDB(
	backend aghuser.DB,
	authenticator pccontrol.Authenticator,
	confFunc func() pccontrol.WindowsAuthConfig,
) (db *windowsAuthDB) {
	return &windowsAuthDB{
		backend:       backend,
		authenticator: authenticator,
		confFunc:      confFunc,
		ids:           map[string]aghuser.UserID{},
	}
}

func (db *windowsAuthDB) currentConfig() (conf pccontrol.WindowsAuthConfig) {
	if db.confFunc != nil {
		return db.confFunc()
	}

	return db.conf
}

var _ aghuser.DB = (*windowsAuthDB)(nil)

func normalizeWindowsLogin(login aghuser.Login) (key string) {
	return strings.ToLower(strings.TrimSpace(string(login)))
}

// All implements aghuser.DB. Synthetic Windows users are intentionally not
// returned here. Besides avoiding config contamination, the middleware uses an
// explicit windowsAuthEnabled flag instead of inferring authentication need
// from this list.
func (db *windowsAuthDB) All(ctx context.Context) (users []*aghuser.User, err error) {
	return db.backend.All(ctx)
}

// ByLogin implements aghuser.DB.
func (db *windowsAuthDB) ByLogin(ctx context.Context, login aghuser.Login) (u *aghuser.User, err error) {
	key := normalizeWindowsLogin(login)
	if key == "" {
		return nil, nil
	}

	conf := db.currentConfig()
	if !conf.Enabled {
		if conf.LegacyEnabled {
			return db.backend.ByLogin(ctx, login)
		}

		return nil, nil
	}

	windowsAllowed := true
	if conf.AdminOnly {
		ok, adminErr := db.authenticator.IsAdmin(ctx, string(login))
		windowsAllowed = adminErr == nil && ok
	}

	legacy, err := db.backend.ByLogin(ctx, login)
	if err != nil {
		return nil, err
	}

	var fallback aghuser.Password
	if conf.LegacyEnabled && conf.AllowFallback && legacy != nil {
		fallback = legacy.Password
	}

	if !windowsAllowed && fallback == nil {
		if conf.LegacyEnabled && legacy != nil {
			return legacy, nil
		}

		// Non-administrator Windows accounts do not resolve as web users.
		// The only exception is a login that has a legacy rescue account:
		// its password still authenticates through the fallback below, while
		// the Windows password of a non-administrator stays rejected inside
		// windowsPassword.Authenticate.
		return nil, nil
	}

	db.mu.Lock()
	id, ok := db.ids[key]
	if !ok {
		id = aghuser.NewUserID()
		db.ids[key] = id
	}
	db.mu.Unlock()

	u = &aghuser.User{
		Login: login,
		ID:    id,
	}
	u.Password = &windowsPassword{
		username:      string(login),
		authenticator: db.authenticator,
		adminOnly:     conf.AdminOnly,
		confFunc:      db.confFunc,
		fallback:      fallback,
	}

	return u, nil
}

// ByUUID implements aghuser.DB.
func (db *windowsAuthDB) ByUUID(ctx context.Context, id aghuser.UserID) (u *aghuser.User, err error) {
	// Sessions are looked up by login in the current upstream storage format.
	// UUID lookup is only needed for legacy users.
	return db.backend.ByUUID(ctx, id)
}

// Create implements aghuser.DB.
func (db *windowsAuthDB) Create(ctx context.Context, u *aghuser.User) (err error) {
	return db.backend.Create(ctx, u)
}

// Update implements aghuser.DB.  Only legacy users stored in the backend can
// be updated; synthetic Windows-backed users are ephemeral.
func (db *windowsAuthDB) Update(ctx context.Context, u *aghuser.User) (err error) {
	return db.backend.Update(ctx, u)
}

// windowsPassword validates a password against Windows on every use. It never
// stores or returns the Windows password hash.
type windowsPassword struct {
	username      string
	authenticator pccontrol.Authenticator
	adminOnly     bool
	confFunc      func() pccontrol.WindowsAuthConfig
	fallback      aghuser.Password
}

var _ aghuser.Password = (*windowsPassword)(nil)

// adminOnlyNow returns the current AdminOnly setting.
func (p *windowsPassword) adminOnlyNow() (ok bool) {
	if p.confFunc != nil {
		return p.confFunc().AdminOnly
	}

	return p.adminOnly
}

// Authenticate implements aghuser.Password.
func (p *windowsPassword) Authenticate(ctx context.Context, password string) (ok bool) {
	account, err := p.authenticator.Authenticate(ctx, p.username, password)
	if err == nil {
		// A correct Windows password for a non-administrator must not fall
		// through to the legacy password database when AdminOnly is set.
		return !p.adminOnlyNow() || account.IsAdmin
	}

	if p.fallback != nil {
		return p.fallback.Authenticate(ctx, password)
	}

	return false
}

// Hash implements aghuser.Password. Windows-backed users have no bcrypt hash;
// only the optional legacy fallback hash can be serialized.
func (p *windowsPassword) Hash() (b []byte) {
	if p.fallback != nil {
		return p.fallback.Hash()
	}

	return nil
}
