package venueobject

import (
	restate "github.com/restatedev/sdk-go"

	"github.com/paneq/venue-places-playground/restate-virtual-objects-go/internal/domain"
)

// The venue is stored in the virtual object's K/V state under two keys: the layout (written once by
// initialize) and the list of bookings. Seat occupancy and standing counters are derived from active
// bookings on load. Every command writes a single key, so the shared getState handler, which may run
// concurrently with a command, never observes a half-applied change.
const (
	layoutKey   = "layout"
	bookingsKey = "bookings"
)

type storedLayout struct {
	Name    string         `json:"name"`
	Sectors []storedSector `json:"sectors"`
}

type storedSector struct {
	Kind     string      `json:"kind"`
	ID       string      `json:"id"`
	Name     string      `json:"name"`
	Rows     []storedRow `json:"rows,omitempty"`
	Capacity int         `json:"capacity,omitempty"`
}

type storedRow struct {
	Label string `json:"label"`
	Seats int    `json:"seats"`
}

type storedBooking struct {
	BookingID string                 `json:"bookingId"`
	Customer  string                 `json:"customer"`
	Seats     []string               `json:"seats"`
	Standing  []storedStandingPlaces `json:"standing"`
	Status    string                 `json:"status"`
}

type storedStandingPlaces struct {
	SectorID string `json:"sectorId"`
	Quantity int    `json:"quantity"`
}

// loadVenue returns nil when the venue was not initialized.
func loadVenue(ctx restate.ObjectSharedContext) (*domain.Venue, error) {
	layout, getErr := restate.Get[*storedLayout](ctx, layoutKey)
	if getErr != nil {
		return nil, getErr
	}
	if layout == nil {
		return nil, nil
	}
	bookings, getErr := restate.Get[[]storedBooking](ctx, bookingsKey)
	if getErr != nil {
		return nil, getErr
	}
	return domain.Restore(restate.Key(ctx), layout.toDomain(), toDomainBookings(bookings))
}

func saveLayout(ctx restate.ObjectContext, layout domain.Layout) {
	sectors := make([]storedSector, len(layout.Sectors))
	for i, sector := range layout.Sectors {
		rows := make([]storedRow, len(sector.Rows))
		for j, row := range sector.Rows {
			rows[j] = storedRow{Label: row.Label, Seats: row.Seats}
		}
		sectors[i] = storedSector{Kind: string(sector.Kind), ID: sector.ID, Name: sector.Name, Rows: rows, Capacity: sector.Capacity}
	}
	restate.Set(ctx, layoutKey, storedLayout{Name: layout.Name, Sectors: sectors})
}

func saveBookings(ctx restate.ObjectContext, bookings []domain.Booking) {
	stored := make([]storedBooking, len(bookings))
	for i, booking := range bookings {
		standing := make([]storedStandingPlaces, len(booking.Standing))
		for j, places := range booking.Standing {
			standing[j] = storedStandingPlaces{SectorID: places.SectorID, Quantity: places.Quantity}
		}
		stored[i] = storedBooking{
			BookingID: booking.BookingID,
			Customer:  booking.Customer,
			Seats:     booking.Seats,
			Standing:  standing,
			Status:    string(booking.Status),
		}
	}
	restate.Set(ctx, bookingsKey, stored)
}

func (l storedLayout) toDomain() domain.Layout {
	sectors := make([]domain.Sector, len(l.Sectors))
	for i, sector := range l.Sectors {
		var rows []domain.Row
		for _, row := range sector.Rows {
			rows = append(rows, domain.Row{Label: row.Label, Seats: row.Seats})
		}
		sectors[i] = domain.Sector{Kind: domain.SectorKind(sector.Kind), ID: sector.ID, Name: sector.Name, Rows: rows, Capacity: sector.Capacity}
	}
	return domain.Layout{Name: l.Name, Sectors: sectors}
}

func toDomainBookings(stored []storedBooking) []domain.Booking {
	bookings := make([]domain.Booking, len(stored))
	for i, booking := range stored {
		standing := make([]domain.StandingPlaces, len(booking.Standing))
		for j, places := range booking.Standing {
			standing[j] = domain.StandingPlaces{SectorID: places.SectorID, Quantity: places.Quantity}
		}
		bookings[i] = domain.Booking{
			BookingID: booking.BookingID,
			Customer:  booking.Customer,
			Seats:     booking.Seats,
			Standing:  standing,
			Status:    domain.BookingStatus(booking.Status),
		}
	}
	return bookings
}
