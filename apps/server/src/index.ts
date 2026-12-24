import { serve } from "@hono/node-server";
import { loadEnv } from "@twiggy/db";
import { createApp } from "./app.js";

loadEnv();

const port = Number(process.env.PORT ?? 3001);
const app = createApp();

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Twiggy Genie server listening on http://localhost:${info.port}`);
});
