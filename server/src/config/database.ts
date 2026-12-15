import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { env } from "./env";

export const database = env.DATABASE_URL
  ? new PrismaClient({
      adapter: new PrismaPg({
        connectionString: env.DATABASE_URL,
        connectionTimeoutMillis: 2000,
        query_timeout: 2000,
      }),
    })
  : undefined;

export async function checkDatabase() {
  if (!database) return false;
  await database.$queryRaw`SELECT 1`;
  return true;
}

export async function disconnectDatabase() {
  await database?.$disconnect();
}
