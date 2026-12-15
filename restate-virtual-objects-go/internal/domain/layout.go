package domain

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Limits of a layout. They keep a venue small enough to be loaded by every command.
const (
	MaxNameLength       = 100
	MaxSectors          = 50
	MaxRowsPerSector    = 100
	MaxSeatsPerRow      = 100
	MaxTotalSeats       = 10_000
	MaxStandingCapacity = 100_000
)

var (
	sectorIDPattern = regexp.MustCompile(`^[A-Za-z0-9_]{1,16}$`)
	rowLabelPattern = regexp.MustCompile(`^[A-Za-z0-9_]{1,8}$`)
)

// LayoutInput is a layout as submitted by a client, not validated yet.
type LayoutInput struct {
	Name    string
	Sectors []SectorInput
}

type SectorInput struct {
	Kind     string
	ID       string
	Name     string
	Rows     []RowInput // used by seated sectors only
	Capacity int        // used by standing sectors only
}

type RowInput struct {
	Label string
	Seats int
}

type SectorKind string

const (
	Seated   SectorKind = "seated"
	Standing SectorKind = "standing"
)

// Layout is the validated layout of a venue. It never changes after the venue is initialized.
type Layout struct {
	Name    string
	Sectors []Sector
}

// Sector is either seated (numbered chairs in Rows: one booking at a time can hold a seat)
// or standing (only the number of people is limited, by Capacity).
type Sector struct {
	Kind     SectorKind
	ID       string
	Name     string
	Rows     []Row // seated sectors only
	Capacity int   // standing sectors only
}

// Row is a row of chairs numbered 1..Seats.
type Row struct {
	Label string
	Seats int
}

// SeatID builds seat ids like "A-3-12" (sector A, row 3, seat 12).
// Sector ids and row labels cannot contain "-", so ids are unambiguous.
func SeatID(sectorID, rowLabel string, number int) string {
	return fmt.Sprintf("%s-%s-%d", sectorID, rowLabel, number)
}

// HasSeat reports whether a seat id names a seat of the layout.
func (l Layout) HasSeat(seatID string) bool {
	parts := strings.Split(seatID, "-")
	if len(parts) != 3 {
		return false
	}
	sectorID, rowLabel, numberText := parts[0], parts[1], parts[2]
	number, err := strconv.Atoi(numberText)
	if err != nil || strconv.Itoa(number) != numberText {
		return false // not a number, or not written the way SeatID writes it (e.g. "07")
	}
	for _, sector := range l.Sectors {
		if sector.ID != sectorID || sector.Kind != Seated {
			continue
		}
		for _, row := range sector.Rows {
			if row.Label == rowLabel {
				return number >= 1 && number <= row.Seats
			}
		}
	}
	return false
}

// StandingCapacity returns the capacity of a standing sector; ok is false when the layout has no
// standing sector with this id.
func (l Layout) StandingCapacity(sectorID string) (capacity int, ok bool) {
	for _, sector := range l.Sectors {
		if sector.ID == sectorID && sector.Kind == Standing {
			return sector.Capacity, true
		}
	}
	return 0, false
}

// SeatCount is the number of seats in a seated sector, 0 for a standing one.
func (s Sector) SeatCount() int {
	count := 0
	for _, row := range s.Rows {
		count += row.Seats
	}
	return count
}

// Equal reports whether two validated layouts are identical.
func (l Layout) Equal(other Layout) bool {
	return l.Name == other.Name && slices.EqualFunc(l.Sectors, other.Sectors, func(a, b Sector) bool {
		return a.Kind == b.Kind && a.ID == b.ID && a.Name == b.Name && a.Capacity == b.Capacity && slices.Equal(a.Rows, b.Rows)
	})
}

func (l Layout) clone() Layout {
	sectors := make([]Sector, len(l.Sectors))
	for i, sector := range l.Sectors {
		sector.Rows = slices.Clone(sector.Rows)
		sectors[i] = sector
	}
	return Layout{Name: l.Name, Sectors: sectors}
}

