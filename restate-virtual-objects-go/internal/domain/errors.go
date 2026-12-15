// Package domain contains the venue aggregate: seats and standing places of a single event.
// It has no dependencies on Restate; the virtual object in package venueobject loads it,
// runs one command and stores the result.
package domain

import "fmt"

// ErrorKind is the broad category of a rejection; the API layer maps it to an HTTP status.
type ErrorKind string

const (
	KindInvalid  ErrorKind = "invalid"
	KindNotFound ErrorKind = "not_found"
	KindConflict ErrorKind = "conflict"
)

// Reason is the machine-readable reason of a rejection. It is part of the public API contract.
type Reason string

const (
	ReasonInvalidLayout           Reason = "INVALID_LAYOUT"
	ReasonInvalidRequest          Reason = "INVALID_REQUEST"
	ReasonUnknownSeats            Reason = "UNKNOWN_SEATS"
	ReasonUnknownSector           Reason = "UNKNOWN_SECTOR"
	ReasonVenueNotFound           Reason = "VENUE_NOT_FOUND"
	ReasonBookingNotFound         Reason = "BOOKING_NOT_FOUND"
	ReasonVenueAlreadyInitialized Reason = "VENUE_ALREADY_INITIALIZED"
	ReasonSeatsAlreadyTaken       Reason = "SEATS_ALREADY_TAKEN"
	ReasonNotEnoughStandingPlaces Reason = "NOT_ENOUGH_STANDING_PLACES"
	ReasonBookingIDConflict       Reason = "BOOKING_ID_CONFLICT"
	ReasonBookingCancelled        Reason = "BOOKING_CANCELLED"
)

var kindOfReason = map[Reason]ErrorKind{
	ReasonInvalidLayout:           KindInvalid,
	ReasonInvalidRequest:          KindInvalid,
	ReasonUnknownSeats:            KindInvalid,
	ReasonUnknownSector:           KindInvalid,
	ReasonVenueNotFound:           KindNotFound,
	ReasonBookingNotFound:         KindNotFound,
	ReasonVenueAlreadyInitialized: KindConflict,
	ReasonSeatsAlreadyTaken:       KindConflict,
	ReasonNotEnoughStandingPlaces: KindConflict,
	ReasonBookingIDConflict:       KindConflict,
	ReasonBookingCancelled:        KindConflict,
}

// Error means a business rule rejected a command. The venue is left unchanged.
type Error struct {
	Reason  Reason
	Message string
}

func (e *Error) Error() string { return e.Message }

// Kind tells whether the command was invalid, referred to something missing or conflicted with the state.
func (e *Error) Kind() ErrorKind { return kindOfReason[e.Reason] }

func reject(reason Reason, format string, args ...any) *Error {
	return &Error{Reason: reason, Message: fmt.Sprintf(format, args...)}
}
