package domain

import "fmt"

// Venue is a venue loaded whole into memory: its layout and all its bookings. It answers the
// questions of commands from memory (it implements Places) and describes the whole venue for views.
//
// The virtual object uses it to show the venue; commands there run against lazily loaded state instead.
type Venue struct {
	id            string
	layout        Layout
	seatHolders   map[string]string // held seats only: seat id → id of the active booking holding it
	standingTaken map[string]int    // standing sector id → places held by active bookings
	bookings      []Booking         // all bookings in booking order, cancelled ones included
	bookingIndex  map[string]int    // booking id → position in bookings
}

var _ Places = (*Venue)(nil)

// NewVenue returns an initialized venue without bookings.
func NewVenue(id string, layout Layout) *Venue {
	return &Venue{
		id:            id,
		layout:        layout,
		seatHolders:   map[string]string{},
		standingTaken: map[string]int{},
		bookingIndex:  map[string]int{},
	}
}

// Restore rebuilds a venue from its layout and all its bookings in booking order. It fails when the
// bookings break an invariant, which means the stored state is corrupted.
func Restore(id string, layout Layout, bookings []Booking) (*Venue, error) {
	v := NewVenue(id, layout)
	for _, booking := range bookings {
		if _, exists := v.bookingIndex[booking.BookingID]; exists {
			return nil, fmt.Errorf("invariant violated: booking %s stored twice", booking.BookingID)
		}
		if booking.Status == Active {
			if err := v.hold(booking); err != nil {
				return nil, err
			}
		}
		v.add(booking.clone())
	}
	return v, nil
}

// Book runs the Book command against this venue and applies the decision.
func (v *Venue) Book(request BookingRequest) (Decision, error) {
	decision, err := Book(v.layout, v, request)
	if err != nil {
		return Decision{}, err
	}
	v.apply(decision)
	return decision, nil
}

// Cancel runs the Cancel command against this venue and applies the decision.
func (v *Venue) Cancel(bookingID string) (Decision, error) {
	decision, err := Cancel(v, bookingID)
	if err != nil {
		return Decision{}, err
	}
	v.apply(decision)
	return decision, nil
}

func (v *Venue) Booking(bookingID string) (Booking, bool, error) {
	position, found := v.bookingIndex[bookingID]
	if !found {
		return Booking{}, false, nil
	}
	return v.bookings[position].clone(), true, nil
}

func (v *Venue) SeatHolder(seatID string) (string, error) { return v.seatHolders[seatID], nil }

func (v *Venue) StandingTaken(sectorID string) (int, error) { return v.standingTaken[sectorID], nil }

func (v *Venue) ID() string { return v.id }

func (v *Venue) Layout() Layout { return v.layout.clone() }

// HolderOf returns the id of the active booking holding the seat, or "" when the seat is free.
func (v *Venue) HolderOf(seatID string) string { return v.seatHolders[seatID] }

func (v *Venue) AvailableStandingPlaces(sectorID string) int {
	capacity, _ := v.layout.StandingCapacity(sectorID)
	return capacity - v.standingTaken[sectorID]
}

// Bookings returns all bookings in booking order, cancelled ones included.
func (v *Venue) Bookings() []Booking {
	bookings := make([]Booking, len(v.bookings))
	for i, booking := range v.bookings {
		bookings[i] = booking.clone()
	}
	return bookings
}

func (v *Venue) apply(decision Decision) {
	if !decision.Changed {
		return
	}
	for _, change := range decision.Seats {
		if change.Holder == "" {
			delete(v.seatHolders, change.SeatID)
		} else {
			v.seatHolders[change.SeatID] = change.Holder
		}
	}
	for _, change := range decision.Standing {
		v.standingTaken[change.SectorID] = change.Taken
	}
	if position, exists := v.bookingIndex[decision.Booking.BookingID]; exists {
		v.bookings[position] = decision.Booking.clone()
	} else {
		v.add(decision.Booking.clone())
	}
}

// hold marks the places of a stored active booking as held, checking the invariants.
func (v *Venue) hold(booking Booking) error {
	for _, seat := range booking.Seats {
		if holder := v.seatHolders[seat]; !v.layout.HasSeat(seat) || holder != "" {
			return fmt.Errorf("invariant violated: seat %s cannot be held by %s (holder: %q)", seat, booking.BookingID, holder)
		}
		v.seatHolders[seat] = booking.BookingID
	}
	for _, places := range booking.Standing {
		capacity, standing := v.layout.StandingCapacity(places.SectorID)
		if taken := v.standingTaken[places.SectorID]; !standing || taken+places.Quantity > capacity {
			return fmt.Errorf("invariant violated: sector %s cannot hold %d more people", places.SectorID, places.Quantity)
		}
		v.standingTaken[places.SectorID] += places.Quantity
	}
	return nil
}

func (v *Venue) add(booking Booking) {
	v.bookingIndex[booking.BookingID] = len(v.bookings)
	v.bookings = append(v.bookings, booking)
}
