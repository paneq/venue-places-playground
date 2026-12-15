package domain

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestInitializeStartsWithEverySeatFreeAndStandingSectorsEmpty(t *testing.T) {
	layout, changed, err := Initialize(nil, "arena-1", arena())
	require.NoError(t, err)
	require.True(t, changed)

	venue := NewVenue("arena-1", layout)

	require.Equal(t, []string{"", "", "", "", ""}, holders(venue, allSeats...))
	require.Equal(t, 5, venue.AvailableStandingPlaces("FLOOR"))
	require.Empty(t, venue.Bookings())
}

func TestInitializeAgainWithTheSameLayoutIsANoOp(t *testing.T) {
	layout := arenaLayout(t)

	again, changed, err := Initialize(&layout, "arena-1", arena())

	require.NoError(t, err)
	require.False(t, changed)
	require.Equal(t, layout, again)
}

func TestInitializeAgainWithADifferentLayoutIsRejected(t *testing.T) {
	layout := arenaLayout(t)
	other := arena()
	other.Name = "Other"

	_, _, err := Initialize(&layout, "arena-1", other)

	requireRejection(t, err, ReasonVenueAlreadyInitialized, "venue arena-1 is already initialized with a different layout")
}

func TestCommandsRequireAnInitializedVenue(t *testing.T) {
	_, err := RequireLayout(nil, "arena-9")

	requireRejection(t, err, ReasonVenueNotFound, "venue arena-9 does not exist, initialize it first")
}

func TestBookFreeSeats(t *testing.T) {
	venue := newArena(t)

	decision, err := venue.Book(bookingRequest(withSeats("A-1-1", "A-1-2")))

	require.NoError(t, err)
	require.True(t, decision.Changed)
	require.Equal(t, Booking{BookingID: "b-1", Customer: "Alice", Seats: []string{"A-1-1", "A-1-2"}, Status: Active},
		decision.Booking)
	require.Equal(t, []SeatChange{{SeatID: "A-1-1", Holder: "b-1"}, {SeatID: "A-1-2", Holder: "b-1"}}, decision.Seats)
	require.Empty(t, decision.Standing)
	require.Equal(t, []string{"b-1", "b-1", ""}, holders(venue, "A-1-1", "A-1-2", "A-1-3"))
}

func TestBookRejectsSeatsTakenBySomeoneElse(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withID("alice", "Alice"), withSeats("A-1-2"))

	_, err := venue.Book(bookingRequest(withID("bob", "Bob"), withSeats("A-1-2")))

	requireRejection(t, err, ReasonSeatsAlreadyTaken, "seats already taken: A-1-2")
	require.Equal(t, "alice", venue.HolderOf("A-1-2"))
}

func TestBookTakesAllRequestedSeatsOrNone(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withID("alice", "Alice"), withSeats("A-1-2"))

	_, err := venue.Book(bookingRequest(withID("bob", "Bob"), withSeats("A-1-1", "A-1-2", "A-1-3")))

	requireRejection(t, err, ReasonSeatsAlreadyTaken, "seats already taken: A-1-2")
	require.Equal(t, []string{"", ""}, holders(venue, "A-1-1", "A-1-3"))
	require.Len(t, venue.Bookings(), 1)
}

func TestBookRejectsSeatsThatDoNotExist(t *testing.T) {
	_, err := newArena(t).Book(bookingRequest(withSeats("A-1-1", "A-9-9", "Z-1-1")))

	requireRejection(t, err, ReasonUnknownSeats, "unknown seats: A-9-9, Z-1-1")
}

func TestBookRejectsTheSameSeatTwiceInOneRequest(t *testing.T) {
	_, err := newArena(t).Book(bookingRequest(withSeats("A-1-1", "A-1-1")))

	requireRejection(t, err, ReasonInvalidRequest, "duplicate seats in request: A-1-1")
}

func TestStandingPlacesCountAgainstTheCapacity(t *testing.T) {
	venue := newArena(t)

	mustBook(t, venue, withID("alice", "Alice"), withStanding("FLOOR", 2))
	mustBook(t, venue, withID("bob", "Bob"), withStanding("FLOOR", 3))

	require.Equal(t, 0, venue.AvailableStandingPlaces("FLOOR"))
}

func TestBookRejectsMoreStandingPlacesThanAreLeft(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withID("alice", "Alice"), withStanding("FLOOR", 4))

	_, err := venue.Book(bookingRequest(withID("bob", "Bob"), withStanding("FLOOR", 2)))

	requireRejection(t, err, ReasonNotEnoughStandingPlaces, "sector FLOOR has 1 standing places left, requested 2")
	require.Equal(t, 1, venue.AvailableStandingPlaces("FLOOR"))
}

