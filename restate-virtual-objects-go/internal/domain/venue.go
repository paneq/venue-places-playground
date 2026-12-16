package domain

import "fmt"

// Venue is a whole venue in memory, rebuilt from its layout and all its bookings, to show it:
// who holds each seat, how many standing places are left, all bookings in booking order.
type Venue struct {
	id            string
	layout        Layout
	seatHolders   map[string]string // held seats only: seat id → id of the active booking holding it
	standingTaken map[string]int    // standing sector id → places held by active bookings
	bookings      []Booking         // all bookings in booking order, cancelled ones included
}

// NewVenue returns an initialized venue without bookings.
func NewVenue(id string, layout Layout) *Venue {
	return &Venue{id: id, layout: layout, seatHolders: map[string]string{}, standingTaken: map[string]int{}}
}

// Restore rebuilds a venue from its layout and all its bookings in booking order. It fails when the
// bookings break an invariant, which means the stored state is corrupted.
func Restore(id string, layout Layout, bookings []Booking) (*Venue, error) {
	v := NewVenue(id, layout)
	seen := make(map[string]bool, len(bookings))
	for _, booking := range bookings {
		if seen[booking.BookingID] {
			return nil, fmt.Errorf("invariant violated: booking %s stored twice", booking.BookingID)
		}
		seen[booking.BookingID] = true
		if booking.Status == Active {
			if err := v.hold(booking); err != nil {
				return nil, err
			}
		}
		v.bookings = append(v.bookings, booking.clone())
	}
	return v, nil
}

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

// hold marks the places of an active booking as held, checking the invariants.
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
