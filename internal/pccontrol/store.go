package pccontrol

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Store persists PC Control configuration, runtime state, and audit events.
type Store struct {
	configPath string
	statePath  string
	auditPath  string

	mu sync.Mutex
}

// NewStore returns a store using the default PC Control data layout below
// workDir.
func NewStore(workDir string) (s *Store) {
	dir := filepath.Join(workDir, "data", "pccontrol")

	return &Store{
		configPath: filepath.Join(dir, "pccontrol.json"),
		statePath:  filepath.Join(dir, "pccontrol-state.json"),
		auditPath:  filepath.Join(dir, "pccontrol-audit.jsonl"),
	}
}

// NewStoreWithPaths returns a store with explicit paths. It is primarily
// useful in tests.
func NewStoreWithPaths(configPath, statePath, auditPath string) (s *Store) {
	return &Store{
		configPath: configPath,
		statePath:  statePath,
		auditPath:  auditPath,
	}
}

// ConfigPath returns the configuration path.
func (s *Store) ConfigPath() (path string) {
	return s.configPath
}

// LoadConfig loads and validates the configuration. Missing configuration is
// not an error; it means that PC Control remains disabled.
func (s *Store) LoadConfig() (conf *Config, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	return loadConfigFile(s.configPath)
}

// LoadConfigFile loads a PC Control configuration file. Missing files return
// the conservative default configuration.
func LoadConfigFile(path string) (conf *Config, err error) {
	return loadConfigFile(path)
}

func loadConfigFile(path string) (conf *Config, err error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return defaultConfig(), nil
	} else if err != nil {
		return nil, fmt.Errorf("reading pccontrol config: %w", err)
	}

	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})

	conf = &Config{}
	err = json.Unmarshal(data, conf)
	if err != nil {
		return nil, fmt.Errorf("parsing pccontrol config: %w", err)
	}
	// Configs created before the independent LegacyEnabled switch used legacy
	// accounts by default. Preserve that behavior during migration.
	var raw struct {
		WindowsAuth map[string]json.RawMessage `json:"windows_auth"`
	}
	if err = json.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("parsing pccontrol auth config: %w", err)
	}
	if _, ok := raw.WindowsAuth["legacy_enabled"]; !ok {
		conf.WindowsAuth.LegacyEnabled = true
	}

	conf = conf.normalized()
	err = conf.validate()
	if err != nil {
		return nil, fmt.Errorf("validating pccontrol config: %w", err)
	}

	return conf, nil
}

// SaveConfig validates and atomically saves the configuration.
func (s *Store) SaveConfig(conf *Config) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	conf = conf.normalized()
	err = conf.validate()
	if err != nil {
		return err
	}

	return writeJSONAtomic(s.configPath, conf)
}

// LoadState loads runtime state. Missing or invalid state is replaced by an
// empty state; invalid state is preserved in a .corrupt copy for inspection.
func (s *Store) LoadState() (state *State, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	data, err := os.ReadFile(s.statePath)
	if errors.Is(err, os.ErrNotExist) {
		return newEmptyState(), nil
	} else if err != nil {
		return nil, fmt.Errorf("reading pccontrol state: %w", err)
	}

	state = &State{}
	err = json.Unmarshal(data, state)
	if err != nil {
		corruptPath := s.statePath + ".corrupt"
		_ = os.WriteFile(corruptPath, data, 0o600)

		return newEmptyState(), nil
	}

	normalizeState(state)

	return state, nil
}

// SaveState atomically saves runtime state.
func (s *Store) SaveState(state *State) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	normalizeState(state)

	return writeJSONAtomic(s.statePath, state)
}

const (
	maxAuditBytes  = 1024 * 1024
	keepAuditBytes = 512 * 1024
)

