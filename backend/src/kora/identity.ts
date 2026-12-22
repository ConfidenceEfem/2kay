import { z } from "zod";
import type { KoraClient } from "./koraClient.js";

export const bvnCheckSchema = z.object({
  bvn: z.string().regex(/^\d{11}$/, "A BVN is 11 digits"),
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD"),
});

export type BvnCheck = z.infer<typeof bvnCheckSchema>;

export type BvnResult = { verified: true; fullName: string } | { verified: false; reason: "NO_MATCH" };

interface Matchable {
  match?: unknown;
}

interface BvnResponse {
  first_name?: string;
  last_name?: string;
  validation?: { first_name?: Matchable; last_name?: Matchable; date_of_birth?: Matchable };
}

// Kora looks up the BVN and tells us whether the name and date of birth we sent match the record.
// The BVN itself is never returned from here and must never be stored or logged.
export async function verifyBvn(kora: KoraClient, input: BvnCheck): Promise<BvnResult> {
  const check = bvnCheckSchema.parse(input);

  const data = await kora.post<BvnResponse>("/identities/ng/bvn", {
    id: check.bvn,
    verification_consent: true,
    validation: {
      first_name: check.firstName,
      last_name: check.lastName,
      date_of_birth: check.dateOfBirth,
    },
  });

  const checks = data?.validation;
  // Strictly "true": anything unclear counts as no match, so nobody is verified by mistake
  const matched =
    checks?.first_name?.match === true && checks?.last_name?.match === true && checks?.date_of_birth?.match === true;

  if (!matched) return { verified: false, reason: "NO_MATCH" };

  // Prefer the name on the official record over what the person typed
  const fullName =
    [data.first_name, data.last_name].filter((part): part is string => Boolean(part)).join(" ") ||
    `${check.firstName} ${check.lastName}`;

  return { verified: true, fullName };
}

export const ninCheckSchema = z.object({
  nin: z.string().regex(/^\d{11}$/, "A NIN is 11 digits"),
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD"),
  // A photo taken just now, as a data URI. About 2 MB at most.
  selfie: z
    .string()
    .max(2_800_000, "That photo is too large")
    .regex(/^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/, "Take a selfie with your camera"),
});

export type NinCheck = z.infer<typeof ninCheckSchema>;

export type NinResult =
  | { verified: true; fullName: string }
  | { verified: false; reason: "DETAILS_MISMATCH" | "SELFIE_MISMATCH" };

interface NinResponse {
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  validation?: {
    first_name?: Matchable;
    last_name?: Matchable;
    date_of_birth?: Matchable;
    selfie?: Matchable;
  };
}

// Kora looks up the NIN, compares the name and date of birth we sent, and compares the selfie with the
// photo on the NIN record. The NIN and the selfie are never returned from here, stored or logged.
export async function verifyNin(kora: KoraClient, input: NinCheck): Promise<NinResult> {
  const check = ninCheckSchema.parse(input);

  const data = await kora.post<NinResponse>("/identities/ng/nin", {
    id: check.nin,
    verification_consent: true,
    validation: {
      first_name: check.firstName,
      last_name: check.lastName,
      date_of_birth: check.dateOfBirth,
      selfie: check.selfie,
    },
  });

  const checks = data?.validation;
  // Strictly "true": anything unclear counts as no match
  const detailsMatch =
    checks?.first_name?.match === true && checks?.last_name?.match === true && checks?.date_of_birth?.match === true;
  if (!detailsMatch) return { verified: false, reason: "DETAILS_MISMATCH" };
  if (checks?.selfie?.match !== true) return { verified: false, reason: "SELFIE_MISMATCH" };

  const fullName =
    [data.first_name, data.middle_name, data.last_name].filter((part): part is string => Boolean(part)).join(" ") ||
    `${check.firstName} ${check.lastName}`;

  return { verified: true, fullName };
}