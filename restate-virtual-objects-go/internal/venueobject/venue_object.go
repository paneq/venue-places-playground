// Package venueobject exposes the venue aggregate as the Restate virtual object "Venue", keyed by venue id.
//
// Restate runs at most one exclusive handler (initialize, book, cancel) per key at a time and queues the
// rest, so commands on one venue never interleave: two people can never take the same seat. getState is
// a shared handler: it runs concurrently with commands and only reads.
//
// Restate's ingress exposes the handlers as POST /Venue/{venueId}/{handler}; getState also accepts GET.
package venueobject

import (
	"errors"

	restate "github.com/restatedev/sdk-go"

	"github.com/paneq/venue-places-playground/restate-virtual-objects-go/internal/domain"
)

const ServiceName = "Venue"

func Definition() restate.ServiceDefinition {
	return restate.NewObject(ServiceName).
		Handler("initialize", restate.NewObjectHandler(initialize)).
		Handler("book", restate.NewObjectHandler(book)).
		Handler("cancel", restate.NewObjectHandler(cancel)).
		Handler("getState", restate.NewObjectSharedHandler(getState))
}

func initialize(ctx restate.ObjectContext, request LayoutRequest) (VenueView, error) {
	existing, err := loadVenue(ctx)
	if err != nil {
		return VenueView{}, terminal(err)
	}
	venue, changed, err := domain.Initialize(existing, restate.Key(ctx), request.toDomain())
	if err != nil {
		return VenueView{}, terminal(err)
	}
	if changed {
		saveLayout(ctx, venue.Layout())
	}
	return venueView(venue), nil
}

func book(ctx restate.ObjectContext, request BookRequest) (BookingView, error) {
	venue, err := requireVenue(ctx)
	if err != nil {
		return BookingView{}, err
	}
	outcome, err := venue.Book(request.toDomain())
	if err != nil {
		return BookingView{}, terminal(err)
	}
	if outcome.Changed {
		saveBookings(ctx, venue.Bookings())
	}
	return bookingView(outcome.Booking), nil
}

func cancel(ctx restate.ObjectContext, request CancelRequest) (BookingView, error) {
	venue, err := requireVenue(ctx)
	if err != nil {
		return BookingView{}, err
	}
	outcome, err := venue.Cancel(request.BookingID)
	if err != nil {
		return BookingView{}, terminal(err)
	}
	if outcome.Changed {
		saveBookings(ctx, venue.Bookings())
	}
	return bookingView(outcome.Booking), nil
}

func getState(ctx restate.ObjectSharedContext, _ restate.Void) (VenueView, error) {
	venue, err := requireVenue(ctx)
	if err != nil {
		return VenueView{}, err
	}
	return venueView(venue), nil
}

func requireVenue(ctx restate.ObjectSharedContext) (*domain.Venue, error) {
	venue, err := loadVenue(ctx)
	if err != nil {
		return nil, terminal(err)
	}
	if venue, err = domain.RequireVenue(venue, restate.Key(ctx)); err != nil {
		return nil, terminal(err)
	}
	return venue, nil
}

var statusOfErrorKind = map[domain.ErrorKind]restate.Code{
	domain.KindInvalid:  400,
	domain.KindNotFound: 404,
	domain.KindConflict: 409,
}

// terminal makes every error terminal, so that Restate does not retry the invocation: a retry would give
// the same answer and would keep the venue's queue blocked meanwhile. Domain rejections become 4xx with
// their reason in the error metadata; anything else (corrupted state) becomes a 500.
func terminal(err error) error {
	var rejection *domain.Error
	if errors.As(err, &rejection) {
		return restate.ToTerminalError(rejection,
			restate.WithErrorCode(statusOfErrorKind[rejection.Kind()]),
			restate.WithMetadata("reason", string(rejection.Reason)))
	}
	if restate.IsTerminalError(err) {
		return err
	}
	return restate.ToTerminalError(err, restate.WithErrorCode(500))
}
