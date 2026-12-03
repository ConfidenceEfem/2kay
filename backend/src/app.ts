import express from "express";
import cors from "cors";

export interface AppOptions {
  frontendUrl?: string;
}

export function createApp(options: AppOptions = {}) {
  const { frontendUrl = "http://localhost:5173" } = options;

  const app = express();

  app.disable("x-powered-by"); // 
  app.use(cors({ origin: frontendUrl }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  return app;
}