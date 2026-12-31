//go:build !windows

package pccontrol

import (
	"context"
	"fmt"
	"time"
)

type unsupportedPlatform struct{}

// NewPlatform returns an unsupported-platform implementation outside Windows.
func NewPlatform() (platform Platform) {
	return &unsupportedPlatform{}
}

func (p *unsupportedPlatform) BootTime(context.Context) (time.Time, error) {
	return time.Time{}, errUnsupportedPlatform()
}

func errUnsupportedPlatform() (err error) {
	return fmt.Errorf("pccontrol is supported only on Windows")
}

func (p *unsupportedPlatform) Sessions(context.Context) ([]Session, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) Shutdown(context.Context, int, string) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) CancelShutdown(context.Context) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) ExecutePowerAction(context.Context, *PowerActionRequest) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) LogoffSession(context.Context, uint32) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) SendSessionMessage(context.Context, uint32, string, string, bool) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) LockSession(context.Context, uint32) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) LocalAccounts(context.Context) ([]LocalAccount, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) LocalGroups(context.Context) ([]LocalGroup, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) SetLocalAccountEnabled(context.Context, string, bool) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) SetLocalGroupMember(context.Context, string, string, bool) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) SetLocalAccountPassword(context.Context, string, string) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) FirewallRules(context.Context) ([]FirewallRule, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) ApplyFirewallRule(context.Context, *FirewallRuleChange) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) Processes(context.Context) ([]ProcessInfo, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) InstalledApplications(context.Context) ([]InstalledApplication, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) TerminateProcess(context.Context, uint32) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) NetworkInventory(context.Context) (*NetworkInventory, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) ApplyNetworkChange(context.Context, *NetworkChange) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) EnsureTasks(context.Context, string, string) error {
	return errUnsupportedPlatform()
}

type unsupportedAuthenticator struct{}

// NewWindowsAuthenticator returns an unsupported authenticator outside Windows.
func NewWindowsAuthenticator() (auth Authenticator) {
	return &unsupportedAuthenticator{}
}

func (a *unsupportedAuthenticator) Authenticate(
	context.Context,
	string,
	string,
) (*WindowsAccount, error) {
	return nil, errUnsupportedPlatform()
}

// IsAdmin implements Authenticator.
func (a *unsupportedAuthenticator) IsAdmin(context.Context, string) (bool, error) {
	return false, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) AutologonStatus(context.Context) (*AutologonInfo, error) {
	return nil, errUnsupportedPlatform()
}

func (p *unsupportedPlatform) SetAutologon(context.Context, *AutologonConfig) error {
	return errUnsupportedPlatform()
}

func (p *unsupportedPlatform) SetAutologonEnabled(context.Context, bool) error {
	return errUnsupportedPlatform()
}
