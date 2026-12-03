import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { getEnv } from "../config/env.js";

export function createPrismaClient(databaseUrl: string) {
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
}

export type Db = ReturnType<typeof createPrismaClient>;

let cached: Db | undefined;

export function getDb(): Db {
  cached ??= createPrismaClient(getEnv().DATABASE_URL);
  return cached;
}