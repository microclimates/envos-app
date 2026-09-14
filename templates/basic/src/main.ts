// Starts the app: loads envos.json and .env, connects, runs setup, starts triggers.
// Stop with Ctrl+C. Keep app logic in app.ts so tests can run it against a mock site.
import { runApp } from "@microclimates/envos-app";
import app from "./app.ts";

await runApp(app);
