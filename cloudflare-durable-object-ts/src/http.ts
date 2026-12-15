import type { ErrorBody } from "./contract";
import { DecodeError, decodeBookingRequest, decodeCancelRequest, decodeLayout } from "./decode";
import type { VenueErrorKind } from "./domain";
import type { CommandResult } from "./venue-durable-object";

const SERVICE = "Venue";

const STATUS_OF_ERROR_KIND: Record<VenueErrorKind, number> = { invalid: 400, not_found: 404, conflict: 409 };

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The HTTP API, shaped like Restate's ingress so that one client works with both backends:
 * `POST /Venue/{venueId}/{handler}` with a JSON body, or no body for `getState` (which also accepts GET).
 * Requests are validated the way Restate's ingress validates them. The Worker only decodes requests
 * and maps results; the Durable Object does the work.
 */
export async function handleRequest(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  try {
    return await route(request, env);
  } catch (error) {
    return errorResponseFor(error);
  }
}

async function route(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  const match = /^\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(path);
  if (match === null) {
    throw new HttpError(404, `no route for ${path}, expected /${SERVICE}/{venueId}/{handler}`);
  }
  const [, service = "", encodedVenueId = "", handler = ""] = match;
  if (service !== SERVICE) {
    throw new HttpError(404, `service '${service}' not found`);
  }
  if (request.method !== "GET" && request.method !== "POST") {
    throw new HttpError(405, "method not allowed");
  }
  const venue = env.VENUE.getByName(decodePathSegment(encodedVenueId));

  switch (handler) {
    case "getState":
      await requireNoInput(request);
      return resultResponse(await venue.getState());
    case "initialize":
      return resultResponse(await venue.initialize(decodeLayout(await readJsonInput(request))));
    case "book":
      return resultResponse(await venue.book(decodeBookingRequest(await readJsonInput(request))));
    case "cancel": {
      const { bookingId } = decodeCancelRequest(await readJsonInput(request));
      return resultResponse(await venue.cancel(bookingId));
    }
    default:
      throw new HttpError(404, `the service '${SERVICE}' exists, but the handler '${handler}' was not found`);
  }
}

function resultResponse<T>(result: CommandResult<T>): Response {
  if (result.ok) {
    return json(200, result.value);
  }
  const { kind, message, reason } = result.error;
  return errorResponse(STATUS_OF_ERROR_KIND[kind], message, reason);
}

function errorResponseFor(error: unknown): Response {
  if (error instanceof HttpError) {
    return errorResponse(error.status, error.message);
  }
  if (error instanceof DecodeError) {
    return errorResponse(400, `request could not be decoded: ${error.message}`);
  }
  console.error("Unexpected error", error);
  return errorResponse(500, "internal error");
}

function errorResponse(code: number, message: string, reason?: string): Response {
  const body: ErrorBody = reason === undefined ? { code, message } : { code, message, metadata: { reason } };
  return json(code, body);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...CORS_HEADERS },
  });
}

async function readJsonInput(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType === "") {
    throw new HttpError(400, "input validation error: Empty content-type");
  }
  if (contentType.split(";")[0]!.trim() !== "application/json") {
    throw new HttpError(400, `input validation error: Content-type '${contentType}' does not match 'application/json'`);
  }
  const text = await request.text();
  if (text.length === 0) {
    throw new HttpError(400, "input validation error: Empty body not allowed");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new DecodeError(`body is not valid JSON (${(error as Error).message})`);
  }
}

async function requireNoInput(request: Request): Promise<void> {
  if (request.headers.has("content-type") || (await request.text()).length > 0) {
    throw new HttpError(400, "input validation error: Expected body and content-type to be empty");
  }
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(400, `invalid URL encoding in path segment '${segment}'`);
  }
}
