package venueobject

import (
	"cmp"
	"slices"
	"strings"

	restate "github.com/restatedev/sdk-go"

	"github.com/paneq/venue-places-playground/restate-virtual-objects-go/internal/domain"
)

// The venue is kept in the virtual object's K/V state, one small entry per thing:
//
//	layout             the layout, written once by initialize
//	booking/{id}       a booking, with its number in booking order
//	bookingCount       how many bookings were made, to number the next one
//	seat/{seatId}      id of the booking holding the seat; no entry when the seat is free
//	standing/{sector}  places taken in a standing sector
//
// Commands read and write only the entries of the booking, seats and sectors they touch, so their cost
// does not grow with the number of bookings. getState builds the whole venue from the layout and the
// bookings alone: each command writes exactly one booking entry, so even while a command is running
// (getState is a shared handler) the bookings it reads describe the venue after some sequence of commands.
const (
	layoutKey         = "layout"
	bookingCountKey   = "bookingCount"
	bookingKeyPrefix  = "booking/"
	seatKeyPrefix     = "seat/"
	standingKeyPrefix = "standing/"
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
	Number    int                    `json:"number"`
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

// readBooking returns the stored booking with the id, nil when there is none.
func readBooking(ctx restate.ObjectSharedContext, bookingID string) (*storedBooking, error) {
	stored, err := restate.Get[*storedBooking](ctx, bookingKeyPrefix+bookingID)
	if err != nil {
		return nil, err
	}
	return stored, nil
}

// readSeatHolders returns the booking holding each of the seats; free seats are left out.
func readSeatHolders(ctx restate.ObjectSharedContext, seats []string) (map[string]string, error) {
	holders := make(map[string]string, len(seats))
	for _, seat := range seats {
		holder, err := restate.Get[string](ctx, seatKeyPrefix+seat)
		if err != nil {
			return nil, err
		}
		if holder != "" {
			holders[seat] = holder
		}
	}
	return holders, nil
}

// readStandingTaken returns the places taken in the standing sector of each of the places.
func readStandingTaken(ctx restate.ObjectSharedContext, places []domain.StandingPlaces) (map[string]int, error) {
	taken := make(map[string]int, len(places))
	for _, p := range places {
		count, err := restate.Get[int](ctx, standingKeyPrefix+p.SectorID)
		if err != nil {
			return nil, err
		}
		taken[p.SectorID] = count
	}
	return taken, nil
}

// save stores what a command decided. number is the booking's place in booking order; 0 for a new booking,
// which gets the next number.
func save(ctx restate.ObjectContext, decision domain.Decision, number int) error {
	if number == 0 {
		count, err := restate.Get[int](ctx, bookingCountKey)
		if err != nil {
			return err
		}
		number = count + 1
		restate.Set(ctx, bookingCountKey, number)
	}
	restate.Set(ctx, bookingKeyPrefix+decision.Booking.BookingID, toStoredBooking(decision.Booking, number))
	for _, change := range decision.Seats {
		if change.Holder == "" {
			restate.Clear(ctx, seatKeyPrefix+change.SeatID)
		} else {
			restate.Set(ctx, seatKeyPrefix+change.SeatID, change.Holder)
		}
	}
	for _, change := range decision.Standing {
		restate.Set(ctx, standingKeyPrefix+change.SectorID, change.Taken)
	}
	return nil
}

// loadLayout returns nil when the venue was not initialized.
func loadLayout(ctx restate.ObjectSharedContext) (*domain.Layout, error) {
	stored, err := restate.Get[*storedLayout](ctx, layoutKey)
	if err != nil {
		return nil, err
	}
	if stored == nil {
		return nil, nil
	}
	layout := stored.toDomain()
	return &layout, nil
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

// loadVenue loads the whole venue: the layout and every booking. Reads only, for showing the venue.
func loadVenue(ctx restate.ObjectSharedContext, layout domain.Layout) (*domain.Venue, error) {
	keys, err := restate.Keys(ctx)
	if err != nil {
		return nil, err
	}
	var stored []storedBooking
	for _, key := range keys {
		if !strings.HasPrefix(key, bookingKeyPrefix) {
			continue
		}
		booking, err := restate.Get[storedBooking](ctx, key)
		if err != nil {
			return nil, err
		}
		stored = append(stored, booking)
	}
	slices.SortFunc(stored, func(a, b storedBooking) int { return cmp.Compare(a.Number, b.Number) })
	bookings := make([]domain.Booking, len(stored))
	for i, booking := range stored {
		bookings[i] = booking.toDomain()
	}
	return domain.Restore(restate.Key(ctx), layout, bookings)
}

func (l storedLayout) toDomain() domain.Layout {
	sectors := make([]domain.Sector, len(l.Sectors))
	for i, sector := range l.Sectors {
		var rows []domain.Row
		for _, row := range sector.Rows {
			rows = append(rows, domain.Row{Label: row.Label, Seats: row.Seats})
		}
		sectors[i] = domain.Sector{
			Kind: domain.SectorKind(sector.Kind), ID: sector.ID, Name: sector.Name, Rows: rows, Capacity: sector.Capacity,
		}
	}
	return domain.Layout{Name: l.Name, Sectors: sectors}
}

// domainBooking converts a stored booking, nil when there is none.
func domainBooking(stored *storedBooking) *domain.Booking {
	if stored == nil {
		return nil
	}
	booking := stored.toDomain()
	return &booking
}

func (b storedBooking) toDomain() domain.Booking {
	standing := make([]domain.StandingPlaces, len(b.Standing))
	for i, places := range b.Standing {
		standing[i] = domain.StandingPlaces{SectorID: places.SectorID, Quantity: places.Quantity}
	}
	return domain.Booking{
		BookingID: b.BookingID,
		Customer:  b.Customer,
		Seats:     b.Seats,
		Standing:  standing,
		Status:    domain.BookingStatus(b.Status),
	}
}

func toStoredBooking(booking domain.Booking, number int) storedBooking {
	standing := make([]storedStandingPlaces, len(booking.Standing))
	for i, places := range booking.Standing {
		standing[i] = storedStandingPlaces{SectorID: places.SectorID, Quantity: places.Quantity}
	}
	return storedBooking{
		Number:    number,
		BookingID: booking.BookingID,
		Customer:  booking.Customer,
		Seats:     append([]string{}, booking.Seats...),
		Standing:  standing,
		Status:    string(booking.Status),
	}
}
