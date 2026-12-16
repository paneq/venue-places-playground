package domain

import "strings"

// Decision is what a command decided. When Changed is false the command repeated an earlier one and
// there is nothing to store. Otherwise the caller stores Booking and applies the seat and standing changes.
type Decision struct {
	Booking  Booking
	Changed  bool
	Seats    []SeatChange
	Standing []StandingChange
}

// SeatChange sets who holds a seat: a booking id, or "" when the seat becomes free.
type SeatChange struct {
	SeatID string
	Holder string
}

// StandingChange sets how many places of a standing sector are taken.
type StandingChange struct {
	SectorID string
	Taken    int
}

// Initialize handles the Initialize command. Repeating it with the same layout is a no-op;
// a different layout is rejected.
func Initialize(existing *Layout, venueID string, input LayoutInput) (layout Layout, changed bool, err error) {
	layout, err = ValidateLayout(input)
	if err != nil {
		return Layout{}, false, err
	}
	if existing == nil {
		return layout, true, nil
	}
	if existing.Equal(layout) {
		return *existing, false, nil
	}
	return Layout{}, false, reject(ReasonVenueAlreadyInitialized,
		"venue %s is already initialized with a different layout", venueID)
}

// RequireLayout rejects commands sent to a venue that was not initialized.
func RequireLayout(layout *Layout, venueID string) (Layout, error) {
	if layout == nil {
		return Layout{}, reject(ReasonVenueNotFound, "venue %s does not exist, initialize it first", venueID)
	}
	return *layout, nil
}

// Book decides a booking returned by ValidateBooking: all its places or none. It gets what is known
// about these places only:
//   - existing: the booking stored under the same id, nil when there is none;
//   - seatHolders: the booking holding each requested seat, "" (or missing) when the seat is free;
//   - standingTaken: the places taken in each requested standing sector.
//
// Repeating a successful booking with the same id and content is a no-op returning the existing booking.
func Book(layout Layout, booking Booking, existing *Booking, seatHolders map[string]string, standingTaken map[string]int) (Decision, error) {
	if existing != nil {
		if err := checkRepeated(*existing, booking); err != nil {
			return Decision{}, err
		}
		return Decision{Booking: existing.clone()}, nil
	}

	var takenSeats []string
	seats := make([]SeatChange, len(booking.Seats))
	for i, seat := range booking.Seats {
		if seatHolders[seat] != "" {
			takenSeats = append(takenSeats, seat)
		}
		seats[i] = SeatChange{SeatID: seat, Holder: booking.BookingID}
	}
	if len(takenSeats) > 0 {
		return Decision{}, reject(ReasonSeatsAlreadyTaken, "seats already taken: %s", strings.Join(takenSeats, ", "))
	}

	standing := make([]StandingChange, len(booking.Standing))
	for i, requested := range booking.Standing {
		capacity, _ := layout.StandingCapacity(requested.SectorID)
		taken := standingTaken[requested.SectorID]
		if available := capacity - taken; requested.Quantity > available {
			return Decision{}, reject(ReasonNotEnoughStandingPlaces, "sector %s has %d standing places left, requested %d",
				requested.SectorID, available, requested.Quantity)
		}
		standing[i] = StandingChange{SectorID: requested.SectorID, Taken: taken + requested.Quantity}
	}

	return Decision{Booking: booking.clone(), Changed: true, Seats: seats, Standing: standing}, nil
}

// Cancel decides cancelling a booking and freeing its places. It gets the booking stored under that id
// (nil when there is none) and the places taken in its standing sectors. Cancelling a cancelled booking
// is a no-op.
func Cancel(bookingID string, existing *Booking, standingTaken map[string]int) (Decision, error) {
	if existing == nil {
		return Decision{}, reject(ReasonBookingNotFound, "booking %s does not exist", bookingID)
	}
	booking := existing.clone()
	if booking.Status == Cancelled {
		return Decision{Booking: booking}, nil
	}
	seats := make([]SeatChange, len(booking.Seats))
	for i, seat := range booking.Seats {
		seats[i] = SeatChange{SeatID: seat}
	}
	standing := make([]StandingChange, len(booking.Standing))
	for i, held := range booking.Standing {
		standing[i] = StandingChange{SectorID: held.SectorID, Taken: standingTaken[held.SectorID] - held.Quantity}
	}
	booking.Status = Cancelled
	return Decision{Booking: booking, Changed: true, Seats: seats, Standing: standing}, nil
}
