package venueobject_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/restatedev/sdk-go/server"
	restatetest "github.com/restatedev/sdk-go/testing"
	"github.com/stretchr/testify/require"

	"github.com/paneq/venue-places-playground/restate-virtual-objects-go/internal/venueobject"
)

// The API tests run the Venue virtual object behind a real Restate server (a Docker container started
// by testcontainers) and talk to Restate's ingress over plain HTTP, exactly as the UI does.
// One Restate container is shared by all subtests; every subtest uses its own venue.

const restateImage = "docker.io/restatedev/restate:1.8.1"

const smallArena = `{
	"name": "Small Arena",
	"sectors": [
		{"kind": "seated", "id": "A", "name": "Sector A", "rows": [{"label": "1", "seats": 2}]},
		{"kind": "standing", "id": "FLOOR", "name": "Floor", "capacity": 3}
	]
}`

func TestVenueAPI(t *testing.T) {
	env := restatetest.StartWithOptions(t,
		server.NewRestate().Bind(venueobject.Definition()),
		restatetest.WithRestateImage(restateImage),
		restatetest.DisableRestateLogs,
	)
	api := &client{baseURL: fmt.Sprintf("http://localhost:%d", env.IngressPort())}

	t.Run("initializes a venue and returns its places", func(t *testing.T) {
		venueID := uniqueVenueID()

		response := api.post(t, venueID, "initialize", smallArena)

		require.Equal(t, http.StatusOK, response.status)
		require.JSONEq(t, `{
			"venueId": "`+venueID+`",
			"name": "Small Arena",
			"sectors": [
				{"kind": "seated", "id": "A", "name": "Sector A", "capacity": 2, "available": 2, "rows": [
					{"label": "1", "seats": [
						{"id": "A-1-1", "number": 1, "bookingId": null},
						{"id": "A-1-2", "number": 2, "bookingId": null}
					]}
				]},
				{"kind": "standing", "id": "FLOOR", "name": "Floor", "capacity": 3, "available": 3}
			],
			"bookings": []
		}`, response.body)
	})

	t.Run("books, shows and cancels places", func(t *testing.T) {
		venueID := api.initializedVenue(t, smallArena)

		booked := api.post(t, venueID, "book",
			`{"bookingId": "b-1", "customer": "Alice", "seats": ["A-1-2"], "standing": [{"sectorId": "FLOOR", "quantity": 2}]}`)
		require.Equal(t, http.StatusOK, booked.status)
		require.JSONEq(t, `{"bookingId": "b-1", "customer": "Alice", "seats": ["A-1-2"],
			"standing": [{"sectorId": "FLOOR", "quantity": 2}], "status": "active"}`, booked.body)

		var afterBooking venueobject.VenueView
		api.get(t, venueID, "getState").decode(t, &afterBooking)
		require.Equal(t, 1, afterBooking.Sectors[0].Available)
		require.Nil(t, afterBooking.Sectors[0].Rows[0].Seats[0].BookingID)
		require.Equal(t, "b-1", *afterBooking.Sectors[0].Rows[0].Seats[1].BookingID)
		require.Equal(t, 1, afterBooking.Sectors[1].Available)

		cancelled := api.post(t, venueID, "cancel", `{"bookingId": "b-1"}`)
		require.Equal(t, http.StatusOK, cancelled.status)
		require.JSONEq(t, `{"bookingId": "b-1", "customer": "Alice", "seats": ["A-1-2"],
			"standing": [{"sectorId": "FLOOR", "quantity": 2}], "status": "cancelled"}`, cancelled.body)

		var afterCancel venueobject.VenueView
		api.post(t, venueID, "getState", "").decode(t, &afterCancel)
		require.Equal(t, []int{2, 3}, []int{afterCancel.Sectors[0].Available, afterCancel.Sectors[1].Available})
		require.Len(t, afterCancel.Bookings, 1)
		require.Equal(t, "cancelled", afterCancel.Bookings[0].Status)
	})

	t.Run("keeps venues independent of each other", func(t *testing.T) {
		first := api.initializedVenue(t, smallArena)
		second := api.initializedVenue(t, smallArena)

		api.post(t, first, "book", `{"bookingId": "b-1", "customer": "Alice", "seats": ["A-1-1"]}`)
		response := api.post(t, second, "book", `{"bookingId": "b-1", "customer": "Bob", "seats": ["A-1-1"]}`)

		require.Equal(t, http.StatusOK, response.status)
	})

	t.Run("accepts any venue id, including characters that need URL encoding", func(t *testing.T) {
		venueID := "Concert 2026/12 – Arena Łódź " + uuid.NewString()

		response := api.post(t, venueID, "initialize", smallArena)

		require.Equal(t, http.StatusOK, response.status)
		var view venueobject.VenueView
		response.decode(t, &view)
		require.Equal(t, venueID, view.VenueID)
	})

	t.Run("lets exactly one of many concurrent requests take a seat", func(t *testing.T) {
		venueID := api.initializedVenue(t, smallArena)

		statuses := concurrently(20, func(i int) int {
			return api.postStatus(t.Context(), venueID, "book",
				fmt.Sprintf(`{"bookingId": "b-%d", "customer": "Fan %d", "seats": ["A-1-1"]}`, i, i))
		})

		require.Equal(t, 1, count(statuses, http.StatusOK))
		require.Equal(t, 19, count(statuses, http.StatusConflict))
	})

	t.Run("never sells more standing places than the capacity", func(t *testing.T) {
		venueID := api.initializedVenue(t,
			`{"name": "Club", "sectors": [{"kind": "standing", "id": "FLOOR", "name": "Floor", "capacity": 10}]}`)

		statuses := concurrently(25, func(i int) int {
			return api.postStatus(t.Context(), venueID, "book", fmt.Sprintf(
				`{"bookingId": "b-%d", "customer": "Fan %d", "standing": [{"sectorId": "FLOOR", "quantity": 1}]}`, i, i))
		})

		require.Equal(t, 10, count(statuses, http.StatusOK))
		require.Equal(t, 15, count(statuses, http.StatusConflict))
		var view venueobject.VenueView
		api.get(t, venueID, "getState").decode(t, &view)
		require.Equal(t, 0, view.Sectors[0].Available)
	})

	t.Run("rejects business rule violations with a status code and a reason", func(t *testing.T) {
		tests := []struct {
			name, venue, handler, body string
			code                       int
			reason                     string
		}{
			{"getState of a venue that was not initialized", "fresh", "getState", "", 404, "VENUE_NOT_FOUND"},
			{"booking in a venue that was not initialized", "fresh", "book",
				`{"bookingId": "b-1", "customer": "Alice", "seats": ["A-1-1"]}`, 404, "VENUE_NOT_FOUND"},
			{"an invalid layout", "fresh", "initialize", `{"name": "Arena", "sectors": []}`, 400, "INVALID_LAYOUT"},
			{"initializing again with another layout", "initialized", "initialize",
				strings.Replace(smallArena, "Small Arena", "Other", 1), 409, "VENUE_ALREADY_INITIALIZED"},
			{"an unknown seat", "initialized", "book",
				`{"bookingId": "b-1", "customer": "Alice", "seats": ["B-1-1"]}`, 400, "UNKNOWN_SEATS"},
			{"too many standing places", "initialized", "book",
				`{"bookingId": "b-1", "customer": "Alice", "standing": [{"sectorId": "FLOOR", "quantity": 4}]}`,
				409, "NOT_ENOUGH_STANDING_PLACES"},
			{"a booking without customer", "initialized", "book", `{"bookingId": "b-1", "seats": ["A-1-1"]}`,
				400, "INVALID_REQUEST"},
			{"cancelling an unknown booking", "initialized", "cancel", `{"bookingId": "nope"}`, 404, "BOOKING_NOT_FOUND"},
		}
		for _, test := range tests {
			t.Run(test.name, func(t *testing.T) {
				venueID := uniqueVenueID()
				if test.venue == "initialized" {
					venueID = api.initializedVenue(t, smallArena)
				}

				response := api.post(t, venueID, test.handler, test.body)

				require.Equal(t, test.code, response.status)
				var body errorBody
				response.decode(t, &body)
				require.Equal(t, test.code, body.Code)
				require.NotEmpty(t, body.Message)
				require.Equal(t, test.reason, body.Metadata["reason"])
			})
		}
	})

	t.Run("explains which seats are taken", func(t *testing.T) {
		venueID := api.initializedVenue(t, smallArena)
		api.post(t, venueID, "book", `{"bookingId": "b-1", "customer": "Alice", "seats": ["A-1-1"]}`)

		response := api.post(t, venueID, "book", `{"bookingId": "b-2", "customer": "Bob", "seats": ["A-1-1", "A-1-2"]}`)

		require.Equal(t, http.StatusConflict, response.status)
		var body errorBody
		response.decode(t, &body)
		require.Equal(t, errorBody{
			Code: 409, Message: "seats already taken: A-1-1", Metadata: map[string]string{"reason": "SEATS_ALREADY_TAKEN"},
		}, body)
	})

	t.Run("rejects bodies that cannot be decoded", func(t *testing.T) {
		venueID := api.initializedVenue(t, smallArena)
		for name, body := range map[string]string{
			"malformed JSON":            `{oops`,
			"a field of the wrong type": `{"bookingId": "b-1", "customer": "Alice", "seats": "A-1-1"}`,
			"a fractional quantity":     `{"bookingId": "b-1", "customer": "A", "standing": [{"sectorId": "FLOOR", "quantity": 1.5}]}`,
		} {
			t.Run(name, func(t *testing.T) {
				response := api.post(t, venueID, "book", body)

				require.Equal(t, http.StatusBadRequest, response.status)
				var decoded errorBody
				response.decode(t, &decoded)
				require.Contains(t, decoded.Message, "request could not be decoded")
			})
		}
	})

	t.Run("rejects a body sent to getState", func(t *testing.T) {
		venueID := api.initializedVenue(t, smallArena)

		response := api.post(t, venueID, "getState", `{}`)

		require.Equal(t, http.StatusBadRequest, response.status)
	})

	t.Run("rejects unknown handlers", func(t *testing.T) {
		response := api.post(t, uniqueVenueID(), "teleport", `{}`)

		require.Equal(t, http.StatusNotFound, response.status)
	})

	t.Run("stores one small state entry per booking, taken seat and standing sector", func(t *testing.T) {
		venueID := api.initializedVenue(t, smallArena)
		api.post(t, venueID, "book",
			`{"bookingId": "b-1", "customer": "Alice", "seats": ["A-1-1", "A-1-2"], "standing": [{"sectorId": "FLOOR", "quantity": 2}]}`)
		api.post(t, venueID, "book", `{"bookingId": "b-2", "customer": "Bob", "standing": [{"sectorId": "FLOOR", "quantity": 1}]}`)

		require.Equal(t, []string{
			"booking/b-1", "booking/b-2", "bookingCount", "layout", "seat/A-1-1", "seat/A-1-2", "standing/FLOOR",
		}, stateKeys(t, env.AdminPort(), venueID))

		api.post(t, venueID, "cancel", `{"bookingId": "b-1"}`)

		require.Equal(t, []string{"booking/b-1", "booking/b-2", "bookingCount", "layout", "standing/FLOOR"},
			stateKeys(t, env.AdminPort(), venueID))
	})

	t.Run("shows a consistent venue while bookings are being made", func(t *testing.T) {
		venueID := api.initializedVenue(t,
			`{"name": "Club", "sectors": [{"kind": "standing", "id": "FLOOR", "name": "Floor", "capacity": 1000}]}`)
		done := make(chan struct{})
		var reads []response
		var readers sync.WaitGroup
		readers.Go(func() {
			for {
				select {
				case <-done:
					return
				default:
					read, err := api.do(t.Context(), http.MethodGet, venueID, "getState", "")
					if err != nil {
						read = response{body: err.Error()}
					}
					reads = append(reads, read)
				}
			}
		})

		statuses := concurrently(40, func(i int) int {
			return api.postStatus(t.Context(), venueID, "book", fmt.Sprintf(
				`{"bookingId": "b-%d", "customer": "Fan %d", "standing": [{"sectorId": "FLOOR", "quantity": 2}]}`, i, i))
		})
		close(done)
		readers.Wait()

		require.Equal(t, 40, count(statuses, http.StatusOK))
		require.NotEmpty(t, reads)
		for _, read := range reads {
			require.Equal(t, http.StatusOK, read.status, read.body)
			var view venueobject.VenueView
			read.decode(t, &view)
			require.Equal(t, 1000-2*len(view.Bookings), view.Sectors[0].Available)
		}
	})

	t.Run("answers CORS preflight requests", func(t *testing.T) {
		request, err := http.NewRequestWithContext(t.Context(), http.MethodOptions, api.url("v1", "book"), nil)
		require.NoError(t, err)
		request.Header.Set("Origin", "http://localhost:5173")
		request.Header.Set("Access-Control-Request-Method", "POST")
		request.Header.Set("Access-Control-Request-Headers", "content-type")

		response, err := http.DefaultClient.Do(request)
		require.NoError(t, err)
		defer response.Body.Close()

		require.Less(t, response.StatusCode, 300)
		require.Equal(t, "http://localhost:5173", response.Header.Get("Access-Control-Allow-Origin"))
		require.Contains(t, response.Header.Get("Access-Control-Allow-Methods"), "POST")
	})
}

