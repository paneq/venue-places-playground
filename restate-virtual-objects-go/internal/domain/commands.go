package domain

import "strings"

// Places tells a command who holds what. A command asks only about the booking, seats and standing
// sectors it touches, so an implementation can load each answer on demand: the Restate virtual object
// reads one state key per question, and the cost of a command does not grow with the number of
// bookings in the venue. Commands ask in a deterministic order, as Restate's replay requires.
type Places interface {
	// Booking returns the booking with the id; found is false when there is none.
	Booking(bookingID string) (booking Booking, found bool, err error)
	// SeatHolder returns the id of the active booking holding the seat, or "" when the seat is free.
	SeatHolder(seatID string) (string, error)
	// StandingTaken returns how many places of a standing sector are held by active bookings.
	StandingTaken(sectorID string) (int, error)
}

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

// Book books seats and/or standing places, all or nothing. Repeating a successful booking with the
// same bookingId and content is a no-op that returns the existing booking.
//
// The request is first checked against the layout; only then the command asks Places about the
// booking id, each requested seat and each requested standing sector.
func Book(layout Layout, places Places, request BookingRequest) (Decision, error) {
	booking, err := newBooking(layout, request)
	if err != nil {
		return Decision{}, err
	}
	existing, found, err := places.Booking(booking.BookingID)
	if err != nil {
		return Decision{}, err
	}
	if found {
		if err := checkRepeated(existing, booking); err != nil {
			return Decision{}, err
		}
		return Decision{Booking: existing}, nil
	}
	seats, err := takeSeats(places, booking)
	if err != nil {
		return Decision{}, err
	}
	standing, err := takeStandingPlaces(layout, places, booking)
	if err != nil {
		return Decision{}, err
	}
	return Decision{Booking: booking, Changed: true, Seats: seats, Standing: standing}, nil
}

// Cancel cancels a booking and frees its places. Cancelling a cancelled booking is a no-op.
func Cancel(places Places, bookingID string) (Decision, error) {
	booking, found, err := places.Booking(bookingID)
	if err != nil {
		return Decision{}, err
	}
	if !found {
		return Decision{}, reject(ReasonBookingNotFound, "booking %s does not exist", bookingID)
	}
	if booking.Status == Cancelled {
		return Decision{Booking: booking}, nil
	}
	seats := make([]SeatChange, len(booking.Seats))
	for i, seat := range booking.Seats {
		seats[i] = SeatChange{SeatID: seat}
	}
	standing := make([]StandingChange, 0, len(booking.Standing))
	for _, held := range booking.Standing {
		taken, err := places.StandingTaken(held.SectorID)
		if err != nil {
			return Decision{}, err
		}
		standing = append(standing, StandingChange{SectorID: held.SectorID, Taken: taken - held.Quantity})
	}
	booking.Status = Cancelled
	return Decision{Booking: booking, Changed: true, Seats: seats, Standing: standing}, nil
}

func takeSeats(places Places, booking Booking) ([]SeatChange, error) {
	changes := make([]SeatChange, 0, len(booking.Seats))
	var taken []string
	for _, seat := range booking.Seats {
		holder, err := places.SeatHolder(seat)
		if err != nil {
			return nil, err
		}
		if holder != "" {
			taken = append(taken, seat)
		}
		changes = append(changes, SeatChange{SeatID: seat, Holder: booking.BookingID})
	}
	if len(taken) > 0 {
		return nil, reject(ReasonSeatsAlreadyTaken, "seats already taken: %s", strings.Join(taken, ", "))
	}
	return changes, nil
}

func takeStandingPlaces(layout Layout, places Places, booking Booking) ([]StandingChange, error) {
	changes := make([]StandingChange, 0, len(booking.Standing))
	for _, requested := range booking.Standing {
		taken, err := places.StandingTaken(requested.SectorID)
		if err != nil {
			return nil, err
		}
		capacity, _ := layout.StandingCapacity(requested.SectorID)
		if available := capacity - taken; requested.Quantity > available {
			return nil, reject(ReasonNotEnoughStandingPlaces, "sector %s has %d standing places left, requested %d",
				requested.SectorID, available, requested.Quantity)
		}
		changes = append(changes, StandingChange{SectorID: requested.SectorID, Taken: taken + requested.Quantity})
	}
	return changes, nil
}
