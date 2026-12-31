//go:build windows

package pccontrol

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	wtsInfoClassUserName   = 5
	wtsInfoClassDomainName = 7
)

var (
	wtsapi32DLL                    = syscall.NewLazyDLL("wtsapi32.dll")
	procWTSQuerySessionInformation = wtsapi32DLL.NewProc("WTSQuerySessionInformationW")
	procWTSSendMessage             = wtsapi32DLL.NewProc("WTSSendMessageW")
)

type windowsPlatform struct{}

var getTickCount64Proc = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetTickCount64")

// BootTime estimates the last Windows boot using the monotonic system tick.
func (p *windowsPlatform) BootTime(ctx context.Context) (time.Time, error) {
	if err := ctx.Err(); err != nil {
		return time.Time{}, err
	}
	ticks, _, callErr := getTickCount64Proc.Call()
	if ticks == 0 {
		return time.Time{}, fmt.Errorf("GetTickCount64 failed: %w", callErr)
	}
	return time.Now().Add(-time.Duration(ticks) * time.Millisecond), nil
}

// NewPlatform returns the Windows implementation of Platform.
func NewPlatform() (platform Platform) {
	return &windowsPlatform{}
}

func utf16PtrToString(ptr *uint16, byteCount uint32) (out string) {
	if ptr == nil || byteCount == 0 {
		return ""
	}

	maxLen := int(byteCount / 2)
	if maxLen <= 0 || maxLen > 32768 {
		maxLen = 32768
	}

	data := unsafe.Slice(ptr, maxLen)

	return windows.UTF16ToString(data)
}

func wtsSessionString(sessionID uint32, infoClass uint32) (out string, err error) {
	var buf *uint16
	var byteCount uint32

	r1, _, callErr := procWTSQuerySessionInformation.Call(
		0,
		uintptr(sessionID),
		uintptr(infoClass),
		uintptr(unsafe.Pointer(&buf)),
		uintptr(unsafe.Pointer(&byteCount)),
	)
	if r1 == 0 {
		if errno, ok := callErr.(syscall.Errno); ok && errno != 0 {
			return "", errno
		}

		return "", fmt.Errorf("WTSQuerySessionInformationW failed")
	}
	defer windows.WTSFreeMemory(uintptr(unsafe.Pointer(buf)))

	return utf16PtrToString(buf, byteCount), nil
}

// Sessions implements Platform.
func (p *windowsPlatform) Sessions(_ context.Context) (sessions []Session, err error) {
	var infos *windows.WTS_SESSION_INFO
	var count uint32

	err = windows.WTSEnumerateSessions(windows.Handle(0), 0, 1, &infos, &count)
	if err != nil {
		return nil, fmt.Errorf("enumerating WTS sessions: %w", err)
	}
	defer windows.WTSFreeMemory(uintptr(unsafe.Pointer(infos)))

	if count == 0 {
		return []Session{}, nil
	}

	for _, info := range unsafe.Slice(infos, int(count)) {
		username, _ := wtsSessionString(info.SessionID, wtsInfoClassUserName)
		domain, _ := wtsSessionString(info.SessionID, wtsInfoClassDomainName)
		sessions = append(sessions, Session{
			ID:       info.SessionID,
			Username: username,
			Domain:   domain,
			State:    info.State,
		})
	}

	return sessions, nil
}

func system32Binary(name string) (path string) {
	root := os.Getenv("SystemRoot")
	if root == "" {
		return name
	}

	candidate := filepath.Join(root, "System32", name)
	if _, err := os.Stat(candidate); err == nil {
		return candidate
	}

	return name
}

func runWindowsCommand(ctx context.Context, name string, args ...string) (err error) {
	cmd := exec.CommandContext(ctx, system32Binary(name), args...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		text := strings.TrimSpace(string(out))
		if text != "" {
			return fmt.Errorf("%s %s: %w: %s", name, strings.Join(args, " "), err, text)
		}

		return fmt.Errorf("%s %s: %w", name, strings.Join(args, " "), err)
	}

	return nil
}

// Shutdown implements Platform.
func (p *windowsPlatform) Shutdown(ctx context.Context, seconds int, comment string) (err error) {
	if seconds < 0 {
		seconds = 0
	}

	args := []string{"/s", "/t", strconv.Itoa(seconds)}
	comment = sanitizeShutdownComment(comment)
	if comment != "" {
		args = append(args, "/c", comment)
	}

	return runWindowsCommand(ctx, "shutdown.exe", args...)
}

// CancelShutdown implements Platform.
func (p *windowsPlatform) CancelShutdown(ctx context.Context) (err error) {
	return runWindowsCommand(ctx, "shutdown.exe", "/a")
}

// powerActionArguments maps a power action request to shutdown.exe arguments.
func powerActionArguments(req *PowerActionRequest) (args []string, err error) {
	timeout := req.TimeoutSeconds
	if timeout < 0 {
		timeout = 0
	}
	if timeout > maxPowerTimeoutSeconds {
		timeout = maxPowerTimeoutSeconds
	}

	switch req.Action {
	case PowerActionShutdown:
		args = []string{"/s", "/t", strconv.Itoa(timeout)}
	case PowerActionReboot:
		args = []string{"/r", "/t", strconv.Itoa(timeout)}
	case PowerActionRebootApps:
		args = []string{"/g", "/t", strconv.Itoa(timeout)}
	case PowerActionRebootRecovery:
		args = []string{"/r", "/o", "/t", strconv.Itoa(timeout)}
	case PowerActionHibernate:
		args = []string{"/h"}
	case PowerActionAbort:
		args = []string{"/a"}
	default:
		return nil, fmt.Errorf("unsupported power action %q", req.Action)
	}

	if req.Action == PowerActionHibernate || req.Action == PowerActionAbort {
		return args, nil
	}

	if req.Force {
		args = append(args, "/f")
	}

	comment := sanitizeShutdownComment(req.Comment)
	if comment != "" {
		args = append(args, "/c", comment)
	}

	return args, nil
}

// ExecutePowerAction implements Platform.  Logoff is intentionally not
// supported here: shutdown.exe /l only affects the caller's own session, so
// the service logs interactive sessions off through LogoffSession instead.
func (p *windowsPlatform) ExecutePowerAction(ctx context.Context, req *PowerActionRequest) (err error) {
	args, err := powerActionArguments(req)
	if err != nil {
		return err
	}

	return runWindowsCommand(ctx, "shutdown.exe", args...)
}

