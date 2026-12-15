package domain

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

type StandingPlaces struct {
	SectorID string
	Quantity int
}

type BookingRequest struct {
	BookingID string
	Customer  string
	Seats     []string
	Standing  []StandingPlaces
}

type BookingStatus string

const (
	Active    BookingStatus = "active"
	Cancelled BookingStatus = "cancelled"
)

type Booking struct {
	BookingID string
	Customer  string
	Seats     []string
	Standing  []StandingPlaces
	Status    BookingStatus
}

// Outcome tells which booking a command affected and whether the state changed
// (false when the command repeated one that had already succeeded).
type Outcome struct {
	Booking Booking
	Changed bool
}

const maxCustomerLength = 100

var bookingIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// Venue holds the places of a single event. The aggregate guarantees that a seat is held
// by at most one active booking and that a standing sector never holds more people than its capacity.
//
// It does no I/O: the virtual object loads it, runs one command and stores the result.
// Commands check every rule before mutating anything, so a rejected command (*Error)
// leaves the venue untouched.
type Venue struct {
	id               string
	layout           Layout
	seatHolders      map[string]string // every seat of the layout → id of the active booking holding it, "" when free
	standingCapacity map[string]int
	standingTaken    map[string]int // standing sector id → places held by active bookings
	bookings         []Booking      // all bookings in booking order; cancelled ones stay, so their ids cannot be reused
	bookingIndex     map[string]int // booking id → position in bookings
}

func newVenue(id string, layout Layout) *Venue {
	v := &Venue{
		id:               id,
		layout:           layout,
		seatHolders:      map[string]string{},
		standingCapacity: map[string]int{},
		standingTaken:    map[string]int{},
		bookingIndex:     map[string]int{},
	}
	for _, sector := range layout.Sectors {
		switch sector.Kind {
		case Seated:
			for _, row := range sector.Rows {
				for number := 1; number <= row.Seats; number++ {
					v.seatHolders[SeatID(sector.ID, row.Label, number)] = ""
				}
			}
		case Standing:
			v.standingCapacity[sector.ID] = sector.Capacity
			v.standingTaken[sector.ID] = 0
		}
	}
	return v
}

// Restore rebuilds a venue from stored state: its layout and all bookings in booking order.
// It fails when the bookings break an invariant, which means the stored state is corrupted.
func Restore(id string, layout Layout, bookings []Booking) (*Venue, error) {
	v := newVenue(id, layout)
	for _, booking := range bookings {
		if _, exists := v.bookingIndex[booking.BookingID]; exists {
			return nil, fmt.Errorf("invariant violated: booking %s stored twice", booking.BookingID)
		}
		if booking.Status == Active {
			if err := v.hold(booking); err != nil {
				return nil, err
			}
		}
		v.add(booking)
	}
	return v, nil
}

// Initialize handles the Initialize command. Repeating it with the same layout is a no-op;
// a different layout is rejected.
func Initialize(existing *Venue, id string, input LayoutInput) (venue *Venue, changed bool, err error) {
	layout, err := ValidateLayout(input)
	if err != nil {
		return nil, false, err
	}
	if existing == nil {
		return newVenue(id, layout), true, nil
	}
	if existing.layout.Equal(layout) {
		return existing, false, nil
	}
	return nil, false, reject(ReasonVenueAlreadyInitialized, "venue %s is already initialized with a different layout", id)
}

// RequireVenue rejects commands sent to a venue that was not initialized.
func RequireVenue(venue *Venue, id string) (*Venue, error) {
	if venue == nil {
		return nil, reject(ReasonVenueNotFound, "venue %s does not exist, initialize it first", id)
	}
	return venue, nil
}

