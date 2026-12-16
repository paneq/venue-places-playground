package domain

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestInitializeValidatesTheLayout(t *testing.T) {
	layout, changed, err := Initialize(nil, "arena-1", arena())

	require.NoError(t, err)
	require.True(t, changed)
	require.Equal(t, "Arena", layout.Name)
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
	booking := validBooking(t, withSeats("A-1-1", "A-1-2"))

	decision, err := Book(arenaLayout(t), booking, nil, nil, nil)

	require.NoError(t, err)
	require.True(t, decision.Changed)
	require.Equal(t, booking, decision.Booking)
	require.Equal(t, []SeatChange{{SeatID: "A-1-1", Holder: "b-1"}, {SeatID: "A-1-2", Holder: "b-1"}}, decision.Seats)
	require.Empty(t, decision.Standing)
}

func TestBookRejectsSeatsTakenBySomeoneElse(t *testing.T) {
	booking := validBooking(t, withID("bob", "Bob"), withSeats("A-1-1", "A-1-2", "A-1-3"))
	holders := map[string]string{"A-1-2": "alice", "A-1-3": "carol"}

	_, err := Book(arenaLayout(t), booking, nil, holders, nil)

	requireRejection(t, err, ReasonSeatsAlreadyTaken, "seats already taken: A-1-2, A-1-3")
}

func TestBookTakesStandingPlacesUpToTheCapacity(t *testing.T) {
	booking := validBooking(t, withStanding("FLOOR", 3))

	decision, err := Book(arenaLayout(t), booking, nil, nil, map[string]int{"FLOOR": 2})

	require.NoError(t, err)
	require.Equal(t, []StandingChange{{SectorID: "FLOOR", Taken: 5}}, decision.Standing)
}

func TestBookRejectsMoreStandingPlacesThanAreLeft(t *testing.T) {
	booking := validBooking(t, withStanding("FLOOR", 2))

	_, err := Book(arenaLayout(t), booking, nil, nil, map[string]int{"FLOOR": 4})

	requireRejection(t, err, ReasonNotEnoughStandingPlaces, "sector FLOOR has 1 standing places left, requested 2")
}

func TestBookSeatsAndStandingPlacesTogether(t *testing.T) {
	booking := validBooking(t, withSeats("A-2-1"), withStanding("FLOOR", 2))

	decision, err := Book(arenaLayout(t), booking, nil, nil, map[string]int{"FLOOR": 1})

	require.NoError(t, err)
	require.Equal(t, []SeatChange{{SeatID: "A-2-1", Holder: "b-1"}}, decision.Seats)
	require.Equal(t, []StandingChange{{SectorID: "FLOOR", Taken: 3}}, decision.Standing)
}

func TestBookTakesNoSeatWhenStandingPlacesAreNotAvailable(t *testing.T) {
	booking := validBooking(t, withSeats("A-2-1"), withStanding("FLOOR", 6))

	_, err := Book(arenaLayout(t), booking, nil, nil, nil)

	requireRejection(t, err, ReasonNotEnoughStandingPlaces, "sector FLOOR has 5 standing places left, requested 6")
}

func TestRepeatedBookingReturnsTheExistingBookingUnchanged(t *testing.T) {
	existing := validBooking(t, withSeats("A-1-1", "A-1-2"), withStanding("FLOOR", 1))
	repeated := validBooking(t, withSeats("A-1-2", "A-1-1"), withStanding("FLOOR", 1))

	decision, err := Book(arenaLayout(t), repeated, &existing,
		map[string]string{"A-1-1": "b-1", "A-1-2": "b-1"}, map[string]int{"FLOOR": 1})

	require.NoError(t, err)
	require.Equal(t, Decision{Booking: existing}, decision)
}

func TestReusingABookingIDForDifferentPlacesIsRejected(t *testing.T) {
	existing := validBooking(t, withSeats("A-1-1"))

	_, err := Book(arenaLayout(t), validBooking(t, withSeats("A-1-3")), &existing, nil, nil)

	requireRejection(t, err, ReasonBookingIDConflict, "bookingId b-1 is already used by a different booking")
}

func TestReusingTheBookingIDOfACancelledBookingIsRejected(t *testing.T) {
	existing := validBooking(t, withSeats("A-1-1"))
	existing.Status = Cancelled

	_, err := Book(arenaLayout(t), validBooking(t, withSeats("A-1-1")), &existing, nil, nil)

	requireRejection(t, err, ReasonBookingCancelled, "booking b-1 was cancelled, use a new bookingId")
}

func TestCancelFreesSeatsAndStandingPlaces(t *testing.T) {
	existing := validBooking(t, withSeats("A-1-1", "A-2-2"), withStanding("FLOOR", 3))

	decision, err := Cancel("b-1", &existing, map[string]int{"FLOOR": 4})

	require.NoError(t, err)
	cancelled := existing
	cancelled.Status = Cancelled
	require.Equal(t, Decision{
		Booking:  cancelled,
		Changed:  true,
		Seats:    []SeatChange{{SeatID: "A-1-1"}, {SeatID: "A-2-2"}},
		Standing: []StandingChange{{SectorID: "FLOOR", Taken: 1}},
	}, decision)
	require.Equal(t, Active, existing.Status, "the input booking is left as it was")
}

func TestCancellingACancelledBookingIsANoOp(t *testing.T) {
	existing := validBooking(t, withSeats("A-1-1"))
	existing.Status = Cancelled

	decision, err := Cancel("b-1", &existing, nil)

	require.NoError(t, err)
	require.Equal(t, Decision{Booking: existing}, decision)
}

func TestCancelRejectsAnUnknownBooking(t *testing.T) {
	_, err := Cancel("nope", nil, nil)

	requireRejection(t, err, ReasonBookingNotFound, "booking nope does not exist")
}
