/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the Cloudflare Worker, default http://localhost:8787 */
  readonly VITE_CLOUDFLARE_URL?: string;
  /** Base URL of Restate's ingress, default http://localhost:8080 */
  readonly VITE_RESTATE_URL?: string;
}
