package pccontrol

import (
	"context"
	"fmt"
	"strings"
	"time"
)

// Session is one Windows Terminal Services session.
type Session struct {
	ID       uint32 `json:"id"`
	Username string `json:"username"`
	Domain   string `json:"domain"`
	State    uint32 `json:"state"`
}

// Account returns the canonical DOMAIN\user representation.
func (s Session) Account() (account string) {
	if s.Domain == "" || s.Domain == "." {
		return s.Username
	}

	return s.Domain + "\\" + s.Username
}

// ProcessInfo is one observed process.
type ProcessInfo struct {
	PID       uint32    `json:"pid"`
	Name      string    `json:"name"`
	Path      string    `json:"path,omitempty"`
	SessionID uint32    `json:"session_id"`
	Account   string    `json:"account,omitempty"`
	StartedAt time.Time `json:"started_at,omitempty"`
}

// InstalledApplication is one installed or currently discoverable application
// suggested to the operator as an application-control rule target.
type InstalledApplication struct {
	Name      string `json:"name"`
	Version   string `json:"version,omitempty"`
	Publisher string `json:"publisher,omitempty"`
	ExePath   string `json:"exe_path,omitempty"`
	Match     string `json:"match,omitempty"`
	Source    string `json:"source"`
}

// NetworkInterface is the inventory of one network interface.
type NetworkInterface struct {
	Index       int      `json:"index"`
	Alias       string   `json:"alias"`
	Description string   `json:"description,omitempty"`
	Status      string   `json:"status,omitempty"`
	MAC         string   `json:"mac,omitempty"`
	DHCP        bool     `json:"dhcp"`
	IPv4        []string `json:"ipv4,omitempty"`
	IPv6        []string `json:"ipv6,omitempty"`
	DNS         []string `json:"dns,omitempty"`
	Gateways    []string `json:"gateways,omitempty"`
}

// NetworkInventory is the current network configuration snapshot.
type NetworkInventory struct {
	Interfaces []NetworkInterface `json:"interfaces"`
}

// NetworkChange is a requested network mutation. The Set* booleans distinguish
// omitted fields from intentionally empty values, such as resetting DNS to
// DHCP with an empty DNS list.
type NetworkChange struct {
	// InterfaceIndex is the target interface index.
	InterfaceIndex int `json:"interface_index"`

	// SetDNS enables replacement of interface DNS servers. An empty DNS list
	// resets DNS assignment back to DHCP/automatic.
	SetDNS bool     `json:"set_dns"`
	DNS    []string `json:"dns,omitempty"`

	// SetGateway enables replacement of the default IPv4 gateway. An empty
	// gateway removes interface default routes.
	SetGateway bool   `json:"set_gateway"`
	Gateway    string `json:"gateway,omitempty"`

	// SetIPv4 enables replacement of the complete interface IPv4 address set.
	// Each entry must use CIDR notation, for example "192.168.1.100/24".
	SetIPv4       bool     `json:"set_ipv4"`
	IPv4Addresses []string `json:"ipv4_addresses,omitempty"`

	// SetDHCP enables a change to IPv4 DHCP mode.
	SetDHCP bool `json:"set_dhcp"`

	// DHCPEnabled is the desired IPv4 DHCP state when SetDHCP is true.
	DHCPEnabled bool `json:"dhcp_enabled"`

	// ConfirmNetworkChange must be true before changing DHCP because it can
	// replace the current address and disconnect remote management.
	ConfirmNetworkChange bool `json:"confirm_network_change,omitempty"`

	// ConfirmIPChange must be true for IPv4 mutation when the configuration
	// requires explicit confirmation.
	ConfirmIPChange bool `json:"confirm_ip_change,omitempty"`
}

// AutologonInfo is the read-only view of the Windows automatic logon
// configuration.  The stored password is never returned — only the fact
// that one is configured.
type AutologonInfo struct {
	Enabled        bool   `json:"enabled"`
	Username       string `json:"username"`
	Domain         string `json:"domain,omitempty"`
	PasswordSet    bool   `json:"password_set"`
	ManagedUserID  string `json:"managed_user_id,omitempty"`
	OneShotPending bool   `json:"one_shot_pending,omitempty"`
	QuotaPaused    bool   `json:"quota_paused,omitempty"`
}

// AutologonConfig is the write model of the automatic logon configuration.
// Password is write-only: it is stored in the Winlogon registry key exactly
// like the standard Windows autologon does, and it is never read back.
type AutologonConfig struct {
	Enabled       bool   `json:"enabled"`
	Username      string `json:"username"`
	Password      string `json:"password,omitempty"`
	ManagedUserID string `json:"managed_user_id,omitempty"`
	OneShotAction string `json:"one_shot_action,omitempty"`
}