func TestBookRejectsStandingPlacesOutsideStandingSectors(t *testing.T) {
	for _, sectorID := range []string{"A", "NOPE"} {
		t.Run(sectorID, func(t *testing.T) {
			_, err := newArena(t).Book(bookingRequest(withStanding(sectorID, 1)))

			requireRejection(t, err, ReasonUnknownSector, sectorID+" is not a standing sector of this venue")
		})
	}
}

func TestBookRejectsNonPositiveQuantities(t *testing.T) {
	for _, quantity := range []int{0, -1} {
		_, err := newArena(t).Book(bookingRequest(withStanding("FLOOR", quantity)))

		requireRejection(t, err, ReasonInvalidRequest, "quantity for sector FLOOR must be a positive integer")
	}
}

func TestBookRejectsTheSameStandingSectorTwiceInOneRequest(t *testing.T) {
	_, err := newArena(t).Book(bookingRequest(withStanding("FLOOR", 1), withStanding("FLOOR", 2)))

	requireRejection(t, err, ReasonInvalidRequest, "duplicate standing sectors in request: FLOOR")
}

func TestBookSeatsAndStandingPlacesTogether(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withID("alice", "Alice"), withStanding("FLOOR", 1))

	decision, err := venue.Book(bookingRequest(withSeats("A-2-1"), withStanding("FLOOR", 2)))

	require.NoError(t, err)
	require.Equal(t, []SeatChange{{SeatID: "A-2-1", Holder: "b-1"}}, decision.Seats)
	require.Equal(t, []StandingChange{{SectorID: "FLOOR", Taken: 3}}, decision.Standing)
	require.Equal(t, "b-1", venue.HolderOf("A-2-1"))
	require.Equal(t, 2, venue.AvailableStandingPlaces("FLOOR"))
}

func TestBookTakesNoSeatWhenStandingPlacesAreNotAvailable(t *testing.T) {
	venue := newArena(t)

	_, err := venue.Book(bookingRequest(withSeats("A-2-1"), withStanding("FLOOR", 6)))

	requireRejection(t, err, ReasonNotEnoughStandingPlaces, "sector FLOOR has 5 standing places left, requested 6")
	require.Equal(t, "", venue.HolderOf("A-2-1"))
}

func TestBookValidatesTheRequest(t *testing.T) {
	tests := []struct {
		name    string
		request BookingRequest
		message string
	}{
		{"an empty bookingId", bookingRequest(withID("", "Alice"), withSeats("A-1-1")),
			`bookingId must be 1-64 letters, digits, "-" or "_"`},
		{"a bookingId with spaces", bookingRequest(withID("b 1", "Alice"), withSeats("A-1-1")),
			`bookingId must be 1-64 letters, digits, "-" or "_"`},
		{"an empty customer", bookingRequest(withID("b-1", "  "), withSeats("A-1-1")),
			"customer must not be empty"},
		{"no places", bookingRequest(), "booking must contain at least one seat or standing place"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, err := newArena(t).Book(test.request)

			requireRejection(t, err, ReasonInvalidRequest, test.message)
		})
	}
}

func TestBookTrimsTheCustomerName(t *testing.T) {
	booking := mustBook(t, newArena(t), withID("b-1", "  Alice "), withSeats("A-1-1"))

	require.Equal(t, "Alice", booking.Customer)
}

func TestRepeatedBookingReturnsTheExistingBookingUnchanged(t *testing.T) {
	venue := newArena(t)
	first := mustBook(t, venue, withSeats("A-1-1", "A-1-2"), withStanding("FLOOR", 1))

	repeated, err := venue.Book(bookingRequest(withSeats("A-1-2", "A-1-1"), withStanding("FLOOR", 1)))

	require.NoError(t, err)
	require.Equal(t, Decision{Booking: first, Changed: false}, repeated)
	require.Equal(t, 4, venue.AvailableStandingPlaces("FLOOR"))
}

func TestReusingABookingIDForDifferentPlacesIsRejected(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withSeats("A-1-1"))

	_, err := venue.Book(bookingRequest(withSeats("A-1-3")))

	requireRejection(t, err, ReasonBookingIDConflict, "bookingId b-1 is already used by a different booking")
	require.Equal(t, "", venue.HolderOf("A-1-3"))
}