// LogoffSession implements Platform.
func (p *windowsPlatform) LogoffSession(ctx context.Context, sessionID uint32) (err error) {
	return runWindowsCommand(ctx, "logoff.exe", strconv.FormatUint(uint64(sessionID), 10))
}

// LockSession implements Platform.  Locking a workstation programmatically is
// only possible from inside the target session, so the service disconnects the
// session with tsdiscon instead: the console returns to the logon screen while
// all applications keep running and no progress is lost.
func (p *windowsPlatform) LockSession(ctx context.Context, sessionID uint32) (err error) {
	return runWindowsCommand(ctx, "tsdiscon.exe", strconv.FormatUint(uint64(sessionID), 10))
}

// Message box style constants for WTSSendMessageW.
const (
	mbOK              = 0x00000000
	mbIconInformation = 0x00000040
	mbIconWarning     = 0x00000030
	mbSetForeground   = 0x00010000
	mbTopmost         = 0x00040000
)

// SendSessionMessage implements Platform.  The message box is topmost and
// steals the foreground inside the target session, which makes it visible
// even above fullscreen games.  The call does not wait for dismissal.
func (p *windowsPlatform) SendSessionMessage(
	_ context.Context,
	sessionID uint32,
	title string,
	message string,
	warning bool,
) (err error) {
	titleUTF16 := utf16.Encode([]rune(title))
	messageUTF16 := utf16.Encode([]rune(message))

	titlePtr, err := windows.UTF16PtrFromString(title)
	if err != nil {
		return fmt.Errorf("encoding message title: %w", err)
	}
	messagePtr, err := windows.UTF16PtrFromString(message)
	if err != nil {
		return fmt.Errorf("encoding message text: %w", err)
	}

	style := uint32(mbOK | mbSetForeground | mbTopmost)
	if warning {
		style |= mbIconWarning
	} else {
		style |= mbIconInformation
	}

	var response uint32
	r1, _, callErr := procWTSSendMessage.Call(
		0,
		uintptr(sessionID),
		uintptr(unsafe.Pointer(titlePtr)),
		uintptr(len(titleUTF16)*2),
		uintptr(unsafe.Pointer(messagePtr)),
		uintptr(len(messageUTF16)*2),
		uintptr(style),
		0,
		uintptr(unsafe.Pointer(&response)),
		0,
	)
	if r1 == 0 {
		if errno, ok := callErr.(syscall.Errno); ok && errno != 0 {
			return fmt.Errorf("WTSSendMessageW: %w", errno)
		}

		return fmt.Errorf("WTSSendMessageW failed")
	}

	return nil
}

// firewallProtocolName decodes the numeric protocol values used by the
// Windows Firewall COM API.
func firewallProtocolName(protocol int) (out string) {
	switch protocol {
	case 1:
		return "ICMPv4"
	case 2:
		return "IGMP"
	case 6:
		return "TCP"
	case 17:
		return "UDP"
	case 41:
		return "IPv6"
	case 43:
		return "IPv6-Route"
	case 44:
		return "IPv6-Frag"
	case 58:
		return "ICMPv6"
	case 59:
		return "IPv6-NoNxt"
	case 60:
		return "IPv6-Opts"
	case 256:
		return ""
	default:
		return strconv.Itoa(protocol)
	}
}

// firewallProfilesName decodes the NET_FW_PROFILE_TYPE2 bitmask.
func firewallProfilesName(profiles int) (out string) {
	if profiles == 0x7FFFFFFF || profiles == 0 {
		return ""
	}

	var names []string
	if profiles&1 != 0 {
		names = append(names, "Domain")
	}
	if profiles&2 != 0 {
		names = append(names, "Private")
	}
	if profiles&4 != 0 {
		names = append(names, "Public")
	}

	return strings.Join(names, ",")
}

// firewallCOMRule mirrors the JSON shape produced by the firewall enumeration
// PowerShell script.
type firewallCOMRule struct {
	ID              string `json:"ID"`
	Name            string `json:"Name"`
	Grouping        string `json:"Grouping"`
	Description     string `json:"Description"`
	Direction       int    `json:"Direction"`
	Action          int    `json:"Action"`
	Enabled         bool   `json:"Enabled"`
	Profiles        string `json:"Profiles"`
	Protocol        int    `json:"Protocol"`
	LocalPorts      string `json:"LocalPorts"`
	RemotePorts     string `json:"RemotePorts"`
	LocalAddresses  string `json:"LocalAddresses"`
	RemoteAddresses string `json:"RemoteAddresses"`
	Program         string `json:"Program"`
}

// firewallEnumerationScript enumerates firewall rules through the
// NetSecurity cmdlets and prints the UTF-8 JSON as base64, avoiding
// console codepage corruption of localized rule names.
const firewallEnumerationScript = `$ErrorActionPreference = 'Stop'
$rules = @(Get-NetFirewallRule -PolicyStore ActiveStore | ForEach-Object {
  $rule = $_
  $port = Get-NetFirewallPortFilter -AssociatedNetFirewallRule $rule -ErrorAction SilentlyContinue
  $address = Get-NetFirewallAddressFilter -AssociatedNetFirewallRule $rule -ErrorAction SilentlyContinue
  $app = Get-NetFirewallApplicationFilter -AssociatedNetFirewallRule $rule -ErrorAction SilentlyContinue
  [PSCustomObject]@{
    ID              = [string]$rule.Name
    Name            = [string]$rule.DisplayName
    Grouping        = [string]$rule.Group
    Description     = [string]$rule.Description
    Direction       = if ([string]$rule.Direction -eq 'Inbound') { 1 } else { 2 }
    Action          = if ([string]$rule.Action -eq 'Allow') { 1 } else { 0 }
    Enabled         = ([string]$rule.Enabled -eq 'True')
    Profiles        = [string]$rule.Profile
    Protocol        = if ([string]$port.Protocol -eq 'Any') { 256 } else { try { [int]$port.Protocol } catch { 0 } }
    LocalPorts      = (@($port.LocalPort) -join ',')
    RemotePorts     = (@($port.RemotePort) -join ',')
    LocalAddresses  = (@($address.LocalAddress) -join ',')
    RemoteAddresses = (@($address.RemoteAddress) -join ',')
    Program         = [string]$app.Program
  }
})
if ($rules.Count -eq 0) {
	$json = '[]'
} else {
	$json = ConvertTo-Json -InputObject $rules -Compress -Depth 3
}
[Console]::OutputEncoding = [Text.Encoding]::ASCII
Write-Output ([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))`

// psQuoteSingle quotes s for embedding into a single-quoted PowerShell string.
func psQuoteSingle(s string) (out string) {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}

