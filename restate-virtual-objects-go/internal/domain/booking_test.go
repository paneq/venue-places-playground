package domain

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestValidateBookingAcceptsSeatsAndStandingPlacesAndTrimsTheCustomer(t *testing.T) {
	booking, err := ValidateBooking(arenaLayout(t),
		bookingRequest(withID("b-1", "  Alice "), withSeats("A-1-1", "A-2-2"), withStanding("FLOOR", 2)))

	require.NoError(t, err)
	require.Equal(t, Booking{
		BookingID: "b-1",
		Customer:  "Alice",
		Seats:     []string{"A-1-1", "A-2-2"},
		Standing:  []StandingPlaces{{SectorID: "FLOOR", Quantity: 2}},
		Status:    Active,
	}, booking)
}

func TestValidateBookingRejectsInvalidRequests(t *testing.T) {
	tests := []struct {
		name    string
		request BookingRequest
		reason  Reason
		message string
	}{
		{"an empty bookingId", bookingRequest(withID("", "Alice"), withSeats("A-1-1")),
			ReasonInvalidRequest, `bookingId must be 1-64 letters, digits, "-" or "_"`},
		{"a bookingId with spaces", bookingRequest(withID("b 1", "Alice"), withSeats("A-1-1")),
			ReasonInvalidRequest, `bookingId must be 1-64 letters, digits, "-" or "_"`},
		{"an empty customer", bookingRequest(withID("b-1", "  "), withSeats("A-1-1")),
			ReasonInvalidRequest, "customer must not be empty"},
		{"no places", bookingRequest(),
			ReasonInvalidRequest, "booking must contain at least one seat or standing place"},
		{"the same seat twice", bookingRequest(withSeats("A-1-1", "A-1-1")),
			ReasonInvalidRequest, "duplicate seats in request: A-1-1"},
		{"no standing places", bookingRequest(withStanding("FLOOR", 0)),
			ReasonInvalidRequest, "quantity for sector FLOOR must be a positive integer"},
		{"a negative number of standing places", bookingRequest(withStanding("FLOOR", -1)),
			ReasonInvalidRequest, "quantity for sector FLOOR must be a positive integer"},
		{"the same standing sector twice", bookingRequest(withStanding("FLOOR", 1), withStanding("FLOOR", 2)),
			ReasonInvalidRequest, "duplicate standing sectors in request: FLOOR"},
		{"seats that do not exist", bookingRequest(withSeats("A-1-1", "A-9-9", "Z-1-1")),
			ReasonUnknownSeats, "unknown seats: A-9-9, Z-1-1"},
		{"standing places in a seated sector", bookingRequest(withStanding("A", 1)),
			ReasonUnknownSector, "A is not a standing sector of this venue"},
		{"standing places in a sector that does not exist", bookingRequest(withStanding("NOPE", 1)),
			ReasonUnknownSector, "NOPE is not a standing sector of this venue"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, err := ValidateBooking(arenaLayout(t), test.request)

			requireRejection(t, err, test.reason, test.message)
		})
	}
}
