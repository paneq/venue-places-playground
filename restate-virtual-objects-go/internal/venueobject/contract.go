package venueobject

import "github.com/paneq/venue-places-playground/restate-virtual-objects-go/internal/domain"

// JSON contract of the HTTP API. Both backends (this Restate service and the Cloudflare Worker)
// expose exactly the same shapes, documented in ../../../docs/api.md.

type LayoutRequest struct {
	Name    string          `json:"name"`
	Sectors []SectorRequest `json:"sectors"`
}

type SectorRequest struct {
	Kind     string       `json:"kind"`
	ID       string       `json:"id"`
	Name     string       `json:"name"`
	Rows     []RowRequest `json:"rows,omitempty"`
	Capacity int          `json:"capacity,omitempty"`
}

type RowRequest struct {
	Label string `json:"label"`
	Seats int    `json:"seats"`
}

type BookRequest struct {
	BookingID string           `json:"bookingId"`
	Customer  string           `json:"customer"`
	Seats     []string         `json:"seats,omitempty"`
	Standing  []StandingPlaces `json:"standing,omitempty"`
}

type StandingPlaces struct {
	SectorID string `json:"sectorId"`
	Quantity int    `json:"quantity"`
}

type CancelRequest struct {
	BookingID string `json:"bookingId"`
}

type VenueView struct {
	VenueID string       `json:"venueId"`
	Name    string       `json:"name"`
	Sectors []SectorView `json:"sectors"`
	// All bookings in booking order, cancelled ones included.
	Bookings []BookingView `json:"bookings"`
}

// SectorView describes a seated sector (with Rows) or a standing one (without).
type SectorView struct {
	Kind      string    `json:"kind"`
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Capacity  int       `json:"capacity"`
	Available int       `json:"available"`
	Rows      []RowView `json:"rows,omitempty"`
}

type RowView struct {
	Label string     `json:"label"`
	Seats []SeatView `json:"seats"`
}

type SeatView struct {
	ID     string `json:"id"`
	Number int    `json:"number"`
	// Booking holding the seat, null when free.
	BookingID *string `json:"bookingId"`
}

type BookingView struct {
	BookingID string           `json:"bookingId"`
	Customer  string           `json:"customer"`
	Seats     []string         `json:"seats"`
	Standing  []StandingPlaces `json:"standing"`
	Status    string           `json:"status"`
}

func (r LayoutRequest) toDomain() domain.LayoutInput {
	sectors := make([]domain.SectorInput, len(r.Sectors))
	for i, sector := range r.Sectors {
		rows := make([]domain.RowInput, len(sector.Rows))
		for j, row := range sector.Rows {
			rows[j] = domain.RowInput{Label: row.Label, Seats: row.Seats}
		}
		sectors[i] = domain.SectorInput{Kind: sector.Kind, ID: sector.ID, Name: sector.Name, Rows: rows, Capacity: sector.Capacity}
	}
	return domain.LayoutInput{Name: r.Name, Sectors: sectors}
}

func (r BookRequest) toDomain() domain.BookingRequest {
	standing := make([]domain.StandingPlaces, len(r.Standing))
	for i, places := range r.Standing {
		standing[i] = domain.StandingPlaces{SectorID: places.SectorID, Quantity: places.Quantity}
	}
	return domain.BookingRequest{BookingID: r.BookingID, Customer: r.Customer, Seats: r.Seats, Standing: standing}
}
