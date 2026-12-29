import { describe, it, expect } from "vitest";
import { execSync } from "node:child_process";

// Money records are kept for five years, so no code may delete them. Only short-lived sign-in state is deleted.
describe("record keeping", () => {
  it("never deletes users, gifts, ledger entries, withdrawals, identities or review flags", () => {
    const found = execSync(
      `grep -rnE "\\.(delete|deleteMany)\\(|DELETE FROM|TRUNCATE" src --include=*.ts --exclude=*.test.ts --exclude-dir=generated --exclude-dir=test || true`,
      { cwd: process.cwd(), encoding: "utf8" }
    )
      .split("\n")
      .filter(Boolean)
      .filter((line) => !line.includes("pendingClaim"));
    expect(found).toEqual([]);
  });
});