func TestReusingTheBookingIDOfACancelledBookingIsRejected(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withSeats("A-1-1"))
	_, err := venue.Cancel("b-1")
	require.NoError(t, err)

	_, err = venue.Book(bookingRequest(withSeats("A-1-1")))

	requireRejection(t, err, ReasonBookingCancelled, "booking b-1 was cancelled, use a new bookingId")
}

func TestCancelFreesSeatsAndStandingPlaces(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withSeats("A-1-1", "A-2-2"), withStanding("FLOOR", 3))

	decision, err := venue.Cancel("b-1")

	require.NoError(t, err)
	require.Equal(t, Decision{
		Booking: Booking{
			BookingID: "b-1",
			Customer:  "Alice",
			Seats:     []string{"A-1-1", "A-2-2"},
			Standing:  []StandingPlaces{{SectorID: "FLOOR", Quantity: 3}},
			Status:    Cancelled,
		},
		Changed:  true,
		Seats:    []SeatChange{{SeatID: "A-1-1"}, {SeatID: "A-2-2"}},
		Standing: []StandingChange{{SectorID: "FLOOR", Taken: 0}},
	}, decision)
	require.Equal(t, []string{"", ""}, holders(venue, "A-1-1", "A-2-2"))
	require.Equal(t, 5, venue.AvailableStandingPlaces("FLOOR"))
}

func TestCancelledPlacesCanBeBookedBySomeoneElse(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withID("alice", "Alice"), withSeats("A-1-1"))
	_, err := venue.Cancel("alice")
	require.NoError(t, err)

	mustBook(t, venue, withID("bob", "Bob"), withSeats("A-1-1"))

	require.Equal(t, "bob", venue.HolderOf("A-1-1"))
}

func TestCancelOnlyFreesPlacesOfTheCancelledBooking(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withID("alice", "Alice"), withSeats("A-1-1"), withStanding("FLOOR", 1))
	mustBook(t, venue, withID("bob", "Bob"), withSeats("A-1-2"), withStanding("FLOOR", 2))

	_, err := venue.Cancel("alice")

	require.NoError(t, err)
	require.Equal(t, "bob", venue.HolderOf("A-1-2"))
	require.Equal(t, 3, venue.AvailableStandingPlaces("FLOOR"))
}

func TestCancellingTwiceIsANoOp(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withSeats("A-1-1"))
	first, err := venue.Cancel("b-1")
	require.NoError(t, err)

	second, err := venue.Cancel("b-1")

	require.NoError(t, err)
	require.Equal(t, Decision{Booking: first.Booking, Changed: false}, second)
}

func TestCancelRejectsAnUnknownBooking(t *testing.T) {
	_, err := newArena(t).Cancel("nope")

	requireRejection(t, err, ReasonBookingNotFound, "booking nope does not exist")
}

func TestRestoreRebuildsHoldersAndStandingPlacesFromActiveBookings(t *testing.T) {
	original := newArena(t)
	mustBook(t, original, withID("alice", "Alice"), withSeats("A-1-1"), withStanding("FLOOR", 2))
	mustBook(t, original, withID("bob", "Bob"), withSeats("A-1-2"))
	mustBook(t, original, withID("carol", "Carol"), withStanding("FLOOR", 1))
	_, err := original.Cancel("bob")
	require.NoError(t, err)

	restored, err := Restore(original.ID(), original.Layout(), original.Bookings())

	require.NoError(t, err)
	require.Equal(t, holders(original, allSeats...), holders(restored, allSeats...))
	require.Equal(t, 2, restored.AvailableStandingPlaces("FLOOR"))
	require.Equal(t, original.Bookings(), restored.Bookings())
}

func TestRestoreRefusesTwoBookingsHoldingTheSameSeat(t *testing.T) {
	venue := newArena(t)
	alice := mustBook(t, venue, withID("alice", "Alice"), withSeats("A-1-1"))
	bob := alice
	bob.BookingID = "bob"

	_, err := Restore(venue.ID(), venue.Layout(), []Booking{alice, bob})

	require.ErrorContains(t, err, "invariant violated: seat A-1-1")
}

func TestReturnedBookingsCannotChangeTheVenue(t *testing.T) {
	venue := newArena(t)
	booking := mustBook(t, venue, withSeats("A-1-1"))

	booking.Seats[0] = "A-1-2"
	venue.Bookings()[0].Seats[0] = "A-1-3"

	require.Equal(t, []string{"A-1-1"}, venue.Bookings()[0].Seats)
}
