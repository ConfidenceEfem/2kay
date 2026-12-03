import { PrismaPg } from "@prisma/adapter-pg";
import { getEnv } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";

export function createPrismaClient(databaseUrl: string) {
  const adapter = new PrismaPg({ connectionString: databaseUrl });

  return new PrismaClient({
    adapter,
    transactionOptions: {
      maxWait: 10_000, // how long to wait for a free connection before a transaction starts
      timeout: 20_000, // how long a transaction may run
    },
  });
}

export type Db = ReturnType<typeof createPrismaClient>;

let db: Db | undefined;

export function getDb(): Db {
  db ??= createPrismaClient(getEnv().DATABASE_URL);
  return db;
}