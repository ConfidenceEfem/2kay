export const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:4000";

// Carries what a page needs to show a good message: readable text, and a code to branch on
export class ApiError extends Error {
  code: string;
  status: number;
  issues: string[];

  constructor(message: string, code: string, status: number, issues: string[] = []) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.issues = issues;
  }
}

export const TOKEN_KEY = "authToken";
export const EMAIL_KEY = "authEmail";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiFetch(path: string, options: RequestInit = {}): Promise<any> {
  let token: string | null = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
  } catch {
    // storage blocked: carry on as a guest
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError("We couldn't reach the server. Check your connection and try again.", "NETWORK_ERROR", 0);
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    // An expired or invalid login: clear it and send the person to log in again
    if (response.status === 401 && token && !path.startsWith("/auth/login")) {
      try {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(EMAIL_KEY);
      } catch {
        // nothing to clear
      }
      window.location.assign("/login");
    }

    // A reply that isn't JSON usually means the server is still waking up
    if (!data) {
      throw new ApiError("The server is waking up. Try again in a few seconds.", "SERVER_UNAVAILABLE", response.status);
    }

    const error = (data.error ?? {}) as { code?: string; message?: string; issues?: string[] };
    const issues = Array.isArray(error.issues) ? error.issues : [];

    throw new ApiError(
      issues.length > 0 ? issues.join(". ") : (error.message ?? "Something went wrong. Try again."),
      error.code ?? "REQUEST_FAILED",
      response.status,
      issues,
    );
  }

  return data;
}