// LocalAccounts implements Platform.  Administrator membership is resolved
// through the well-known Administrators group SID, so the inventory does not
// depend on the system locale.
func (p *windowsPlatform) LocalAccounts(ctx context.Context) (accounts []LocalAccount, err error) {
	script := `
$admins = @{}
try {
    Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction Stop | ForEach-Object {
        $n = $_.Name
        if ($n -match '^[^\\]+\\(?<u>.+)$') { $admins[$Matches.u.ToLower()] = $true } else { $admins[$n.ToLower()] = $true }
    }
} catch {}
$users = Get-LocalUser | ForEach-Object {
    [ordered]@{
        name = $_.Name
        full_name = [string]$_.FullName
        enabled = [bool]$_.Enabled
        is_admin = $admins.ContainsKey($_.Name.ToLower())
    }
}
$users | ConvertTo-Json -Compress
`
	output, err := runPowerShell(ctx, script)
	if err != nil {
		return nil, err
	}

	trimmed := strings.TrimSpace(string(output))
	if trimmed == "" {
		return []LocalAccount{}, nil
	}

	// ConvertTo-Json emits a bare object for a single account.
	if strings.HasPrefix(trimmed, "{") {
		var one LocalAccount
		if err = json.Unmarshal([]byte(trimmed), &one); err != nil {
			return nil, fmt.Errorf("parse local account: %w", err)
		}

		return []LocalAccount{one}, nil
	}

	if err = json.Unmarshal([]byte(trimmed), &accounts); err != nil {
		return nil, fmt.Errorf("parse local accounts: %w", err)
	}

	return accounts, nil
}

// LocalGroups returns local groups and their members.  Member enumeration
// errors are retained per group so one orphaned SID does not hide the rest.
func (p *windowsPlatform) LocalGroups(ctx context.Context) (groups []LocalGroup, err error) {
	script := `
$groups = @(Get-LocalGroup -ErrorAction Stop | ForEach-Object {
    $group = $_
    $members = @()
    $membersError = ''
    try {
        $members = @(Get-LocalGroupMember -Group $group -ErrorAction Stop | ForEach-Object {
            [ordered]@{ name = [string]$_.Name; sid = [string]$_.SID }
        })
    } catch {
        $membersError = $_.Exception.Message
    }
    [ordered]@{
        name = [string]$group.Name
        sid = [string]$group.SID.Value
        description = [string]$group.Description
        members = $members
        members_error = $membersError
    }
})
ConvertTo-Json -InputObject $groups -Compress -Depth 4
`
	output, err := runPowerShell(ctx, script)
	if err != nil {
		return nil, fmt.Errorf("enumerating local groups: %w", err)
	}

	if err = json.Unmarshal(output, &groups); err != nil {
		return nil, fmt.Errorf("parsing local groups: %w", err)
	}
	if groups == nil {
		groups = []LocalGroup{}
	}

	return groups, nil
}

// SetLocalAccountEnabled implements Platform.
func (p *windowsPlatform) SetLocalAccountEnabled(ctx context.Context, name string, enabled bool) (err error) {
	cmd := "Disable-LocalUser"
	if enabled {
		cmd = "Enable-LocalUser"
	}

	script := cmd + " -Name " + psQuoteSingle(name) + " -ErrorAction Stop\nWrite-Output 'ok'"
	_, err = runPowerShell(ctx, script)

	return err
}

// SetLocalGroupMember adds or removes a local account from a local group.
func (p *windowsPlatform) SetLocalGroupMember(ctx context.Context, group, account string, add bool) (err error) {
	cmd := "Remove-LocalGroupMember"
	if add {
		cmd = "Add-LocalGroupMember"
	}
	script := "$group = Get-LocalGroup -Name " + psQuoteSingle(group) + " -ErrorAction Stop\n" +
		"$user = Get-LocalUser -Name " + psQuoteSingle(account) + " -ErrorAction Stop\n" +
		cmd + " -Group $group -Member $user -ErrorAction Stop\nWrite-Output 'ok'"
	_, err = runPowerShell(ctx, script)

	return err
}

// SetLocalAccountPassword implements Platform.  The password travels inside
// the base64-encoded script and is never written to any log.
func (p *windowsPlatform) SetLocalAccountPassword(ctx context.Context, name, password string) (err error) {
	script := "$sec = ConvertTo-SecureString " + psQuoteSingle(password) + " -AsPlainText -Force\n" +
		"Set-LocalUser -Name " + psQuoteSingle(name) + " -Password $sec -ErrorAction Stop\n" +
		"Write-Output 'ok'"
	_, err = runPowerShell(ctx, script)

	return err
}

// FirewallRules implements Platform.
func (p *windowsPlatform) FirewallRules(ctx context.Context) (rules []FirewallRule, err error) {
	cmd := exec.CommandContext(
		ctx,
		system32Binary("powershell.exe"),
		"-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", firewallEnumerationScript,
	)
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("enumerating firewall rules: %w", err)
	}

	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(out)))
	if err != nil {
		return nil, fmt.Errorf("decoding firewall rules payload: %w", err)
	}

	var comRules []firewallCOMRule
	err = json.Unmarshal(raw, &comRules)
	if err != nil {
		return nil, fmt.Errorf("parsing firewall rules payload: %w", err)
	}

	rules = make([]FirewallRule, 0, len(comRules))
	for _, r := range comRules {
		rule := FirewallRule{
			ID:              r.ID,
			Name:            r.Name,
			Grouping:        r.Grouping,
			Description:     r.Description,
			Enabled:         r.Enabled,
			Profiles:        r.Profiles,
			Protocol:        firewallProtocolName(r.Protocol),
			LocalPorts:      r.LocalPorts,
			RemotePorts:     r.RemotePorts,
			LocalAddresses:  r.LocalAddresses,
			RemoteAddresses: r.RemoteAddresses,
			Program:         r.Program,
		}
		switch r.Direction {
		case 1:
			rule.Direction = "in"
		case 2:
			rule.Direction = "out"
		}
		switch r.Action {
		case 0:
			rule.Action = "block"
		case 1:
			rule.Action = "allow"
		}
		if rule.Name == "" {
			continue
		}
		rules = append(rules, rule)
	}

	return rules, nil
}

