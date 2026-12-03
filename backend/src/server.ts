import "dotenv/config"; // must be first: loads backend/.env into process.env
import { createApp } from "./app.js";
import { getEnv } from "./config/env.js";

const env = getEnv();

createApp({ frontendUrl: env.FRONTEND_URL }).listen(env.PORT, () => {
  console.log(`API listening on port ${env.PORT}`);
});