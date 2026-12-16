// Package venueobject exposes the venue as the Restate virtual object "Venue", keyed by venue id.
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
	// book and cancel read only the few state entries they touch. With lazy state Restate sends each
	// entry when it is read, instead of the whole state of the venue with every call.
	lazyState := restate.WithEnableLazyState(true)
	return restate.NewObject(ServiceName).
		Handler("initialize", restate.NewObjectHandler(initialize)).
		Handler("book", restate.NewObjectHandler(book, lazyState)).
		Handler("cancel", restate.NewObjectHandler(cancel, lazyState)).
		Handler("getState", restate.NewObjectSharedHandler(getState))
}

func initialize(ctx restate.ObjectContext, request LayoutRequest) (VenueView, error) {
	existing, err := loadLayout(ctx)
	if err != nil {
		return VenueView{}, terminal(err)
	}
	layout, changed, err := domain.Initialize(existing, restate.Key(ctx), request.toDomain())
	if err != nil {
		return VenueView{}, terminal(err)
	}
	if changed {
		saveLayout(ctx, layout)
		return venueView(domain.NewVenue(restate.Key(ctx), layout)), nil
	}
	venue, err := loadVenue(ctx, layout)
	if err != nil {
		return VenueView{}, terminal(err)
	}
	return venueView(venue), nil
}

func book(ctx restate.ObjectContext, request BookRequest) (BookingView, error) {
	layout, err := requireLayout(ctx)
	if err != nil {
		return BookingView{}, err
	}
	booking, err := domain.ValidateBooking(layout, request.toDomain())
	if err != nil {
		return BookingView{}, terminal(err)
	}

	// Read only what this booking touches: its id, its seats and its standing sectors.
	existing, err := readBooking(ctx, booking.BookingID)
	if err != nil {
		return BookingView{}, terminal(err)
	}
	seatHolders, err := readSeatHolders(ctx, booking.Seats)
	if err != nil {
		return BookingView{}, terminal(err)
	}
	standingTaken, err := readStandingTaken(ctx, booking.Standing)
	if err != nil {
		return BookingView{}, terminal(err)
	}

	decision, err := domain.Book(layout, booking, domainBooking(existing), seatHolders, standingTaken)
	if err != nil {
		return BookingView{}, terminal(err)
	}
	if decision.Changed {
		if err := save(ctx, decision, 0); err != nil {
			return BookingView{}, terminal(err)
		}
	}
	return bookingView(decision.Booking), nil
}

func cancel(ctx restate.ObjectContext, request CancelRequest) (BookingView, error) {
	if _, err := requireLayout(ctx); err != nil {
		return BookingView{}, err
	}

	// Read the booking and the standing sectors it holds places in.
	existing, err := readBooking(ctx, request.BookingID)
	if err != nil {
		return BookingView{}, terminal(err)
	}
	booking := domainBooking(existing)
	var standing []domain.StandingPlaces
	if booking != nil {
		standing = booking.Standing
	}
	standingTaken, err := readStandingTaken(ctx, standing)
	if err != nil {
		return BookingView{}, terminal(err)
	}

	decision, err := domain.Cancel(request.BookingID, booking, standingTaken)
	if err != nil {
		return BookingView{}, terminal(err)
	}
	if decision.Changed {
		if err := save(ctx, decision, existing.Number); err != nil {
			return BookingView{}, terminal(err)
		}
	}
	return bookingView(decision.Booking), nil
}

func getState(ctx restate.ObjectSharedContext, _ restate.Void) (VenueView, error) {
	layout, err := requireLayout(ctx)
	if err != nil {
		return VenueView{}, err
	}
	venue, err := loadVenue(ctx, layout)
	if err != nil {
		return VenueView{}, terminal(err)
	}
	return venueView(venue), nil
}

func requireLayout(ctx restate.ObjectSharedContext) (domain.Layout, error) {
	stored, err := loadLayout(ctx)
	if err != nil {
		return domain.Layout{}, terminal(err)
	}
	layout, err := domain.RequireLayout(stored, restate.Key(ctx))
	if err != nil {
		return domain.Layout{}, terminal(err)
	}
	return layout, nil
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