// ApplyFirewallRule creates, updates, or removes a Windows Firewall rule.
// Request data is JSON encoded as base64 so it is never interpolated into
// PowerShell source.
func (p *windowsPlatform) ApplyFirewallRule(
	ctx context.Context,
	change *FirewallRuleChange,
) (err error) {
	payload, err := json.Marshal(change)
	if err != nil {
		return fmt.Errorf("encoding firewall rule change: %w", err)
	}
	encoded := base64.StdEncoding.EncodeToString(payload)
	script := fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
$json = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('%s'))
$req = $json | ConvertFrom-Json
$r = $req.rule
$profiles = @(([string]$r.profiles -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if ($profiles.Count -eq 0 -or $profiles -contains 'Any') { $profiles = @('Any') }
$direction = if ([string]$r.direction -eq 'in') { 'Inbound' } else { 'Outbound' }
$action = if ([string]$r.action -eq 'allow') { 'Allow' } else { 'Block' }
$protocol = [string]$r.protocol
if ($protocol -eq '') { $protocol = 'Any' }
$localPorts = @(([string]$r.local_ports -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$remotePorts = @(([string]$r.remote_ports -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$localAddresses = @(([string]$r.local_addresses -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$remoteAddresses = @(([string]$r.remote_addresses -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if ($localPorts.Count -eq 0) { $localPorts = @('Any') }
if ($remotePorts.Count -eq 0) { $remotePorts = @('Any') }
if ($localAddresses.Count -eq 0) { $localAddresses = @('Any') }
if ($remoteAddresses.Count -eq 0) { $remoteAddresses = @('Any') }

function Get-ExactLocalRule([string]$name) {
  $matches = @(Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction Stop | Where-Object { $_.Name -ceq $name })
  if ($matches.Count -ne 1) { throw "firewall rule id did not match exactly one active rule: $name" }
  $rule = $matches[0]
  if ([string]$rule.PolicyStoreSourceType -ne 'Local') { throw 'Group Policy firewall rules cannot be changed here' }
  return $rule
}

switch ([string]$req.operation) {
  'delete' {
    $existing = Get-ExactLocalRule ([string]$r.id)
    Remove-NetFirewallRule -InputObject $existing -ErrorAction Stop
  }
  'create' {
    $id = 'PCControl-' + [guid]::NewGuid().ToString('N')
    $params = @{
      Name = $id
      DisplayName = [string]$r.name
      Group = 'PC Control'
      Direction = $direction
      Action = $action
      Enabled = [bool]$r.enabled
      Profile = $profiles
      Protocol = $protocol
      LocalAddress = $localAddresses
      RemoteAddress = $remoteAddresses
      Description = [string]$r.description
      ErrorAction = 'Stop'
    }
    if ($protocol -in @('Any', 'TCP', 'UDP')) {
      $params.LocalPort = $localPorts
      $params.RemotePort = $remotePorts
    }
    if ([string]$r.program) { $params.Program = [string]$r.program }
    New-NetFirewallRule @params | Out-Null
  }
  'update' {
    $id = [string]$r.id
    $existing = Get-ExactLocalRule $id
    Set-NetFirewallRule -InputObject $existing -DisplayName ([string]$r.name) -Direction $direction -Action $action -Enabled ([bool]$r.enabled) -Profile $profiles -Description ([string]$r.description) -ErrorAction Stop | Out-Null
    $existing = Get-ExactLocalRule $id
    $applicationFilter = Get-NetFirewallApplicationFilter -AssociatedNetFirewallRule $existing -ErrorAction Stop
    Set-NetFirewallApplicationFilter -InputObject $applicationFilter -Program $(if ([string]$r.program) { [string]$r.program } else { 'Any' }) -ErrorAction Stop | Out-Null
    $portFilter = Get-NetFirewallPortFilter -AssociatedNetFirewallRule $existing -ErrorAction Stop
    if ($protocol -in @('Any', 'TCP', 'UDP')) {
      Set-NetFirewallPortFilter -InputObject $portFilter -Protocol $protocol -LocalPort $localPorts -RemotePort $remotePorts -ErrorAction Stop | Out-Null
    } else {
      Set-NetFirewallPortFilter -InputObject $portFilter -Protocol $protocol -ErrorAction Stop | Out-Null
    }
    $addressFilter = Get-NetFirewallAddressFilter -AssociatedNetFirewallRule $existing -ErrorAction Stop
    Set-NetFirewallAddressFilter -InputObject $addressFilter -LocalAddress $localAddresses -RemoteAddress $remoteAddresses -ErrorAction Stop | Out-Null
  }
  default { throw 'unsupported firewall operation' }
}
'ok'
`, encoded)

	output, err := runPowerShell(ctx, script)
	if err != nil {
		return fmt.Errorf("applying firewall rule change: %w", err)
	}
	if !strings.Contains(string(output), "ok") {
		return fmt.Errorf("applying firewall rule change: unexpected PowerShell output")
	}

	return nil
}

func processDetails(pid uint32) (path string, startedAt time.Time) {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return "", time.Time{}
	}
	defer func() { _ = windows.CloseHandle(h) }()

	buf := make([]uint16, windows.MAX_PATH*2)
	size := uint32(len(buf))
	if err = windows.QueryFullProcessImageName(h, 0, &buf[0], &size); err == nil && size != 0 {
		path = windows.UTF16ToString(buf[:size])
	}

	var creationTime, exitTime, kernelTime, userTime windows.Filetime
	if err = windows.GetProcessTimes(h, &creationTime, &exitTime, &kernelTime, &userTime); err == nil {
		startedAt = time.Unix(0, creationTime.Nanoseconds())
	}

	return path, startedAt
}

// Processes implements Platform.
func (p *windowsPlatform) Processes(_ context.Context) (processes []ProcessInfo, err error) {
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, fmt.Errorf("creating process snapshot: %w", err)
	}
	defer func() { _ = windows.CloseHandle(snapshot) }()

	entry := windows.ProcessEntry32{
		Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{})),
	}

	err = windows.Process32First(snapshot, &entry)
	if err != nil {
		return nil, fmt.Errorf("reading first process: %w", err)
	}

	for {
		var sessionID uint32
		if windows.ProcessIdToSessionId(entry.ProcessID, &sessionID) != nil {
			sessionID = 0
		}

		name := windows.UTF16ToString(entry.ExeFile[:])
		path, startedAt := processDetails(entry.ProcessID)
		processes = append(processes, ProcessInfo{
			PID:       entry.ProcessID,
			Name:      strings.ToLower(name),
			Path:      path,
			SessionID: sessionID,
			StartedAt: startedAt,
		})

		err = windows.Process32Next(snapshot, &entry)
		if err != nil {
			break
		}
	}

	return processes, nil
}

// TerminateProcess implements Platform.
func (p *windowsPlatform) TerminateProcess(_ context.Context, pid uint32) (err error) {
	if pid == 0 || pid == uint32(os.Getpid()) {
		return fmt.Errorf("refusing to terminate pid %d", pid)
	}

	h, err := windows.OpenProcess(windows.PROCESS_TERMINATE, false, pid)
	if err != nil {
		return fmt.Errorf("opening process %d: %w", pid, err)
	}
	defer func() { _ = windows.CloseHandle(h) }()

	err = windows.TerminateProcess(h, 1)
	if err != nil {
		return fmt.Errorf("terminating process %d: %w", pid, err)
	}

	return nil
}

// powerShellJSONPayload extracts a JSON payload from powershell.exe output. In
// some Windows PowerShell 5.1 configurations the output is polluted by a
// "#< CLIXML" prelude and a closing <Objs> progress stream even for local
// commands. The JSON document itself is still the balanced outer object/array
// between the first opening and the last closing brace.
func powerShellJSONPayload(output []byte) (payload []byte, err error) {
	text := strings.TrimSpace(string(output))
	startObj := strings.Index(text, "{")
	startArr := strings.Index(text, "[")
	start := -1
	if startObj >= 0 && (startArr < 0 || startObj < startArr) {
		start = startObj
	} else if startArr >= 0 {
		start = startArr
	}
	if start < 0 {
		return nil, fmt.Errorf("no JSON object start in powershell output")
	}

	payloadText := text[start:]
	if xmlIndex := strings.Index(payloadText, "<Objs"); xmlIndex >= 0 {
		payloadText = payloadText[:xmlIndex]
	}
	payloadText = strings.TrimSpace(payloadText)

	endObj := strings.LastIndex(payloadText, "}")
	endArr := strings.LastIndex(payloadText, "]")
	end := max(endObj, endArr)
	if end < 0 {
		return nil, fmt.Errorf("no JSON object end in powershell output")
	}

	return []byte(payloadText[:end+1]), nil
}

func psQuote(s string) (out string) {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}

func runPowerShell(ctx context.Context, script string) (output []byte, err error) {
	script = "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\n" + script
	encoded := base64.StdEncoding.EncodeToString(utf16le(script))
	cmd := exec.CommandContext(
		ctx,
		"powershell.exe",
		"-NoProfile",
		"-NonInteractive",
		"-ExecutionPolicy", "Bypass",
		"-EncodedCommand", encoded,
	)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err = cmd.Run()
	output = stdout.Bytes()
	if err != nil {
		return output, fmt.Errorf("powershell: %w: %s", err, strings.TrimSpace(stderr.String()))
	}

	return output, nil
}

func utf16le(s string) (out []byte) {
	u := utf16.Encode([]rune(s))
	out = make([]byte, 0, len(u)*2)
	for _, v := range u {
		out = append(out, byte(v), byte(v>>8))
	}

	return out
}

type networkInventoryJSON struct {
	Interfaces []NetworkInterface `json:"interfaces"`
}

// InstalledApplications implements Platform.
func (p *windowsPlatform) InstalledApplications(ctx context.Context) (applications []InstalledApplication, err error) {
	const script = `
$ErrorActionPreference = 'SilentlyContinue'
$items = New-Object System.Collections.Generic.List[object]
$seen = @{}
$badExePattern = '(?i)(unins|uninstall|setup|installer|updater|crash|reporter|maintenancetool|^(?:icon|settingsicon|arpproducticon|update)\.exe$)'

function Add-DiscoveredApplication {
    param(
        [string]$Name,
        [string]$Version,
        [string]$Publisher,
        [string]$ExePath,
        [string]$Source
    )

    $Name = [string]$Name
    if ([string]::IsNullOrWhiteSpace($Name)) { return }
    $Name = $Name.Trim()
    $ExePath = [string]$ExePath
    if (-not [string]::IsNullOrWhiteSpace($ExePath)) {
        $ExePath = [Environment]::ExpandEnvironmentVariables($ExePath.Trim().Trim('"'))
        if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) { $ExePath = '' }
    }

    $match = ''
    if (-not [string]::IsNullOrWhiteSpace($ExePath)) {
        $exeName = Split-Path -Path $ExePath -Leaf
        if ($exeName -notmatch $badExePattern) { $match = $exeName }
    }
    if ([string]::IsNullOrWhiteSpace($match)) { return }

    $key = if (-not [string]::IsNullOrWhiteSpace($ExePath)) { $ExePath.ToLowerInvariant() } else { ($Name + '|' + $match).ToLowerInvariant() }
    if ($seen.ContainsKey($key)) { return }
    $seen[$key] = $true

    $items.Add([pscustomobject]@{
        name = $Name
        version = [string]$Version
        publisher = [string]$Publisher
        exe_path = $ExePath
        match = $match
        source = $Source
    }) | Out-Null
}

function Get-ExeFromIcon([string]$IconPath) {
    if ([string]::IsNullOrWhiteSpace($IconPath)) { return '' }
    $IconPath = [Environment]::ExpandEnvironmentVariables($IconPath.Trim())
    if ($IconPath -match '([A-Za-z]:\\[^"<>|]+?\.exe)') {
        $candidate = $Matches[1].Trim().Trim('"')
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
    }
    return ''
}

function Find-ApplicationExecutable([string]$InstallLocation) {
    if ([string]::IsNullOrWhiteSpace($InstallLocation)) { return '' }
    $InstallLocation = [Environment]::ExpandEnvironmentVariables($InstallLocation.Trim().Trim('"'))
    if (-not (Test-Path -LiteralPath $InstallLocation -PathType Container)) { return '' }

    $files = @(Get-ChildItem -LiteralPath $InstallLocation -Filter '*.exe' -File -ErrorAction SilentlyContinue)
    foreach ($file in $files) {
        if ($file.BaseName -notmatch $badExePattern) { return $file.FullName }
    }
    return ''
}

$shell = New-Object -ComObject WScript.Shell
$shortcutRoots = @(
    (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs')
)
foreach ($root in $shortcutRoots) {
    if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
    foreach ($link in Get-ChildItem -LiteralPath $root -Recurse -Filter '*.lnk' -File -ErrorAction SilentlyContinue) {
        try {
            $shortcut = $shell.CreateShortcut($link.FullName)
            $target = [Environment]::ExpandEnvironmentVariables([string]$shortcut.TargetPath)
            if ([string]::IsNullOrWhiteSpace($target) -or ($target -notmatch '(?i)\.exe$')) { continue }
            if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { continue }
            Add-DiscoveredApplication -Name $link.BaseName -ExePath $target -Source 'start_menu'
        } catch {
        }
    }
}

$uninstallRoots = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
)
foreach ($root in $uninstallRoots) {
    if (-not (Test-Path $root)) { continue }
    foreach ($key in Get-ChildItem $root -ErrorAction SilentlyContinue) {
        $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
        if ($null -eq $entry -or [string]::IsNullOrWhiteSpace([string]$entry.DisplayName)) { continue }
        $exe = Get-ExeFromIcon ([string]$entry.DisplayIcon)
        if ([string]::IsNullOrWhiteSpace($exe)) {
            $exe = Find-ApplicationExecutable ([string]$entry.InstallLocation)
        }
        Add-DiscoveredApplication -Name ([string]$entry.DisplayName) -Version ([string]$entry.DisplayVersion) -Publisher ([string]$entry.Publisher) -ExePath $exe -Source 'registry'
    }
}

$result = @($items | Sort-Object -Property Name, ExePath)
[pscustomobject]@{ applications = $result } | ConvertTo-Json -Depth 5 -Compress
`

	output, err := runPowerShell(ctx, script)
	if err != nil {
		return nil, err
	}

	payloadBytes, err := powerShellJSONPayload(output)
	if err != nil {
		return nil, fmt.Errorf("extracting installed applications inventory json: %w", err)
	}

	var payload struct {
		Applications []InstalledApplication `json:"applications"`
	}
	if err = json.Unmarshal(payloadBytes, &payload); err != nil {
		return nil, fmt.Errorf("decoding installed applications inventory: %w", err)
	}

	return payload.Applications, nil
}

// NetworkInventory implements Platform.
func (p *windowsPlatform) NetworkInventory(ctx context.Context) (inventory *NetworkInventory, err error) {
	script := `
$ErrorActionPreference = 'SilentlyContinue'
$adapters = @(Get-NetAdapter)
$ipIfs = @(Get-NetIPInterface)
$addresses = @(Get-NetIPAddress)
$dnsRows = @(Get-DnsClientServerAddress)
$routes = @(Get-NetRoute | Where-Object { $_.DestinationPrefix -eq '0.0.0.0/0' })
$result = @()
foreach ($adapter in $adapters) {
  $idx = [int]$adapter.ifIndex
  $ip4 = @($addresses | Where-Object { $_.InterfaceIndex -eq $idx -and $_.AddressFamily -eq 'IPv4' } | ForEach-Object { "$($_.IPAddress)/$($_.PrefixLength)" })
  $ip6 = @($addresses | Where-Object { $_.InterfaceIndex -eq $idx -and $_.AddressFamily -eq 'IPv6' } | ForEach-Object { "$($_.IPAddress)/$($_.PrefixLength)" })
  $dns = @($dnsRows | Where-Object { $_.InterfaceIndex -eq $idx } | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ })
  $gw = @($routes | Where-Object { $_.InterfaceIndex -eq $idx -and $_.NextHop } | ForEach-Object { [string]$_.NextHop } | Sort-Object -Unique)
  $ipif = $ipIfs | Where-Object { $_.InterfaceIndex -eq $idx -and $_.AddressFamily -eq 'IPv4' } | Select-Object -First 1
  $dhcpEnabled = $false
  if ($null -ne $ipif) { $dhcpEnabled = ($ipif.Dhcp -eq 'Enabled') }
  $result += [pscustomobject]@{
    index = $idx
    alias = [string]$adapter.Name
    description = [string]$adapter.InterfaceDescription
    status = [string]$adapter.Status
    mac = [string]$adapter.MacAddress
    dhcp = $dhcpEnabled
    ipv4 = $ip4
    ipv6 = $ip6
    dns = $dns
    gateways = $gw
  }
}
[pscustomobject]@{ interfaces = $result } | ConvertTo-Json -Compress -Depth 6
`

	output, err := runPowerShell(ctx, script)
	if err != nil {
		return nil, err
	}

	payload, err := powerShellJSONPayload(output)
	if err != nil {
		return nil, fmt.Errorf("extracting network inventory json: %w", err)
	}

	var parsed networkInventoryJSON
	err = json.Unmarshal(payload, &parsed)
	if err != nil {
		return nil, fmt.Errorf("parsing network inventory: %w", err)
	}

	return &NetworkInventory{Interfaces: parsed.Interfaces}, nil
}

// ApplyNetworkChange implements Platform. The request is transported as
// base64-encoded JSON so interface data cannot be interpreted as PowerShell
// code.
func (p *windowsPlatform) ApplyNetworkChange(ctx context.Context, change *NetworkChange) (err error) {
	payload, err := json.Marshal(change)
	if err != nil {
		return fmt.Errorf("encoding network change: %w", err)
	}
	encodedPayload := base64.StdEncoding.EncodeToString(payload)

	script := fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
$json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('%s'))
$req = $json | ConvertFrom-Json
$idx = [int]$req.interface_index

try {
  if ($req.set_dhcp) {
    $dhcp = 'Disabled'
    if ($req.dhcp_enabled) { $dhcp = 'Enabled' }
    Set-NetIPInterface -InterfaceIndex $idx -AddressFamily IPv4 -Dhcp $dhcp -ErrorAction Stop
    if ($req.dhcp_enabled) {
      Set-DnsClientServerAddress -InterfaceIndex $idx -ResetServerAddresses -ErrorAction Stop
    }
  }

  if ($req.set_ipv4) {
    if (-not $req.confirm_ip_change) {
      throw 'IPv4 change requires confirm_ip_change'
    }
    $wanted = @($req.ipv4_addresses | ForEach-Object { [string]$_ })
    if ($wanted.Count -eq 0) { throw 'ipv4_addresses must not be empty' }
    $desired = @{}
    foreach ($address in $wanted) {
      $parts = $address -split '/'
      if ($parts.Count -ne 2) { throw 'ipv4_addresses entries must use CIDR notation' }
      $desired[($parts[0] + '/' + [int]$parts[1])] = @{ ip = $parts[0]; prefix = [int]$parts[1] }
    }
    $existing = @(Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -ErrorAction SilentlyContinue)
    foreach ($item in $existing) {
      $key = [string]$item.IPAddress + '/' + [int]$item.PrefixLength
      if (-not $desired.ContainsKey($key)) {
        $item | Remove-NetIPAddress -Confirm:$false -ErrorAction SilentlyContinue
      }
    }
    Set-NetIPInterface -InterfaceIndex $idx -AddressFamily IPv4 -Dhcp Disabled -ErrorAction Stop
    foreach ($key in $desired.Keys) {
      $item = $desired[$key]
      $already = @($existing | Where-Object { $_.IPAddress -eq $item.ip -and [int]$_.PrefixLength -eq $item.prefix }).Count -gt 0
      if (-not $already) {
        New-NetIPAddress -InterfaceIndex $idx -IPAddress $item.ip -PrefixLength $item.prefix -ErrorAction Stop | Out-Null
      }
    }
  }

  if ($req.set_gateway) {
    $routes = @(Get-NetRoute -InterfaceIndex $idx -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
    if ($routes.Count -gt 0) {
      $routes | Remove-NetRoute -Confirm:$false -ErrorAction Stop
    }
    $gateway = [string]$req.gateway
    if ($gateway -ne '') {
      New-NetRoute -InterfaceIndex $idx -DestinationPrefix '0.0.0.0/0' -NextHop $gateway -ErrorAction Stop | Out-Null
    }
  }

  if ($req.set_dns) {
    $servers = @()
    if ($null -ne $req.dns) {
      $servers = @($req.dns | ForEach-Object { [string]$_ } | Where-Object { $_ -ne '' })
    }
    if ($servers.Count -eq 0) {
      Set-DnsClientServerAddress -InterfaceIndex $idx -ResetServerAddresses -ErrorAction Stop
    } else {
      Set-DnsClientServerAddress -InterfaceIndex $idx -ServerAddresses $servers -ErrorAction Stop
    }
  }

  'ok'
} catch {
  Write-Error $_
  exit 1
}
`, encodedPayload)

	_, err = runPowerShell(ctx, script)
	if err != nil {
		return fmt.Errorf("applying network change: %w", err)
	}

	return nil
}

// EnsureTasks implements Platform.
func (p *windowsPlatform) EnsureTasks(ctx context.Context, mainTaskName, watchdogTaskName string) (err error) {
	exe, err := os.Executable()
	if err != nil {
		return fmt.Errorf("resolving executable: %w", err)
	}
	exe, err = filepath.Abs(exe)
	if err != nil {
		return fmt.Errorf("resolving absolute executable path: %w", err)
	}

	script := fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
$exe = %s
$mainName = %s
$watchdogName = %s
$userSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$principal = New-ScheduledTaskPrincipal -UserId $userSid -LogonType S4U -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -Hidden -MultipleInstances IgnoreNew

$mainAction = New-ScheduledTaskAction -Execute $exe -Argument '--no-check-update'
$bootTrigger = New-ScheduledTaskTrigger -AtStartup
$existingMain = Get-ScheduledTask -TaskName $mainName -ErrorAction SilentlyContinue
if ($null -eq $existingMain) {
  Register-ScheduledTask -TaskName $mainName -Action $mainAction -Trigger $bootTrigger -Principal $principal -Settings $settings -Force | Out-Null
} else {
  $existingMain.Actions = @($mainAction)
  $existingMain.Triggers = @($bootTrigger)
  $existingMain.Principal = $principal
  $existingMain.Settings = $settings
  $existingMain | Set-ScheduledTask | Out-Null
}

$watchdogAction = New-ScheduledTaskAction -Execute $exe -Argument '--pccontrol-watchdog'
$watchdogTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
$existingWatchdog = Get-ScheduledTask -TaskName $watchdogName -ErrorAction SilentlyContinue
if ($null -eq $existingWatchdog) {
  Register-ScheduledTask -TaskName $watchdogName -Action $watchdogAction -Trigger $watchdogTrigger -Principal $principal -Settings $settings -Force | Out-Null
} else {
  $existingWatchdog.Actions = @($watchdogAction)
  $existingWatchdog.Triggers = @($watchdogTrigger)
  $existingWatchdog.Principal = $principal
  $existingWatchdog.Settings = $settings
  $existingWatchdog | Set-ScheduledTask | Out-Null
}

$currentMain = Get-ScheduledTask -TaskName $mainName -ErrorAction SilentlyContinue
if ($null -ne $currentMain -and $currentMain.State -ne 'Running') {
  Start-ScheduledTask -TaskName $mainName
}

'ok'
`, psQuote(exe), psQuote(mainTaskName), psQuote(watchdogTaskName))

	_, err = runPowerShell(ctx, script)
	if err != nil {
		return fmt.Errorf("ensuring scheduled tasks: %w", err)
	}

	return nil
}

// autologonKey is the registry path of the Winlogon configuration.
const autologonKey = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon"

// autologonReadScript reads the automatic logon configuration.  The stored
// password is never read back — only its presence is reported.
const autologonReadScript = `
$k = Get-ItemProperty -Path '` + "PLACEHOLDER_KEY" + `' -ErrorAction Stop
$obj = [ordered]@{
  enabled = ([string]$k.AutoAdminLogon -eq '1')
  username = [string]$k.DefaultUserName
  domain = [string]$k.DefaultDomainName
  password_set = ($null -ne $k.DefaultPassword -and [string]$k.DefaultPassword.Length -gt 0)
}
$json = $obj | ConvertTo-Json -Compress
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
`

// AutologonStatus implements Platform.
func (p *windowsPlatform) AutologonStatus(ctx context.Context) (status *AutologonInfo, err error) {
	script := strings.Replace(autologonReadScript, "PLACEHOLDER_KEY", autologonKey, 1)
	out, err := runPowerShell(ctx, script)
	if err != nil {
		return nil, fmt.Errorf("reading autologon configuration: %w", err)
	}

	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(out)))
	if err != nil {
		return nil, fmt.Errorf("decoding autologon payload: %w", err)
	}

	status = &AutologonInfo{}
	if err := json.Unmarshal(raw, status); err != nil {
		return nil, fmt.Errorf("parsing autologon payload: %w", err)
	}

	return status, nil
}

// autologonWriteScript configures or disables automatic logon.  The values
// are base64-encoded UTF-8 inside the script, and the script itself travels
// as a base64-encoded -EncodedCommand, exactly like the local account
// password operations: the password never appears as plain text in any
// process command line or log.
const autologonWriteScript = `
$ErrorActionPreference = 'Stop'
function Decode([string]$s) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
$path = 'PLACEHOLDER_KEY'
if ('ENABLED_FLAG' -eq '1') {
  $user = Decode('B64USER')
  $domain = Decode('B64DOMAIN')
  $password = Decode('B64PASSWORD')
  Set-ItemProperty -Path $path -Name 'AutoAdminLogon' -Value '1' -Type String
  Set-ItemProperty -Path $path -Name 'DefaultUserName' -Value $user -Type String
  Set-ItemProperty -Path $path -Name 'DefaultDomainName' -Value $domain -Type String
  if ($password -ne '') { Set-ItemProperty -Path $path -Name 'DefaultPassword' -Value $password -Type String }
} else {
  Set-ItemProperty -Path $path -Name 'AutoAdminLogon' -Value '0' -Type String
  if ('KEEP_PASSWORD_FLAG' -eq '1') {
    $user = Decode('B64USER')
    $domain = Decode('B64DOMAIN')
    if ($user -ne '') { Set-ItemProperty -Path $path -Name 'DefaultUserName' -Value $user -Type String }
    if ($domain -ne '') { Set-ItemProperty -Path $path -Name 'DefaultDomainName' -Value $domain -Type String }
    $password = Decode('B64PASSWORD')
    if ($password -ne '') { Set-ItemProperty -Path $path -Name 'DefaultPassword' -Value $password -Type String }
  } else {
    Remove-ItemProperty -Path $path -Name 'DefaultPassword' -ErrorAction SilentlyContinue
  }
}
'ok'
`

// buildAutologonWriteScript renders the autologon write script for the given
// registry key.  Extracted so tests can exercise the exact template against
// a scratch key.
func buildAutologonWriteScript(key, enabled, user, domain, password string) (script string) {
	return buildAutologonWriteScriptWithKeep(key, enabled, user, domain, password, false)
}

func buildAutologonWriteScriptWithKeep(key, enabled, user, domain, password string, keepPassword bool) (script string) {
	keep := "0"
	if keepPassword {
		keep = "1"
	}
	replacer := strings.NewReplacer(
		"PLACEHOLDER_KEY", key,
		"ENABLED_FLAG", enabled,
		"KEEP_PASSWORD_FLAG", keep,
		"B64USER", base64.StdEncoding.EncodeToString([]byte(user)),
		"B64DOMAIN", base64.StdEncoding.EncodeToString([]byte(domain)),
		"B64PASSWORD", base64.StdEncoding.EncodeToString([]byte(password)),
	)

	return replacer.Replace(autologonWriteScript)
}

// SetAutologon implements Platform.
func (p *windowsPlatform) SetAutologon(ctx context.Context, cfg *AutologonConfig) (err error) {
	if cfg.ManagedUserID != "" {
		return p.setManagedAutologon(ctx, cfg)
	}
	user := cfg.Username
	domain := ""
	if i := strings.IndexAny(user, "\\/"); i >= 0 {
		domain = user[:i]
		user = user[i+1:]
	}
	if domain == "" {
		domain = os.Getenv("COMPUTERNAME")
	}

	enabled := "0"
	if cfg.Enabled {
		enabled = "1"
	}

	script := buildAutologonWriteScript(autologonKey, enabled, user, domain, cfg.Password)
	out, err := runPowerShell(ctx, script)
	if err != nil {
		return fmt.Errorf("writing autologon configuration: %w", err)
	}
	if !strings.Contains(string(out), "ok") {
		return fmt.Errorf("writing autologon configuration: unexpected output %q", strings.TrimSpace(string(out)))
	}

	// Verify the Winlogon values without ever reading or returning the password.
	status, err := p.AutologonStatus(ctx)
	if err != nil {
		return fmt.Errorf("verifying autologon configuration: %w", err)
	}
	if cfg.Enabled {
		if !status.Enabled || !status.PasswordSet || !strings.EqualFold(status.Username, user) ||
			!strings.EqualFold(status.Domain, domain) {
			return fmt.Errorf("verifying autologon configuration: Winlogon values do not match the requested account")
		}
	} else if status.Enabled || status.PasswordSet {
		return fmt.Errorf("verifying autologon configuration: automatic logon remains enabled")
	}

	return nil
}

func (p *windowsPlatform) setManagedAutologon(ctx context.Context, cfg *AutologonConfig) (err error) {
	status, err := p.AutologonStatus(ctx)
	if err != nil {
		return err
	}
	user := cfg.Username
	domain := ""
	if i := strings.IndexAny(user, "\\/"); i >= 0 {
		domain = user[:i]
		user = user[i+1:]
	}
	if domain == "" {
		domain = os.Getenv("COMPUTERNAME")
	}
	if cfg.Password == "" && (!status.PasswordSet || !strings.EqualFold(status.Username, user) || !strings.EqualFold(status.Domain, domain)) {
		return fmt.Errorf("managed automatic logon needs a password for the selected account")
	}
	enabled := "0"
	if cfg.Enabled {
		enabled = "1"
	}
	script := buildAutologonWriteScriptWithKeep(autologonKey, enabled, user, domain, cfg.Password, true)
	out, err := runPowerShell(ctx, script)
	if err != nil {
		return fmt.Errorf("writing managed autologon configuration: %w", err)
	}
	if !strings.Contains(string(out), "ok") {
		return fmt.Errorf("writing managed autologon configuration: unexpected output %q", strings.TrimSpace(string(out)))
	}
	status, err = p.AutologonStatus(ctx)
	if err != nil {
		return err
	}
	if status.Enabled != cfg.Enabled || !status.PasswordSet || !strings.EqualFold(status.Username, user) || !strings.EqualFold(status.Domain, domain) {
		return fmt.Errorf("verifying managed autologon configuration: Winlogon values do not match the selected account")
	}
	return nil
}

// SetAutologonEnabled changes only AutoAdminLogon and preserves the stored
// password so quota management can turn automatic logon back on later.
func (p *windowsPlatform) SetAutologonEnabled(ctx context.Context, enabled bool) (err error) {
	status, err := p.AutologonStatus(ctx)
	if err != nil {
		return err
	}
	if enabled && (!status.PasswordSet || strings.TrimSpace(status.Username) == "") {
		return fmt.Errorf("automatic logon cannot be enabled without a stored account password")
	}
	flag := "0"
	if enabled {
		flag = "1"
	}
	script := "$ErrorActionPreference='Stop'; Set-ItemProperty -Path '" + autologonKey + "' -Name 'AutoAdminLogon' -Value '" + flag + "' -Type String; 'ok'"
	out, err := runPowerShell(ctx, script)
	if err != nil {
		return fmt.Errorf("updating AutoAdminLogon registry flag: %w", err)
	}
	if !strings.Contains(string(out), "ok") {
		return fmt.Errorf("updating AutoAdminLogon registry flag: unexpected output")
	}
	status, err = p.AutologonStatus(ctx)
	if err != nil {
		return err
	}
	if status.Enabled != enabled {
		return fmt.Errorf("verifying AutoAdminLogon registry flag failed")
	}
	return nil
}