// Platform abstracts Windows operations so quota and policy logic can be
// tested without touching the host system.
type Platform interface {
	BootTime(ctx context.Context) (time.Time, error)
	Sessions(ctx context.Context) (sessions []Session, err error)
	AutologonStatus(ctx context.Context) (status *AutologonInfo, err error)
	SetAutologon(ctx context.Context, cfg *AutologonConfig) (err error)
	SetAutologonEnabled(ctx context.Context, enabled bool) (err error)
	Shutdown(ctx context.Context, seconds int, comment string) (err error)
	CancelShutdown(ctx context.Context) (err error)
	ExecutePowerAction(ctx context.Context, req *PowerActionRequest) (err error)
	LogoffSession(ctx context.Context, sessionID uint32) (err error)
	LockSession(ctx context.Context, sessionID uint32) (err error)

	// SendSessionMessage shows a message box inside the given Windows
	// session through WTSSendMessage.  The call is fire-and-forget: it
	// returns once the system accepted the message, without waiting for
	// the user to dismiss it.
	SendSessionMessage(ctx context.Context, sessionID uint32, title, message string, warning bool) (err error)
	LocalAccounts(ctx context.Context) (accounts []LocalAccount, err error)
	LocalGroups(ctx context.Context) (groups []LocalGroup, err error)
	SetLocalAccountEnabled(ctx context.Context, name string, enabled bool) (err error)
	SetLocalGroupMember(ctx context.Context, group, account string, add bool) (err error)
	SetLocalAccountPassword(ctx context.Context, name, password string) (err error)
	FirewallRules(ctx context.Context) (rules []FirewallRule, err error)
	ApplyFirewallRule(ctx context.Context, change *FirewallRuleChange) (err error)
	Processes(ctx context.Context) (processes []ProcessInfo, err error)
	InstalledApplications(ctx context.Context) (applications []InstalledApplication, err error)
	TerminateProcess(ctx context.Context, pid uint32) (err error)
	NetworkInventory(ctx context.Context) (inventory *NetworkInventory, err error)
	ApplyNetworkChange(ctx context.Context, change *NetworkChange) (err error)
	EnsureTasks(ctx context.Context, mainTaskName, watchdogTaskName string) (err error)
}

// FirewallRuleChange is a confirmed create, update, or delete request.
type FirewallRuleChange struct {
	Operation string       `json:"operation"`
	Rule      FirewallRule `json:"rule"`
	Confirmed bool         `json:"confirmed"`
}

// WindowsAccount is a successfully authenticated local Windows account.
type WindowsAccount struct {
	Username  string `json:"username"`
	Domain    string `json:"domain"`
	IsAdmin   bool   `json:"is_admin"`
	Canonical string `json:"canonical"`
}

// Authenticator validates credentials against the local Windows account
// database.
type Authenticator interface {
	Authenticate(ctx context.Context, username, password string) (account *WindowsAccount, err error)

	// IsAdmin reports whether username is currently a member of the local
	// Administrators group. It does not require the user's password and is used
	// to revalidate existing web sessions.
	IsAdmin(ctx context.Context, username string) (ok bool, err error)
}

// sameAccount reports whether policy matches account. Bare policy usernames
// match only the user part; DOMAIN\user policies match the full canonical
// representation. Matching is case-insensitive, as in Windows account names.
func sameAccount(policy, account string) (ok bool) {
	policy = normalizeAccount(policy)
	account = normalizeAccount(account)
	if policy == "" || account == "" {
		return false
	}

	if !strings.Contains(policy, "\\") {
		accountParts := strings.Split(account, "\\")
		return policy == accountParts[len(accountParts)-1]
	}

	return policy == account
}

// samePolicyAccount also allows an account picker to submit the bare local
// username when the saved policy uses COMPUTER\username.
func samePolicyAccount(policy, account string) (ok bool) {
	if sameAccount(policy, account) {
		return true
	}
	account = normalizeAccount(account)
	if strings.Contains(account, "\\") {
		return false
	}
	policy = normalizeAccount(policy)
	if i := strings.LastIndex(policy, "\\"); i >= 0 {
		policy = policy[i+1:]
	}

	return policy != "" && policy == account
}

func normalizeAccount(account string) (normalized string) {
	normalized = strings.ToLower(strings.TrimSpace(account))
	normalized = strings.TrimPrefix(normalized, ".\\")

	return normalized
}

func sessionKey(sessionID uint32) (key string) {
	return fmt.Sprintf("%08x", sessionID)
}

// RunWatchdogOnce performs one scheduled-task repair pass. It is used by the
// hidden --pccontrol-watchdog command-line mode of AdGuardHome.exe.
func RunWatchdogOnce(ctx context.Context, workDir string) (err error) {
	mainTaskName := DefaultMainTaskName
	watchdogTaskName := DefaultWatchdogTaskName

	conf, loadErr := LoadConfigFile(DefaultConfigPath(workDir))
	if loadErr == nil {
		conf = conf.normalized()
		mainTaskName = conf.Watchdog.MainTaskName
		watchdogTaskName = conf.Watchdog.WatchdogTaskName
	}

	return NewPlatform().EnsureTasks(ctx, mainTaskName, watchdogTaskName)
}
