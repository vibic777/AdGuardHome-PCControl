//go:build windows

package pccontrol

import (
	"context"
	"os"
	"os/user"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWindowsPlatformReadOnlyInventory(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping host inventory test in short mode")
	}

	platform := NewPlatform()
	ctx := context.Background()

	sessions, err := platform.Sessions(ctx)
	require.NoError(t, err)
	assert.NotEmpty(t, sessions)

	processes, err := platform.Processes(ctx)
	require.NoError(t, err)
	assert.NotEmpty(t, processes)

	var found bool
	for _, proc := range processes {
		if proc.Name != "" {
			found = true
		}
		if proc.PID == uint32(os.Getpid()) {
			assert.False(t, proc.StartedAt.IsZero(), "current process must expose creation time")
		}
	}
	assert.True(t, found, "expected at least one named process")
}

func TestRunPowerShellUTF8Output(t *testing.T) {
	output, err := runPowerShell(context.Background(), "'Проверка кириллицы'")
	require.NoError(t, err)
	assert.Equal(t, "Проверка кириллицы", strings.TrimSpace(string(output)))
	assert.NotContains(t, string(output), "\ufffd")
}

func TestWindowsNetworkInventoryReadOnly(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping host inventory test in short mode")
	}

	inventory, err := NewPlatform().NetworkInventory(context.Background())
	require.NoError(t, err)
	require.NotNil(t, inventory)
	assert.NotEmpty(t, inventory.Interfaces)
	for _, iface := range inventory.Interfaces {
		assert.NotContains(t, iface.Alias, "\ufffd")
		assert.NotContains(t, iface.Description, "\ufffd")
	}
}

func TestWindowsInstalledApplicationsReadOnly(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping host installed applications test in short mode")
	}

	applications, err := NewPlatform().InstalledApplications(context.Background())
	require.NoError(t, err)
	t.Logf("discovered %d installed applications", len(applications))
	for _, app := range applications {
		assert.NotEmpty(t, app.Name)
		assert.NotEmpty(t, app.Source)
		assert.NotContains(t, app.Name, "\ufffd")
	}
}

func TestWindowsCurrentUserAdminMembershipReadOnly(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping host account test in short mode")
	}

	current, err := user.Current()
	require.NoError(t, err)

	ok, err := NewWindowsAuthenticator().IsAdmin(context.Background(), current.Username)
	require.NoError(t, err)
	assert.True(t, ok, "test host user is expected to be a local administrator")
}

func TestPowerActionArguments(t *testing.T) {
	args, err := powerActionArguments(&PowerActionRequest{
		Action:         PowerActionShutdown,
		Force:          true,
		TimeoutSeconds: 65,
		Comment:        "timer expired",
	})
	require.NoError(t, err)
	assert.Equal(t, []string{"/s", "/t", "65", "/f", "/c", "timer expired"}, args)

	args, err = powerActionArguments(&PowerActionRequest{Action: PowerActionReboot})
	require.NoError(t, err)
	assert.Equal(t, []string{"/r", "/t", "0"}, args)

	args, err = powerActionArguments(&PowerActionRequest{Action: PowerActionRebootApps, TimeoutSeconds: 30})
	require.NoError(t, err)
	assert.Equal(t, []string{"/g", "/t", "30"}, args)

	args, err = powerActionArguments(&PowerActionRequest{Action: PowerActionRebootRecovery, TimeoutSeconds: 10})
	require.NoError(t, err)
	assert.Equal(t, []string{"/r", "/o", "/t", "10"}, args)

	args, err = powerActionArguments(&PowerActionRequest{
		Action:  PowerActionHibernate,
		Force:   true,
		Comment: "ignored for hibernate",
	})
	require.NoError(t, err)
	assert.Equal(t, []string{"/h"}, args, "force/comment must not reach hibernate")

	args, err = powerActionArguments(&PowerActionRequest{Action: PowerActionAbort, Force: true})
	require.NoError(t, err)
	assert.Equal(t, []string{"/a"}, args)

	args, err = powerActionArguments(&PowerActionRequest{
		Action:         PowerActionShutdown,
		TimeoutSeconds: -10,
	})
	require.NoError(t, err)
	assert.Equal(t, []string{"/s", "/t", "0"}, args, "negative timeout clamps to zero")

	_, err = powerActionArguments(&PowerActionRequest{Action: PowerActionLogoff})
	require.Error(t, err, "logoff must not map to shutdown.exe")

	_, err = powerActionArguments(&PowerActionRequest{Action: "bogus"})
	require.Error(t, err)
}

func TestWindowsAutologonWriteScriptExecutes(t *testing.T) {
	// Regression test: the autologon write script must actually execute.
	// piped through "powershell -Command -" and silently did nothing while
	// reporting success.  The exact production template is exercised against
	// a scratch key in HKCU so no host configuration is touched.
	const scratchKey = `HKCU:\Software\PccontrolAutologonTest`

	cleanup, err := runPowerShell(context.Background(), "Remove-Item -Path '"+scratchKey+`' -Recurse -ErrorAction SilentlyContinue
New-Item -Path '`+scratchKey+`' -Force | Out-Null
Write-Output 'ok'`)
	require.NoError(t, err)
	_ = cleanup
	defer func() {
		_, _ = runPowerShell(context.Background(), "Remove-Item -Path '"+scratchKey+"' -Recurse -ErrorAction SilentlyContinue")
	}()

	script := buildAutologonWriteScript(scratchKey, "1", "katya", "CHILDPC", "s3cret!")
	out, err := runPowerShell(context.Background(), script)
	require.NoError(t, err)
	assert.Contains(t, string(out), "ok")

	readBack, err := runPowerShell(context.Background(), `
$k = Get-ItemProperty -Path '`+scratchKey+`'
"$($k.AutoAdminLogon)|$($k.DefaultUserName)|$($k.DefaultDomainName)|$($k.DefaultPassword)"
`)
	require.NoError(t, err)
	assert.Equal(t, "1|katya|CHILDPC|s3cret!", strings.TrimSpace(string(readBack)))

	disable := buildAutologonWriteScript(scratchKey, "0", "", "", "")
	out, err = runPowerShell(context.Background(), disable)
	require.NoError(t, err)
	assert.Contains(t, string(out), "ok")

	readBack, err = runPowerShell(context.Background(), `
$k = Get-ItemProperty -Path '`+scratchKey+`'
"$($k.AutoAdminLogon)|$($null -ne $k.DefaultPassword)"
`)
	require.NoError(t, err)
	assert.Equal(t, "0|False", strings.TrimSpace(string(readBack)))
}
