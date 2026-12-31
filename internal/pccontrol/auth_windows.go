//go:build windows

package pccontrol

import (
	"context"
	"fmt"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	logon32LogonInteractive = 2
	logon32ProviderDefault  = 0
)

var (
	advapi32DLL   = syscall.NewLazyDLL("advapi32.dll")
	netapi32DLL   = syscall.NewLazyDLL("netapi32.dll")
	procLogonUser = advapi32DLL.NewProc("LogonUserW")

	procNetLocalGroupGetMembers = netapi32DLL.NewProc("NetLocalGroupGetMembers")
)

type windowsAuthenticator struct{}

// NewWindowsAuthenticator returns the Windows implementation of Authenticator.
func NewWindowsAuthenticator() (auth Authenticator) {
	return &windowsAuthenticator{}
}

func utf16String(s string) (out []uint16, err error) {
	out, err = windows.UTF16FromString(s)
	if err != nil {
		return nil, err
	}

	return out, nil
}

func zeroUTF16(s []uint16) {
	for i := range s {
		s[i] = 0
	}
}

func splitWindowsUsername(username string) (domain, user string, err error) {
	username = strings.TrimSpace(username)
	if username == "" {
		return "", "", fmt.Errorf("empty username")
	}

	username = strings.TrimPrefix(username, ".\\")
	if strings.Contains(username, "@") && !strings.Contains(username, "\\") {
		return "", username, nil
	}

	if idx := strings.Index(username, "\\"); idx >= 0 {
		domain = strings.TrimSpace(username[:idx])
		user = strings.TrimSpace(username[idx+1:])
	} else {
		user = username
	}

	if user == "" {
		return "", "", fmt.Errorf("empty user part")
	}

	if domain == "" || domain == "." {
		domain, err = windows.ComputerName()
		if err != nil {
			return "", "", fmt.Errorf("getting computer name: %w", err)
		}
	}

	return domain, user, nil
}

// Authenticate implements Authenticator.
func (a *windowsAuthenticator) Authenticate(
	ctx context.Context,
	username string,
	password string,
) (account *WindowsAccount, err error) {
	domain, user, err := splitWindowsUsername(username)
	if err != nil {
		return nil, err
	}

	user16, err := utf16String(user)
	if err != nil {
		return nil, err
	}
	defer zeroUTF16(user16)

	var domain16 []uint16
	if domain != "" {
		domain16, err = utf16String(domain)
		if err != nil {
			return nil, err
		}
		defer zeroUTF16(domain16)
	}

	password16, err := utf16String(password)
	if err != nil {
		return nil, err
	}
	defer zeroUTF16(password16)

	var domainPtr *uint16
	if len(domain16) != 0 {
		domainPtr = &domain16[0]
	}

	var tokenHandle windows.Handle
	r1, _, callErr := procLogonUser.Call(
		uintptr(unsafe.Pointer(&user16[0])),
		uintptr(unsafe.Pointer(domainPtr)),
		uintptr(unsafe.Pointer(&password16[0])),
		uintptr(logon32LogonInteractive),
		uintptr(logon32ProviderDefault),
		uintptr(unsafe.Pointer(&tokenHandle)),
	)
	if r1 == 0 {
		if errno, ok := callErr.(syscall.Errno); ok && errno != 0 {
			return nil, errno
		}

		return nil, fmt.Errorf("LogonUserW failed")
	}

	token := windows.Token(tokenHandle)
	defer func() { _ = token.Close() }()

	// Group membership must not be determined through this token: for
	// administrator accounts LogonUserW returns a UAC-filtered token, in
	// which the Administrators group SID is present but not enabled.
	// CheckTokenMembership reports false for genuine administrators in that
	// case.  Enumerate the local group instead, like IsAdmin does.
	lookupName := user
	if domain != "" {
		lookupName = domain + `\` + user
	}

	isAdmin, err := a.IsAdmin(ctx, lookupName)
	if err != nil {
		return nil, fmt.Errorf("checking administrators membership: %w", err)
	}

	canonical := strings.ToLower(domain + "\\" + user)

	return &WindowsAccount{
		Username:  user,
		Domain:    domain,
		IsAdmin:   isAdmin,
		Canonical: canonical,
	}, nil
}

type localGroupMembersInfo0 struct {
	SID *windows.SID
}

func localAdministratorsGroupName() (name string, err error) {
	adminSID, err := windows.CreateWellKnownSid(windows.WinBuiltinAdministratorsSid)
	if err != nil {
		return "", fmt.Errorf("creating administrators sid: %w", err)
	}

	account, _, _, err := adminSID.LookupAccount("")
	if err != nil {
		return "", fmt.Errorf("looking up administrators group name: %w", err)
	}

	return account, nil
}

// IsAdmin implements Authenticator. It enumerates direct members of the local
// Administrators group. This intentionally covers local Windows users, which
// is the threat model of PC Control.
func (a *windowsAuthenticator) IsAdmin(
	_ context.Context,
	username string,
) (ok bool, err error) {
	username = strings.TrimSpace(username)
	if username == "" {
		return false, fmt.Errorf("empty username")
	}
	username = strings.TrimPrefix(username, ".\\")

	userSID, _, _, err := windows.LookupSID("", username)
	if err != nil {
		return false, fmt.Errorf("looking up account sid: %w", err)
	}

	groupName, err := localAdministratorsGroupName()
	if err != nil {
		return false, err
	}

	group16, err := windows.UTF16PtrFromString(groupName)
	if err != nil {
		return false, err
	}

	var buf *byte
	var entriesRead uint32
	var totalEntries uint32
	var resumeHandle uintptr

	r1, _, _ := procNetLocalGroupGetMembers.Call(
		0,
		uintptr(unsafe.Pointer(group16)),
		0,
		uintptr(unsafe.Pointer(&buf)),
		uintptr(0xFFFFFFFF),
		uintptr(unsafe.Pointer(&entriesRead)),
		uintptr(unsafe.Pointer(&totalEntries)),
		resumeHandle,
	)
	if r1 != 0 {
		return false, fmt.Errorf("NetLocalGroupGetMembersW: %w", syscall.Errno(r1))
	}
	if buf == nil {
		return false, nil
	}
	defer func() { _ = windows.NetApiBufferFree(buf) }()

	members := unsafe.Slice(
		(*localGroupMembersInfo0)(unsafe.Pointer(buf)),
		int(entriesRead),
	)
	for _, member := range members {
		if member.SID != nil && windows.EqualSid(member.SID, userSID) {
			return true, nil
		}
	}

	return false, nil
}
