import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const nextConfig: NextConfig = {};

export default nextConfig;

// Gives `next dev` the Cloudflare bindings from wrangler.jsonc (local D1 database).
// remoteBindings off: local dev never touches your Cloudflare account (Workers AI is only used when deployed).
initOpenNextCloudflareForDev({ remoteBindings: false });
