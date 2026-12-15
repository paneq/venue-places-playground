// Command restate-virtual-objects-go serves the Venue virtual object over HTTP/2. Restate calls it once it is
// registered as a deployment: see `make register`.
package main

import (
	"context"
	"log/slog"
	"os"

	"github.com/restatedev/sdk-go/server"

	"github.com/paneq/venue-places-playground/restate-virtual-objects-go/internal/venueobject"
)

func main() {
	address := ":9080"
	if port := os.Getenv("PORT"); port != "" {
		address = ":" + port
	}
	slog.Info("serving the Venue virtual object", "address", address)
	if err := server.NewRestate().Bind(venueobject.Definition()).Start(context.Background(), address); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}
