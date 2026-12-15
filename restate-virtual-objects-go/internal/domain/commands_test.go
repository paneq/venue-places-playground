package domain

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
)

// recordingPlaces answers from an in-memory venue and records every question a command asks.
type recordingPlaces struct {
	venue     *Venue
	questions []string
	err       error
}

func (r *recordingPlaces) Booking(bookingID string) (Booking, bool, error) {
	r.questions = append(r.questions, "booking "+bookingID)
	if r.err != nil {
		return Booking{}, false, r.err
	}
	return r.venue.Booking(bookingID)
}

func (r *recordingPlaces) SeatHolder(seatID string) (string, error) {
	r.questions = append(r.questions, "seat "+seatID)
	return r.venue.SeatHolder(seatID)
}

func (r *recordingPlaces) StandingTaken(sectorID string) (int, error) {
	r.questions = append(r.questions, "standing "+sectorID)
	return r.venue.StandingTaken(sectorID)
}

func TestBookAsksOnlyAboutTheBookingSeatsAndSectorsItTouches(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withID("alice", "Alice"), withSeats("A-2-1"), withStanding("FLOOR", 1))
	places := &recordingPlaces{venue: venue}

	_, err := Book(venue.Layout(), places, bookingRequest(withID("bob", "Bob"), withSeats("A-1-1", "A-1-2"), withStanding("FLOOR", 2)))

	require.NoError(t, err)
	require.Equal(t, []string{"booking bob", "seat A-1-1", "seat A-1-2", "standing FLOOR"}, places.questions)
}

func TestBookChecksTheRequestAgainstTheLayoutBeforeAskingAnything(t *testing.T) {
	places := &recordingPlaces{venue: newArena(t)}

	_, err := Book(arenaLayout(t), places, bookingRequest(withSeats("A-1-1", "A-7-7")))

	requireRejection(t, err, ReasonUnknownSeats, "unknown seats: A-7-7")
	require.Empty(t, places.questions)
}

func TestCancelAsksOnlyAboutTheBookingAndItsStandingSectors(t *testing.T) {
	venue := newArena(t)
	mustBook(t, venue, withSeats("A-1-1", "A-1-2"), withStanding("FLOOR", 2))
	places := &recordingPlaces{venue: venue}

	_, err := Cancel(places, "b-1")

	require.NoError(t, err)
	require.Equal(t, []string{"booking b-1", "standing FLOOR"}, places.questions)
}

func TestCommandsReturnErrorsOfPlaces(t *testing.T) {
	failure := errors.New("cannot read state")
	places := &recordingPlaces{venue: newArena(t), err: failure}

	_, bookErr := Book(arenaLayout(t), places, bookingRequest(withSeats("A-1-1")))
	_, cancelErr := Cancel(places, "b-1")

	require.ErrorIs(t, bookErr, failure)
	require.ErrorIs(t, cancelErr, failure)
}

func TestLayoutHasSeat(t *testing.T) {
	layout := arenaLayout(t) // sector A: row 1 with 3 seats, row 2 with 2 seats; standing sector FLOOR

	for seat, exists := range map[string]bool{
		"A-1-1": true, "A-1-3": true, "A-2-2": true,
		"A-1-4": false, "A-2-3": false, "A-1-0": false, "A-3-1": false, "B-1-1": false,
		"A-1-01": false, "A-1-+1": false, "A-1": false, "A-1-1-1": false, "FLOOR-1-1": false, "": false,
	} {
		require.Equal(t, exists, layout.HasSeat(seat), seat)
	}
}

func TestLayoutStandingCapacity(t *testing.T) {
	layout := arenaLayout(t)

	capacity, standing := layout.StandingCapacity("FLOOR")
	_, seatedIsStanding := layout.StandingCapacity("A")

	require.Equal(t, 5, capacity)
	require.True(t, standing)
	require.False(t, seatedIsStanding)
}
