import { useState } from "react";
import type { ReactNode } from "react";
import { EMAIL_KEY, TOKEN_KEY } from "../lib/api";
import { AuthContext } from "./context";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage blocked: the login lasts until the page is closed
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => read(TOKEN_KEY));
  const [email, setEmail] = useState<string | null>(() => read(EMAIL_KEY));

  function login(newToken: string, newEmail: string) {
    write(TOKEN_KEY, newToken);
    write(EMAIL_KEY, newEmail);
    setToken(newToken);
    setEmail(newEmail);
  }

  function logout() {
    write(TOKEN_KEY, null);
    write(EMAIL_KEY, null);
    setToken(null);
    setEmail(null);
  }

  return <AuthContext.Provider value={{ token, email, login, logout }}>{children}</AuthContext.Provider>;
}