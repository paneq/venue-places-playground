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

const maxCustomerLength = 100

var bookingIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// ValidateBooking checks a booking request against the layout alone: ids, customer, duplicates,
// quantities, and that every seat and standing sector exists. It returns the booking to make.
// Whether the places are free is decided by Book.
func ValidateBooking(layout Layout, request BookingRequest) (Booking, error) {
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
		if !layout.HasSeat(seat) {
			unknownSeats = append(unknownSeats, seat)
		}
	}
	if len(unknownSeats) > 0 {
		return Booking{}, reject(ReasonUnknownSeats, "unknown seats: %s", strings.Join(unknownSeats, ", "))
	}
	for _, places := range request.Standing {
		if _, standing := layout.StandingCapacity(places.SectorID); !standing {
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

// checkRepeated accepts a request repeating an active booking with the same content.
func checkRepeated(existing, requested Booking) error {
	if existing.Status == Cancelled {
		return reject(ReasonBookingCancelled, "booking %s was cancelled, use a new bookingId", existing.BookingID)
	}
	if !sameContent(existing, requested) {
		return reject(ReasonBookingIDConflict, "bookingId %s is already used by a different booking", existing.BookingID)
	}
	return nil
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
