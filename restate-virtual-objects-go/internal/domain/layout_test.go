package domain

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"
)

func standingSector(id string, capacity int) SectorInput {
	return SectorInput{Kind: "standing", ID: id, Name: "Sector " + id, Capacity: capacity}
}

func layoutWith(sectors ...SectorInput) LayoutInput {
	return LayoutInput{Name: "Arena", Sectors: sectors}
}

func TestValidateLayoutAcceptsSeatedAndStandingSectorsAndTrimsNames(t *testing.T) {
	layout, err := ValidateLayout(LayoutInput{
		Name: "  Arena  ",
		Sectors: []SectorInput{
			{Kind: "seated", ID: "A", Name: " Sector A ", Rows: []RowInput{{Label: "1", Seats: 2}}},
			{Kind: "standing", ID: "FLOOR", Name: "Floor", Capacity: 1000},
		},
	})

	require.NoError(t, err)
	require.Equal(t, Layout{
		Name: "Arena",
		Sectors: []Sector{
			{Kind: Seated, ID: "A", Name: "Sector A", Rows: []Row{{Label: "1", Seats: 2}}},
			{Kind: Standing, ID: "FLOOR", Name: "Floor", Capacity: 1000},
		},
	}, layout)
}

func TestValidateLayoutRejectsInvalidLayouts(t *testing.T) {
	tests := []struct {
		name    string
		input   LayoutInput
		message string
	}{
		{"an empty venue name", LayoutInput{Name: "  ", Sectors: []SectorInput{standingSector("A", 10)}},
			"venue name must not be empty"},
		{"no sectors", layoutWith(), "layout must contain at least one sector"},
		{"a sector id with a dash", layoutWith(standingSector("A-1", 10)),
			`sector id "A-1" must be 1-16 letters, digits or "_"`},
		{"duplicate sector ids", layoutWith(standingSector("A", 10), standingSector("A", 10)),
			`duplicate sector id "A"`},
		{"an unknown sector kind", layoutWith(SectorInput{Kind: "vip", ID: "V", Name: "VIP"}),
			`sector V has unknown kind "vip", expected "seated" or "standing"`},
		{"a sector without a name", layoutWith(SectorInput{Kind: "standing", ID: "A", Capacity: 10}),
			"name of sector A must not be empty"},
		{"a seated sector without rows", layoutWith(SectorInput{Kind: "seated", ID: "S", Name: "S"}),
			"seated sector S must have at least one row"},
		{"duplicate row labels",
			layoutWith(SectorInput{Kind: "seated", ID: "S", Name: "S", Rows: []RowInput{{"1", 1}, {"1", 2}}}),
			`duplicate row label "1" in sector S`},
		{"a row label with a dash",
			layoutWith(SectorInput{Kind: "seated", ID: "S", Name: "S", Rows: []RowInput{{"1-2", 1}}}),
			`row label "1-2" in sector S must be 1-8 letters, digits or "_"`},
		{"a row without seats",
			layoutWith(SectorInput{Kind: "seated", ID: "S", Name: "S", Rows: []RowInput{{"1", 0}}}),
			fmt.Sprintf("row 1 in sector S must have between 1 and %d seats", MaxSeatsPerRow)},
		{"a standing sector without capacity", layoutWith(SectorInput{Kind: "standing", ID: "F", Name: "Floor"}),
			fmt.Sprintf("capacity of sector F must be an integer between 1 and %d", MaxStandingCapacity)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, err := ValidateLayout(test.input)

			requireRejection(t, err, ReasonInvalidLayout, test.message)
		})
	}
}

func TestValidateLayoutLimitsTheTotalNumberOfSeats(t *testing.T) {
	rows := make([]RowInput, MaxRowsPerSector)
	for i := range rows {
		rows[i] = RowInput{Label: fmt.Sprintf("R%d", i), Seats: MaxSeatsPerRow}
	}
	oneSeatTooMany := layoutWith(
		SectorInput{Kind: "seated", ID: "A", Name: "A", Rows: rows},
		SectorInput{Kind: "seated", ID: "B", Name: "B", Rows: []RowInput{{"1", 1}}},
	)

	_, err := ValidateLayout(oneSeatTooMany)

	requireRejection(t, err, ReasonInvalidLayout,
		fmt.Sprintf("layout can contain at most %d seats, got %d", MaxTotalSeats, MaxTotalSeats+1))
}

func TestLayoutHasSeat(t *testing.T) {
	layout := arenaLayout(t) // sector A: row 1 with 3 seats, row 2 with 2 seats; standing sector FLOOR

	for seat, exists := range map[string]bool{
		"A-1-1": true, "A-1-3": true, "A-2-2": true,
		"A-1-4": false, "A-2-3": false, "A-1-0": false, "A-3-1": false, "B-1-1": false,
		"A-1-01": false, "A-1-+1": false, "A-1": false, "A-1-1-1": false, "FLOOR-1-1": false, "": false,
	} {
		require.Equal(t, exists, layout.HasSeat(seat), seat)
	}
}

func TestLayoutStandingCapacity(t *testing.T) {
	layout := arenaLayout(t)

	capacity, standing := layout.StandingCapacity("FLOOR")
	_, seatedIsStanding := layout.StandingCapacity("A")

	require.Equal(t, 5, capacity)
	require.True(t, standing)
	require.False(t, seatedIsStanding)
}