// Book books seats and/or standing places, all or nothing. Repeating a successful booking with the
// same bookingId and content is a no-op that returns the existing booking.
func (v *Venue) Book(request BookingRequest) (Outcome, error) {
	booking, err := v.toBooking(request)
	if err != nil {
		return Outcome{}, err
	}
	if position, exists := v.bookingIndex[booking.BookingID]; exists {
		existing, err := repeatedBooking(v.bookings[position], booking)
		if err != nil {
			return Outcome{}, err
		}
		return Outcome{Booking: existing.clone(), Changed: false}, nil
	}
	if err := v.ensureAvailable(booking); err != nil {
		return Outcome{}, err
	}
	if err := v.hold(booking); err != nil {
		return Outcome{}, err
	}
	v.add(booking)
	return Outcome{Booking: booking.clone(), Changed: true}, nil
}

// Cancel cancels a booking and frees all its places. Cancelling a cancelled booking is a no-op.
func (v *Venue) Cancel(bookingID string) (Outcome, error) {
	position, exists := v.bookingIndex[bookingID]
	if !exists {
		return Outcome{}, reject(ReasonBookingNotFound, "booking %s does not exist", bookingID)
	}
	booking := v.bookings[position]
	if booking.Status == Cancelled {
		return Outcome{Booking: booking.clone(), Changed: false}, nil
	}
	v.release(booking)
	booking.Status = Cancelled
	v.bookings[position] = booking
	return Outcome{Booking: booking.clone(), Changed: true}, nil
}

func (v *Venue) ID() string { return v.id }

func (v *Venue) Layout() Layout { return v.layout.clone() }

// HolderOf returns the id of the active booking holding the seat, or "" when the seat is free.
func (v *Venue) HolderOf(seatID string) string { return v.seatHolders[seatID] }

func (v *Venue) AvailableStandingPlaces(sectorID string) int {
	return v.standingCapacity[sectorID] - v.standingTaken[sectorID]
}

// Bookings returns all bookings in booking order, cancelled ones included.
func (v *Venue) Bookings() []Booking {
	bookings := make([]Booking, len(v.bookings))
	for i, booking := range v.bookings {
		bookings[i] = booking.clone()
	}
	return bookings
}

func (v *Venue) toBooking(request BookingRequest) (Booking, error) {
	if !bookingIDPattern.MatchString(request.BookingID) {
		return Booking{}, invalidRequest(`bookingId must be 1-64 letters, digits, "-" or "_"`)
	}
	customer := strings.TrimSpace(request.Customer)
	if customer == "" {
		return Booking{}, invalidRequest("customer must not be empty")
	}
	if utf8.RuneCountInString(customer) > maxCustomerLength {
		return Booking{}, invalidRequest("customer can have at most %d characters", maxCustomerLength)
	}
	if len(request.Seats) == 0 && len(request.Standing) == 0 {
		return Booking{}, invalidRequest("booking must contain at least one seat or standing place")
	}
	if duplicates := duplicatesIn(request.Seats); len(duplicates) > 0 {
		return Booking{}, invalidRequest("duplicate seats in request: %s", strings.Join(duplicates, ", "))
	}
	sectorIDs := make([]string, 0, len(request.Standing))
	for _, places := range request.Standing {
		if places.Quantity < 1 {
			return Booking{}, invalidRequest("quantity for sector %s must be a positive integer", places.SectorID)
		}
		sectorIDs = append(sectorIDs, places.SectorID)
	}
	if duplicates := duplicatesIn(sectorIDs); len(duplicates) > 0 {
		return Booking{}, invalidRequest("duplicate standing sectors in request: %s", strings.Join(duplicates, ", "))
	}

	var unknownSeats []string
	for _, seat := range request.Seats {
		if _, known := v.seatHolders[seat]; !known {
			unknownSeats = append(unknownSeats, seat)
		}
	}
	if len(unknownSeats) > 0 {
		return Booking{}, reject(ReasonUnknownSeats, "unknown seats: %s", strings.Join(unknownSeats, ", "))
	}
	for _, places := range request.Standing {
		if _, known := v.standingCapacity[places.SectorID]; !known {
			return Booking{}, reject(ReasonUnknownSector, "%s is not a standing sector of this venue", places.SectorID)
		}
	}

	return Booking{
		BookingID: request.BookingID,
		Customer:  customer,
		Seats:     slices.Clone(request.Seats),
		Standing:  slices.Clone(request.Standing),
		Status:    Active,
	}, nil
}

