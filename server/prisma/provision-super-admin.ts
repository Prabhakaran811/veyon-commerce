import { z } from "zod";
import { database, disconnectDatabase } from "../src/config/database";
import { hashPassword } from "../src/modules/auth/crypto";
import { email, username } from "../src/modules/auth/schemas";

async function provision() {
  const config = z.object({
    SUPER_ADMIN_USERNAME: username,
    SUPER_ADMIN_EMAIL: email,
    SUPER_ADMIN_PASSWORD: z.string().min(16).max(128),
  }).safeParse(process.env);
  if (!config.success) {
    throw new Error("Set SUPER_ADMIN_USERNAME, SUPER_ADMIN_EMAIL and a password of 16 to 128 characters in server/.env");
  }
  if (!database) throw new Error("Configure DATABASE_URL first");

  const { SUPER_ADMIN_USERNAME: login, SUPER_ADMIN_EMAIL: address, SUPER_ADMIN_PASSWORD: password } = config.data;
  const existing = await database.user.findMany({
    where: { OR: [{ username: login }, { email: address }] },
    select: { username: true, email: true, role: true },
  });
  if (existing.length) {
    const [account] = existing;
    if (existing.length === 1 && account.username === login && account.email === address && account.role === "SUPER_ADMIN") {
      console.log("Super Admin already exists. The stored password was preserved.");
      return;
    }
    throw new Error("The username or email belongs to an existing account. Use a dedicated email and unused username.");
  }
  await database.user.create({
    data: {
      username: login, email: address, fullName: "Super Admin",
      passwordHash: await hashPassword(password), role: "SUPER_ADMIN", emailVerifiedAt: new Date(),
    },
  });
  console.log("Super Admin created. Remove SUPER_ADMIN_PASSWORD from the environment.");
}

provision().catch(error => {
  const message = error instanceof Error && !("code" in error) ? error.message : "Provisioning failed. Check the migration, database connection and uniqueness.";
  console.error(message);
  process.exitCode = 1;
}).finally(disconnectDatabase);
