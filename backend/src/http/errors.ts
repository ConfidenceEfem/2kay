import type { Response } from "express";

export function sendError(res: Response, status: number, code: string, message: string, issues?: string[]) {
  res.status(status).json({
    error: { code, message, ...(issues && issues.length > 0 && { issues }) },
  });
}

export function unauthorized(res: Response) {
  sendError(res, 401, "UNAUTHORIZED", "Please log in to continue");
}