type client struct {
	baseURL string
}

type response struct {
	status int
	body   string
}

type errorBody struct {
	Code     int               `json:"code"`
	Message  string            `json:"message"`
	Metadata map[string]string `json:"metadata,omitempty"`
}

func (c *client) url(venueID, handler string) string {
	return fmt.Sprintf("%s/%s/%s/%s", c.baseURL, venueobject.ServiceName, url.PathEscape(venueID), handler)
}

// post sends body as JSON; an empty body is sent without a content type, like Restate expects for handlers
// without input.
func (c *client) post(t *testing.T, venueID, handler, body string) response {
	t.Helper()
	response, err := c.do(t.Context(), http.MethodPost, venueID, handler, body)
	require.NoError(t, err)
	return response
}

func (c *client) get(t *testing.T, venueID, handler string) response {
	t.Helper()
	response, err := c.do(t.Context(), http.MethodGet, venueID, handler, "")
	require.NoError(t, err)
	return response
}

// postStatus is post for other goroutines, where the test must not be failed: it returns only the status
// code, 0 when the request could not be sent.
func (c *client) postStatus(ctx context.Context, venueID, handler, body string) int {
	response, err := c.do(ctx, http.MethodPost, venueID, handler, body)
	if err != nil {
		return 0
	}
	return response.status
}

