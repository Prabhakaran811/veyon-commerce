import type { PrismaClient } from "../../generated/prisma/client";
import { logger } from "../../utils/logger";
import { expireOrders } from "./service";

export function startReservationWorker(database: PrismaClient) {
  const configured = Number(process.env.INVENTORY_EXPIRATION_INTERVAL_MS ?? "60000");
  const interval = Number.isSafeInteger(configured) && configured >= 5000 && configured <= 3600000 ? configured : 60000;
  let current: Promise<void> | undefined;
  function poll() {
    if (current) return;
    current = expireOrders(database).then(count => {
      if (count) logger.info({ candidates: count }, "Inventory expiration batch processed");
    }).catch(error => {
      logger.error({ errorType: error instanceof Error ? error.name : "unknown" }, "Inventory expiration batch failed");
    }).finally(() => { current = undefined; });
  }
  const timer = setInterval(poll, interval);
  timer.unref();
  poll();
  return async () => { clearInterval(timer); await current; };
}