// rotateAuditLocked caps the append-only audit log size by keeping the newest
// tail aligned to a line boundary. Store.mu must be held by the caller.
func (s *Store) rotateAuditLocked() (err error) {
	data, err := os.ReadFile(s.auditPath)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return fmt.Errorf("reading audit log before append: %w", err)
	}
	if len(data) <= maxAuditBytes {
		return nil
	}

	tail := data[len(data)-keepAuditBytes:]
	if idx := bytes.IndexByte(tail, '\n'); idx >= 0 && idx+1 < len(tail) {
		tail = tail[idx+1:]
	}

	tmp := s.auditPath + ".tmp"
	err = os.WriteFile(tmp, tail, 0o600)
	if err != nil {
		return fmt.Errorf("writing rotated audit log: %w", err)
	}
	err = os.Rename(tmp, s.auditPath)
	if err != nil {
		_ = os.Remove(tmp)

		return fmt.Errorf("replacing rotated audit log: %w", err)
	}

	return nil
}

// AppendAudit appends one audit event as a JSON line.
func (s *Store) AppendAudit(event AuditEvent) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if event.Time.IsZero() {
		event.Time = time.Now()
	}

	err = os.MkdirAll(filepath.Dir(s.auditPath), 0o700)
	if err != nil {
		return fmt.Errorf("creating audit dir: %w", err)
	}

	err = s.rotateAuditLocked()
	if err != nil {
		return err
	}

	f, err := os.OpenFile(s.auditPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return fmt.Errorf("opening audit log: %w", err)
	}
	defer func() { err = errors.Join(err, f.Close()) }()

	data, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("encoding audit event: %w", err)
	}

	_, err = f.Write(append(data, '\n'))
	if err != nil {
		return fmt.Errorf("writing audit event: %w", err)
	}

	return nil
}

// ReadAudit reads up to limit newest audit events. Invalid lines are skipped.
func (s *Store) ReadAudit(limit int) (events []AuditEvent, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	data, err := os.ReadFile(s.auditPath)
	if errors.Is(err, os.ErrNotExist) {
		return []AuditEvent{}, nil
	} else if err != nil {
		return nil, fmt.Errorf("reading audit log: %w", err)
	}

	lines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	if limit <= 0 {
		limit = 200
	}

	start := max(0, len(lines)-limit-1)
	for _, line := range lines[start:] {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}

		var event AuditEvent
		if json.Unmarshal([]byte(line), &event) == nil {
			events = append(events, event)
		}
	}

	return events, nil
}

// SaveNetworkBackup saves a pre-mutation network inventory snapshot and
// returns its path.
func (s *Store) SaveNetworkBackup(inventory *NetworkInventory) (path string, err error) {
	name := "network-backup-" + time.Now().UTC().Format("20060102T150405.000000000Z") + ".json"
	path = filepath.Join(filepath.Dir(s.statePath), name)

	err = writeJSONAtomic(path, inventory)
	if err != nil {
		return "", err
	}

	return path, nil
}

func newEmptyState() (state *State) {
	state = &State{}
	normalizeState(state)

	return state
}

func normalizeState(state *State) {
	if state.Users == nil {
		state.Users = map[string]*UserState{}
	}
	if state.ApplicationActivities == nil {
		state.ApplicationActivities = map[string]*ApplicationActivityState{}
	}
	if state.ApplicationUsage == nil {
		state.ApplicationUsage = map[string]*ApplicationUsageSummary{}
	}
	for _, u := range state.Users {
		if u.CountedSessions == nil {
			u.CountedSessions = map[string]time.Time{}
		}
		if u.AppUsage == nil {
			u.AppUsage = map[string]*AppUsageState{}
		}
		if u.ScheduleLoginQuotas == nil {
			u.ScheduleLoginQuotas = map[string]map[Period]*LoginQuotaState{}
		}
	}
}

func writeJSONAtomic(path string, v any) (err error) {
	err = os.MkdirAll(filepath.Dir(path), 0o700)
	if err != nil {
		return fmt.Errorf("creating state dir: %w", err)
	}

	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return fmt.Errorf("encoding json: %w", err)
	}
	data = append(data, '\n')

	tmp := path + ".tmp"
	err = os.WriteFile(tmp, data, 0o600)
	if err != nil {
		return fmt.Errorf("writing temporary json: %w", err)
	}

	err = os.Rename(tmp, path)
	if err != nil {
		_ = os.Remove(tmp)

		return fmt.Errorf("renaming json: %w", err)
	}

	return nil
}
