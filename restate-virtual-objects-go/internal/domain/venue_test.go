package domain

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestNewVenueHasEverySeatAndStandingPlaceFree(t *testing.T) {
	venue := NewVenue("arena-1", arenaLayout(t))

	require.Equal(t, []string{"", "", "", "", ""}, holders(venue, allSeats...))
	require.Equal(t, 5, venue.AvailableStandingPlaces("FLOOR"))
	require.Empty(t, venue.Bookings())
}

func TestRestoreRebuildsHoldersAndStandingPlacesFromActiveBookings(t *testing.T) {
	alice := validBooking(t, withID("alice", "Alice"), withSeats("A-1-1"), withStanding("FLOOR", 2))
	bob := validBooking(t, withID("bob", "Bob"), withSeats("A-1-2"))
	bob.Status = Cancelled
	carol := validBooking(t, withID("carol", "Carol"), withStanding("FLOOR", 1))

	venue, err := Restore("arena-1", arenaLayout(t), []Booking{alice, bob, carol})

	require.NoError(t, err)
	require.Equal(t, []string{"alice", "", "", "", ""}, holders(venue, allSeats...))
	require.Equal(t, 2, venue.AvailableStandingPlaces("FLOOR"))
	require.Equal(t, []Booking{alice, bob, carol}, venue.Bookings())
}

func TestRestoreRefusesCorruptedState(t *testing.T) {
	alice := validBooking(t, withID("alice", "Alice"), withSeats("A-1-1"), withStanding("FLOOR", 4))
	bobOnTheSameSeat := validBooking(t, withID("bob", "Bob"), withSeats("A-1-1"))
	bobAboveCapacity := validBooking(t, withID("bob", "Bob"), withStanding("FLOOR", 2))

	tests := map[string]struct {
		bookings []Booking
		message  string
	}{
		"two bookings holding one seat": {[]Booking{alice, bobOnTheSameSeat}, "invariant violated: seat A-1-1"},
		"more people than the capacity": {[]Booking{alice, bobAboveCapacity}, "invariant violated: sector FLOOR"},
		"the same booking twice":        {[]Booking{alice, alice}, "invariant violated: booking alice stored twice"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := Restore("arena-1", arenaLayout(t), test.bookings)

			require.ErrorContains(t, err, test.message)
		})
	}
}

func TestReturnedBookingsCannotChangeTheVenue(t *testing.T) {
	venue, err := Restore("arena-1", arenaLayout(t), []Booking{validBooking(t, withSeats("A-1-1"))})
	require.NoError(t, err)

	venue.Bookings()[0].Seats[0] = "A-1-3"

	require.Equal(t, []string{"A-1-1"}, venue.Bookings()[0].Seats)
}
