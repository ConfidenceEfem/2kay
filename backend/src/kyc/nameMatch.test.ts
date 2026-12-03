import { describe, it, expect } from "vitest";
import { namesMatch } from "./nameMatch.js";

describe("namesMatch", () => {
  it("matches the same name", () => {
    expect(namesMatch("ADA LOVELACE", "ADA LOVELACE")).toBe(true);
  });

  it("ignores case, punctuation and accents", () => {
    expect(namesMatch("Ada Lovelace", "ADA  LOVELACE.")).toBe(true);
    expect(namesMatch("Adé Lovelace", "ADE LOVELACE")).toBe(true);
    expect(namesMatch("Ada Lovelace", "ADA-LOVELACE")).toBe(true);
  });

  it("ignores word order", () => {
    expect(namesMatch("ADA LOVELACE", "LOVELACE ADA")).toBe(true);
  });

  it("allows extra words on the bank account, such as a middle name or title", () => {
    expect(namesMatch("ADA LOVELACE", "MR ADA AUGUSTA LOVELACE")).toBe(true);
  });

  it("rejects a different surname", () => {
    expect(namesMatch("ADA LOVELACE", "ADA BYRON")).toBe(false);
  });

  it("rejects when only one of the names matches", () => {
    expect(namesMatch("ADA LOVELACE", "ADA")).toBe(false);
    expect(namesMatch("ADA LOVELACE", "LOVELACE")).toBe(false);
  });

  it("matches whole words only", () => {
    expect(namesMatch("ADA LOVELACE", "ADAM LOVELACE")).toBe(false);
    expect(namesMatch("ADA LOVELACE", "ADAMS LOVELACES")).toBe(false);
  });

  it("does not trust a one-word or empty verified name", () => {
    expect(namesMatch("ADA", "ADA LOVELACE")).toBe(false);
    expect(namesMatch("", "ADA LOVELACE")).toBe(false);
  });
});