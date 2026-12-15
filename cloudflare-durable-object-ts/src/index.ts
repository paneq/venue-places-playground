import { handleRequest } from "./http";

export { VenueDurableObject } from "./venue-durable-object";

export default {
  fetch(request, env): Promise<Response> {
    return handleRequest(request, env);
  },
} satisfies ExportedHandler<Env>;
