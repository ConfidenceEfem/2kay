import { createContext } from "react";

export interface AuthValue {
  token: string | null;
  email: string | null;
  login: (token: string, email: string) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthValue | undefined>(undefined);