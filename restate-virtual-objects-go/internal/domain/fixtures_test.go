package domain

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
)

// arena has sector A (row 1 with 3 seats, row 2 with 2 seats) and standing sector FLOOR for 5 people.
func arena() LayoutInput {
	return LayoutInput{
		Name: "Arena",
		Sectors: []SectorInput{
			{Kind: "seated", ID: "A", Name: "Sector A", Rows: []RowInput{{Label: "1", Seats: 3}, {Label: "2", Seats: 2}}},
			{Kind: "standing", ID: "FLOOR", Name: "Floor", Capacity: 5},
		},
	}
}

var allSeats = []string{"A-1-1", "A-1-2", "A-1-3", "A-2-1", "A-2-2"}

func arenaLayout(t *testing.T) Layout {
	t.Helper()
	layout, _, err := Initialize(nil, "arena-1", arena())
	require.NoError(t, err)
	return layout
}

func newArena(t *testing.T) *Venue {
	t.Helper()
	return NewVenue("arena-1", arenaLayout(t))
}

type bookingOption func(*BookingRequest)

func withID(id, customer string) bookingOption {
	return func(r *BookingRequest) { r.BookingID, r.Customer = id, customer }
}

func withSeats(seats ...string) bookingOption {
	return func(r *BookingRequest) { r.Seats = seats }
}

func withStanding(sectorID string, quantity int) bookingOption {
	return func(r *BookingRequest) {
		r.Standing = append(r.Standing, StandingPlaces{SectorID: sectorID, Quantity: quantity})
	}
}

func bookingRequest(options ...bookingOption) BookingRequest {
	request := BookingRequest{BookingID: "b-1", Customer: "Alice"}
	for _, option := range options {
		option(&request)
	}
	return request
}

func mustBook(t *testing.T, venue *Venue, options ...bookingOption) Booking {
	t.Helper()
	decision, err := venue.Book(bookingRequest(options...))
	require.NoError(t, err)
	return decision.Booking
}

// requireRejection asserts that err is a domain rejection with the given reason and message.
func requireRejection(t *testing.T, err error, reason Reason, message string) {
	t.Helper()
	var rejection *Error
	require.True(t, errors.As(err, &rejection), "expected a domain rejection, got %v", err)
	require.Equal(t, reason, rejection.Reason)
	require.Equal(t, message, rejection.Message)
}

func holders(venue *Venue, seats ...string) []string {
	result := make([]string, len(seats))
	for i, seat := range seats {
		result[i] = venue.HolderOf(seat)
	}
	return result
}
