// Vercel entry point: every request is handled by the Express app
import { bootstrap } from "../dist/bootstrap.js";

const { app } = bootstrap();

export default app;