import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { VenueApiError } from "../src/api/venue-api";
import { VenuePage } from "../src/components/VenuePage";
import { FakeVenueClient, venueView } from "./fixtures";

function renderPage(client: FakeVenueClient, customer = "Alice") {
  let bookingNumber = 0;
  render(
    <VenuePage
      client={client}
      backendName="Fake"
      venueId="v1"
      customer={customer}
      newBookingId={() => `b-${++bookingNumber}`}
    />,
  );
  return userEvent.setup();
}

describe("VenuePage", () => {
  it("books the selected seats and standing places for the current person", async () => {
    const client = new FakeVenueClient(venueView());
    const user = renderPage(client);

    await user.click(await screen.findByRole("button", { name: "Seat A-1-2: free" }));
    await user.click(screen.getByRole("button", { name: "More places in Floor" }));
    await user.click(screen.getByRole("button", { name: "More places in Floor" }));
    await user.click(screen.getByRole("button", { name: "Book 3 places" }));

    expect(client.booked).toEqual([
      { bookingId: "b-1", customer: "Alice", seats: ["A-1-2"], standing: [{ sectorId: "FLOOR", quantity: 2 }] },
    ]);
    expect(await screen.findByRole("button", { name: "Seat A-1-2: booked by you" })).toBeDisabled();
    expect(await screen.findByRole("status")).toHaveTextContent("Booked seat A-1-2 + 2 standing (Floor).");
  });

  it("does not let anyone pick a seat that is taken", async () => {
    const client = new FakeVenueClient(
      venueView({
        takenSeats: { "A-1-1": "b-9" },
        bookings: [{ bookingId: "b-9", customer: "Bob", seats: ["A-1-1"], standing: [], status: "active" }],
      }),
    );
    renderPage(client);

    expect(await screen.findByRole("button", { name: "Seat A-1-1: taken by Bob" })).toBeDisabled();
  });

  it("shows why the backend rejected a booking", async () => {
    const client = new FakeVenueClient(venueView());
    client.nextError = new VenueApiError(409, "seats already taken: A-1-3", "SEATS_ALREADY_TAKEN");
    const user = renderPage(client);

    await user.click(await screen.findByRole("button", { name: "Seat A-1-3: free" }));
    await user.click(screen.getByRole("button", { name: "Book 1 place" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("seats already taken: A-1-3");
  });

  it("lists the person's bookings and cancels them", async () => {
    const client = new FakeVenueClient(
      venueView({
        takenSeats: { "A-1-1": "b-7" },
        bookings: [{ bookingId: "b-7", customer: "Alice", seats: ["A-1-1"], standing: [], status: "active" }],
      }),
    );
    const user = renderPage(client);

    const myBookings = await screen.findByRole("list", { name: "Your bookings" });
    await user.click(within(myBookings).getByRole("button", { name: "Cancel" }));

    expect(client.cancelled).toEqual(["b-7"]);
  });

  it("offers to create a venue that does not exist yet", async () => {
    const client = new FakeVenueClient();
    const user = renderPage(client);

    await user.click(await screen.findByRole("radio", { name: /Club/ }));
    await user.click(screen.getByRole("button", { name: "Create venue" }));

    expect(client.initializedWith).toMatchObject({
      name: "Club night",
      sectors: [{ kind: "standing", id: "FLOOR", capacity: 20 }],
    });
    expect(await screen.findByRole("heading", { name: "Club night" })).toBeInTheDocument();
  });

  it("explains when the backend cannot be reached", async () => {
    const client = new FakeVenueClient(venueView());
    client.getState = async () => {
      throw new VenueApiError(0, "cannot reach http://localhost:8787");
    };
    renderPage(client);

    expect(await screen.findByRole("alert")).toHaveTextContent("cannot reach http://localhost:8787");
  });
});
