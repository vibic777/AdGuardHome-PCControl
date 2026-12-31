package home

import (
	"context"
	"log/slog"

	"github.com/AdguardTeam/AdGuardHome/internal/pccontrol"
	"github.com/AdguardTeam/golibs/logutil/slogutil"
)

// initPCControl initializes the optional PC Control module. Initialization
// errors are deliberately non-fatal for the DNS server: a broken optional
// module must not make the machine lose DNS.
func initPCControl(
	ctx context.Context,
	baseLogger *slog.Logger,
	workDir string,
) (service *pccontrol.Service) {
	logger := baseLogger.With(slogutil.KeyPrefix, "pccontrol")

	service = pccontrol.NewService(&pccontrol.ServiceConfig{
		Store:    pccontrol.NewStore(workDir),
		Platform: pccontrol.NewPlatform(),
		Logger:   logger,
	})

	err := service.Start(ctx)
	if err != nil {
		logger.ErrorContext(ctx, "failed to start pccontrol", slogutil.KeyError, err)

		return nil
	}

	return service
}
