import type { PrismaClient } from "../../generated/prisma/client";
import { Prisma } from "../../generated/prisma/client";
import { orderByNumber, present } from "./service";

const milestones: Record<string, string> = {
  confirm: "CONFIRMED", "complete-packing": "PACKED", ship: "SHIPPED",
  "out-for-delivery": "OUT_FOR_DELIVERY", deliver: "DELIVERED",
  "delivery-failed": "DELIVERY_FAILED", "retry-delivery": "DELIVERY_REATTEMPT",
  "return-to-origin": "RETURN_TO_ORIGIN_INITIATED", "return-received": "RETURNED_TO_ORIGIN",
  reject: "REJECTED", cancel: "CANCELLED",
};
type TrackingEvent = { id: string; stage: string; date: string; description?: string; location?: string };

export async function customerTracking(db: PrismaClient, number: string, customerId: string) {
  const { order, actions } = await db.$transaction(async tx => {
    const order = await orderByNumber(tx, number, customerId);
    const actions = await tx.orderAdminAction.findMany({
      where: { orderId: order.id, action: { in: [...Object.keys(milestones), "tracking-event"] } },
      orderBy: [{ createdAt: "asc" }, { key: "asc" }],
    });
    return { order, actions };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  const data = present(order);
  const events: TrackingEvent[] = [{ id: "placed", stage: "PLACED", date: order.placedAt.toISOString() }];
  for (const action of actions) {
    const payload = action.payload as Record<string, string | undefined>;
    if (action.action === "tracking-event" && payload.stage && payload.date) {
      events.push({
        id: action.key, stage: payload.stage, date: payload.date, description: payload.description,
        location: [payload.location, payload.city, payload.state].filter(Boolean).join(", "),
      });
      continue;
    }
    const stage = action.action === "ship" && payload.method === "PICKUP" ? "READY_FOR_PICKUP" : milestones[action.action];
    if (stage) {
      const actualDate = ["ship", "deliver", "delivery-failed", "return-received"].includes(action.action) ? payload.date : undefined;
      events.push({ id: action.key, stage, date: actualDate ?? action.createdAt.toISOString() });
    }
  }
  events.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const outboundRank = ["SHIPPED", "PICKED_UP", "IN_TRANSIT", "REACHED_DESTINATION"];
  const progress = events.reduce((latest, entry) => Math.max(latest, outboundRank.indexOf(entry.stage)), 0);
  const status = order.fulfillment === "SHIPPED" ? outboundRank[progress] :
    order.fulfillment === "PACKED" && data.shipment?.method === "PICKUP" ? "READY_FOR_PICKUP" :
    order.fulfillment === "RETURN_TO_ORIGIN" && events.some(entry => entry.stage === "RETURNED_TO_ORIGIN") ? "RETURNED_TO_ORIGIN" :
    order.fulfillment === "RETURN_TO_ORIGIN" && events.some(entry => entry.stage === "RETURN_IN_TRANSIT") ? "RETURN_IN_TRANSIT" :
    ["PLACED", "CONFIRMED", "PENDING_PAYMENT", "REJECTED", "EXPIRED"].includes(order.status) ? order.status :
    order.fulfillment;
  return { ...data, tracking: { status, events } };
}