func (c *client) do(ctx context.Context, method, venueID, handler, body string) (response, error) {
	request, err := http.NewRequestWithContext(ctx, method, c.url(venueID, handler), strings.NewReader(body))
	if err != nil {
		return response{}, err
	}
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	return roundTrip(request)
}

func (c *client) initializedVenue(t *testing.T, layout string) string {
	t.Helper()
	venueID := uniqueVenueID()
	response := c.post(t, venueID, "initialize", layout)
	require.Equal(t, http.StatusOK, response.status, response.body)
	return venueID
}

func send(t *testing.T, request *http.Request) response {
	t.Helper()
	response, err := roundTrip(request)
	require.NoError(t, err)
	return response
}

func roundTrip(request *http.Request) (response, error) {
	httpResponse, err := http.DefaultClient.Do(request)
	if err != nil {
		return response{}, err
	}
	defer httpResponse.Body.Close()
	body, err := io.ReadAll(httpResponse.Body)
	if err != nil {
		return response{}, err
	}
	return response{status: httpResponse.StatusCode, body: string(body)}, nil
}

func (r response) decode(t *testing.T, target any) {
	t.Helper()
	require.NoError(t, json.Unmarshal([]byte(r.body), target), r.body)
}

// stateKeys lists the state entries of a venue, using the SQL introspection of Restate's admin API.
func stateKeys(t *testing.T, adminPort int, venueID string) []string {
	t.Helper()
	query := fmt.Sprintf(`{"query": "SELECT key FROM state WHERE service_name = '%s' AND service_key = '%s' ORDER BY key"}`,
		venueobject.ServiceName, venueID)
	request, err := http.NewRequestWithContext(t.Context(), http.MethodPost,
		fmt.Sprintf("http://localhost:%d/query", adminPort), bytes.NewBufferString(query))
	require.NoError(t, err)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	var result struct {
		Rows []struct {
			Key string `json:"key"`
		} `json:"rows"`
	}
	send(t, request).decode(t, &result)
	keys := make([]string, len(result.Rows))
	for i, row := range result.Rows {
		keys[i] = row.Key
	}
	return keys
}

func uniqueVenueID() string {
	return "venue-" + uuid.NewString()
}

// concurrently runs n calls at the same time and returns their results.
func concurrently(n int, call func(i int) int) []int {
	results := make([]int, n)
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() { results[i] = call(i) })
	}
	wg.Wait()
	return results
}

func count(values []int, wanted int) int {
	n := 0
	for _, value := range values {
		if value == wanted {
			n++
		}
	}
	return n
}
