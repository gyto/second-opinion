import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache: every page reads live data, and R2 would need a payment method on the account.
export default defineCloudflareConfig({});
