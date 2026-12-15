package venueobject

import "github.com/paneq/venue-places-playground/restate-virtual-objects-go/internal/domain"

func venueView(venue *domain.Venue) VenueView {
	layout := venue.Layout()
	sectors := make([]SectorView, len(layout.Sectors))
	for i, sector := range layout.Sectors {
		sectors[i] = sectorView(venue, sector)
	}
	bookings := venue.Bookings()
	bookingViews := make([]BookingView, len(bookings))
	for i, booking := range bookings {
		bookingViews[i] = bookingView(booking)
	}
	return VenueView{VenueID: venue.ID(), Name: layout.Name, Sectors: sectors, Bookings: bookingViews}
}

func sectorView(venue *domain.Venue, sector domain.Sector) SectorView {
	view := SectorView{Kind: string(sector.Kind), ID: sector.ID, Name: sector.Name}
	if sector.Kind == domain.Standing {
		view.Capacity = sector.Capacity
		view.Available = venue.AvailableStandingPlaces(sector.ID)
		return view
	}
	view.Rows = make([]RowView, len(sector.Rows))
	for i, row := range sector.Rows {
		seats := make([]SeatView, row.Seats)
		for number := 1; number <= row.Seats; number++ {
			seat := SeatView{ID: domain.SeatID(sector.ID, row.Label, number), Number: number}
			if holder := venue.HolderOf(seat.ID); holder != "" {
				seat.BookingID = &holder
			} else {
				view.Available++
			}
			seats[number-1] = seat
		}
		view.Capacity += row.Seats
		view.Rows[i] = RowView{Label: row.Label, Seats: seats}
	}
	return view
}

func bookingView(booking domain.Booking) BookingView {
	standing := make([]StandingPlaces, len(booking.Standing))
	for i, places := range booking.Standing {
		standing[i] = StandingPlaces{SectorID: places.SectorID, Quantity: places.Quantity}
	}
	seats := append(make([]string, 0, len(booking.Seats)), booking.Seats...)
	return BookingView{
		BookingID: booking.BookingID,
		Customer:  booking.Customer,
		Seats:     seats,
		Standing:  standing,
		Status:    string(booking.Status),
	}
}
