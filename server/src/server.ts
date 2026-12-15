import { createApp } from "./app";
import { checkDatabase, database, disconnectDatabase } from "./config/database";
import { env } from "./config/env";
import { createGoogleProvider, createMailer } from "./modules/auth/providers";
import { logger } from "./utils/logger";
import { startReservationWorker } from "./modules/orders/worker";

const google = createGoogleProvider();
const mailer = createMailer();
const stopReservationWorker = database ? startReservationWorker(database) : undefined;
if (!google) logger.warn("Google sign-in is disabled. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it");
if (!mailer) logger.warn("Authentication email is disabled. Configure the SMTP settings to enable it");

const server = createApp(checkDatabase, { database, google, mailer }).listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "VEYON Commerce API listening");
});

function shutdown() {
  server.close(async (error) => {
    try {
      await stopReservationWorker?.();
      await disconnectDatabase();
      if (error) throw error;
    } catch {
      logger.error("Server shutdown failed");
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