// ValidateLayout checks a layout and normalizes it (trims names). Rejections have reason INVALID_LAYOUT.
func ValidateLayout(input LayoutInput) (Layout, error) {
	name, err := requireText(input.Name, "venue name")
	if err != nil {
		return Layout{}, err
	}
	if len(input.Sectors) == 0 {
		return Layout{}, invalidLayout("layout must contain at least one sector")
	}
	if len(input.Sectors) > MaxSectors {
		return Layout{}, invalidLayout("layout can contain at most %d sectors", MaxSectors)
	}

	sectorIDs := make(map[string]bool, len(input.Sectors))
	sectors := make([]Sector, 0, len(input.Sectors))
	totalSeats := 0
	for _, in := range input.Sectors {
		if !sectorIDPattern.MatchString(in.ID) {
			return Layout{}, invalidLayout(`sector id "%s" must be 1-16 letters, digits or "_"`, in.ID)
		}
		if sectorIDs[in.ID] {
			return Layout{}, invalidLayout(`duplicate sector id "%s"`, in.ID)
		}
		sectorIDs[in.ID] = true
		sector, err := validateSector(in)
		if err != nil {
			return Layout{}, err
		}
		totalSeats += sector.SeatCount()
		sectors = append(sectors, sector)
	}
	if totalSeats > MaxTotalSeats {
		return Layout{}, invalidLayout("layout can contain at most %d seats, got %d", MaxTotalSeats, totalSeats)
	}
	return Layout{Name: name, Sectors: sectors}, nil
}

func validateSector(in SectorInput) (Sector, error) {
	name, err := requireText(in.Name, "name of sector "+in.ID)
	if err != nil {
		return Sector{}, err
	}
	switch SectorKind(in.Kind) {
	case Seated:
		rows, err := validateRows(in.ID, in.Rows)
		if err != nil {
			return Sector{}, err
		}
		return Sector{Kind: Seated, ID: in.ID, Name: name, Rows: rows}, nil
	case Standing:
		if in.Capacity < 1 || in.Capacity > MaxStandingCapacity {
			return Sector{}, invalidLayout("capacity of sector %s must be an integer between 1 and %d", in.ID, MaxStandingCapacity)
		}
		return Sector{Kind: Standing, ID: in.ID, Name: name, Capacity: in.Capacity}, nil
	default:
		return Sector{}, invalidLayout(`sector %s has unknown kind "%s", expected "seated" or "standing"`, in.ID, in.Kind)
	}
}

func validateRows(sectorID string, input []RowInput) ([]Row, error) {
	if len(input) == 0 {
		return nil, invalidLayout("seated sector %s must have at least one row", sectorID)
	}
	if len(input) > MaxRowsPerSector {
		return nil, invalidLayout("seated sector %s can have at most %d rows", sectorID, MaxRowsPerSector)
	}
	labels := make(map[string]bool, len(input))
	rows := make([]Row, 0, len(input))
	for _, row := range input {
		if !rowLabelPattern.MatchString(row.Label) {
			return nil, invalidLayout(`row label "%s" in sector %s must be 1-8 letters, digits or "_"`, row.Label, sectorID)
		}
		if labels[row.Label] {
			return nil, invalidLayout(`duplicate row label "%s" in sector %s`, row.Label, sectorID)
		}
		labels[row.Label] = true
		if row.Seats < 1 || row.Seats > MaxSeatsPerRow {
			return nil, invalidLayout("row %s in sector %s must have between 1 and %d seats", row.Label, sectorID, MaxSeatsPerRow)
		}
		rows = append(rows, Row{Label: row.Label, Seats: row.Seats})
	}
	return rows, nil
}

func requireText(value, what string) (string, error) {
	text := strings.TrimSpace(value)
	if text == "" {
		return "", invalidLayout("%s must not be empty", what)
	}
	if utf8.RuneCountInString(text) > MaxNameLength {
		return "", invalidLayout("%s can have at most %d characters", what, MaxNameLength)
	}
	return text, nil
}

func invalidLayout(format string, args ...any) error {
	return reject(ReasonInvalidLayout, format, args...)
}
