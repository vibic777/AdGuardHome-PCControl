package pccontrol

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLoadConfigFileUTF8BOM(t *testing.T) {
	path := filepath.Join(t.TempDir(), "pccontrol.json")
	data := append([]byte{0xEF, 0xBB, 0xBF}, []byte(`{
		"enabled": true,
		"dry_run": true,
		"windows_auth": {"enabled": true, "admin_only": true},
		"users": [],
		"applications": []
	}`)...)
	require.NoError(t, os.WriteFile(path, data, 0o600))

	conf, err := LoadConfigFile(path)
	require.NoError(t, err)
	assert.True(t, conf.Enabled)
	assert.True(t, conf.DryRun)
	assert.True(t, conf.WindowsAuth.Enabled)
	assert.True(t, conf.WindowsAuth.LegacyEnabled, "older configs migrate with legacy web accounts enabled")
}
