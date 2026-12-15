export interface Backend {
  id: string;
  name: string;
  technology: string;
  url: string;
}

export const BACKENDS: readonly Backend[] = [
  {
    id: "cloudflare",
    name: "Cloudflare",
    technology: "Durable Objects · TypeScript",
    url: import.meta.env.VITE_CLOUDFLARE_URL ?? "http://localhost:8787",
  },
  {
    id: "restate",
    name: "Restate",
    technology: "Virtual Objects · Go",
    url: import.meta.env.VITE_RESTATE_URL ?? "http://localhost:8080",
  },
];