func repeatedBooking(existing, requested Booking) (Booking, error) {
	if existing.Status == Cancelled {
		return Booking{}, reject(ReasonBookingCancelled, "booking %s was cancelled, use a new bookingId", existing.BookingID)
	}
	if !sameContent(existing, requested) {
		return Booking{}, reject(ReasonBookingIDConflict, "bookingId %s is already used by a different booking", existing.BookingID)
	}
	return existing, nil
}

func (v *Venue) ensureAvailable(booking Booking) error {
	var taken []string
	for _, seat := range booking.Seats {
		if v.seatHolders[seat] != "" {
			taken = append(taken, seat)
		}
	}
	if len(taken) > 0 {
		return reject(ReasonSeatsAlreadyTaken, "seats already taken: %s", strings.Join(taken, ", "))
	}
	for _, places := range booking.Standing {
		if available := v.AvailableStandingPlaces(places.SectorID); places.Quantity > available {
			return reject(ReasonNotEnoughStandingPlaces, "sector %s has %d standing places left, requested %d",
				places.SectorID, available, places.Quantity)
		}
	}
	return nil
}

// hold marks the booking's places as held. Commands validate first, so a failure here means corrupted state.
func (v *Venue) hold(booking Booking) error {
	for _, seat := range booking.Seats {
		holder, known := v.seatHolders[seat]
		if !known || holder != "" {
			return fmt.Errorf("invariant violated: seat %s cannot be held by %s (holder: %q)", seat, booking.BookingID, holder)
		}
		v.seatHolders[seat] = booking.BookingID
	}
	for _, places := range booking.Standing {
		capacity, known := v.standingCapacity[places.SectorID]
		taken := v.standingTaken[places.SectorID]
		if !known || taken+places.Quantity > capacity {
			return fmt.Errorf("invariant violated: sector %s cannot hold %d more people", places.SectorID, places.Quantity)
		}
		v.standingTaken[places.SectorID] = taken + places.Quantity
	}
	return nil
}

func (v *Venue) release(booking Booking) {
	for _, seat := range booking.Seats {
		v.seatHolders[seat] = ""
	}
	for _, places := range booking.Standing {
		v.standingTaken[places.SectorID] -= places.Quantity
	}
}

func (v *Venue) add(booking Booking) {
	v.bookingIndex[booking.BookingID] = len(v.bookings)
	v.bookings = append(v.bookings, booking)
}

func (b Booking) clone() Booking {
	b.Seats = slices.Clone(b.Seats)
	b.Standing = slices.Clone(b.Standing)
	return b
}

func sameContent(a, b Booking) bool {
	places := func(booking Booking) []string {
		keys := make([]string, len(booking.Standing))
		for i, p := range booking.Standing {
			keys[i] = fmt.Sprintf("%s:%d", p.SectorID, p.Quantity)
		}
		return keys
	}
	return a.Customer == b.Customer && sameItems(a.Seats, b.Seats) && sameItems(places(a), places(b))
}

func sameItems(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	sortedA, sortedB := slices.Clone(a), slices.Clone(b)
	slices.Sort(sortedA)
	slices.Sort(sortedB)
	return slices.Equal(sortedA, sortedB)
}

// duplicatesIn returns values occurring more than once, each reported once, in order of first repetition.
func duplicatesIn(values []string) []string {
	seen := make(map[string]bool, len(values))
	reported := map[string]bool{}
	var duplicates []string
	for _, value := range values {
		if seen[value] && !reported[value] {
			duplicates = append(duplicates, value)
			reported[value] = true
		}
		seen[value] = true
	}
	return duplicates
}

func invalidRequest(format string, args ...any) error {
	return reject(ReasonInvalidRequest, format, args...)
}
