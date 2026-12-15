import type { CustomerAddress, Prisma, PrismaClient } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { z } from "zod";
import { addressFields, addressInput, billingAddressInput, businessFields, businessInput, registrationError } from "./validation";

export const missing = () => new ApiError(404, "ACCOUNT_RECORD_NOT_FOUND", "This saved record was not found.");
const conflict = (message: string) => new ApiError(409, "ACCOUNT_RECORD_CONFLICT", message);
type Transaction = Prisma.TransactionClient;
type AddressInput = z.output<typeof addressInput>;
type BusinessInput = z.output<typeof businessInput>;

export const addressPatch = addressInput.partial().extend({
  defaultDelivery: z.boolean().optional(), defaultBilling: z.boolean().optional(), countryCode: z.literal("IN").optional(),
});
export const businessPatch = businessInput.partial().extend({ isDefault: z.boolean().optional() });

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const message = issue?.code === "unrecognized_keys" ? "This request contains unsupported fields." : issue?.message;
    throw new ApiError(400, "INVALID_ACCOUNT_INPUT", message ?? "Check the submitted fields.");
  }
  return result.data;
}

export function withoutOwner<T extends { customerId: string }>(row: T) {
  const { customerId, ...data } = row;
  void customerId;
  return data;
}

export function ownedAddress(db: Transaction, customerId: string, id: string) {
  return db.customerAddress.findUnique({ where: { customerId_id: { customerId, id } } });
}
export function ownedBusiness(db: Transaction, customerId: string, id: string) {
  return db.businessBillingProfile.findFirst({ where: { id, customerId } });
}

function accountTransaction<T>(db: PrismaClient, customerId: string, work: (tx: Transaction) => Promise<T>) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${customerId}::uuid FOR UPDATE`;
    return work(tx);
  }, { timeout: 15000 });
}

const oldest = [{ createdAt: "asc" }, { id: "asc" }] as const;
const maximum = 50;

export function saveAddress(db: PrismaClient, customerId: string, input: Partial<AddressInput>, id?: string) {
  return accountTransaction(db, customerId, async tx => {
    const previous = id ? await ownedAddress(tx, customerId, id) : null;
    if (id && !previous) throw missing();
    const count = previous ? 0 : await tx.customerAddress.count({ where: { customerId } });
    if (count >= maximum) throw conflict("You can save up to 50 addresses.");
    const data = parse(addressInput, { ...(previous ? addressInput.strip().parse(previous) : {}), ...input });
    const defaultDelivery = Boolean(previous?.defaultDelivery || data.defaultDelivery || (!previous && !count));
    const defaultBilling = Boolean(previous?.defaultBilling || data.defaultBilling);
    for (const [field, enabled] of [["defaultDelivery", defaultDelivery], ["defaultBilling", defaultBilling]] as const) {
      if (enabled) await tx.customerAddress.updateMany({ where: { customerId, [field]: true, ...(id ? { id: { not: id } } : {}) }, data: { [field]: false } });
    }
    const values = { ...data, defaultDelivery, defaultBilling };
    return previous ? tx.customerAddress.update({ where: { id: previous.id, customerId }, data: values })
      : tx.customerAddress.create({ data: { ...values, customerId } });
  });
}

export function deleteAddress(db: PrismaClient, customerId: string, id: string) {
  return accountTransaction(db, customerId, async tx => {
    const row = await ownedAddress(tx, customerId, id);
    if (!row) throw missing();
    // Registered billing data is already copied. Only detach the optional source address.
    const detached = await tx.businessBillingProfile.updateMany({ where: { customerId, savedAddressId: id }, data: { savedAddressId: null } });
    await tx.customerAddress.delete({ where: { id, customerId } });
    if (!row.defaultDelivery && !row.defaultBilling) return { deleted: true, reassigned: false, detachedProfiles: detached.count };
    const replacement = await tx.customerAddress.findFirst({ where: { customerId }, orderBy: [...oldest] });
    if (replacement) await tx.customerAddress.update({ where: { id: replacement.id, customerId }, data: {
      ...(row.defaultDelivery ? { defaultDelivery: true } : {}), ...(row.defaultBilling ? { defaultBilling: true } : {}),
    } });
    return { deleted: true, reassigned: Boolean(replacement), detachedProfiles: detached.count };
  });
}

function addressSnapshot(source: CustomerAddress) {
  return addressFields.strip().parse(source);
}

export function saveBusiness(db: PrismaClient, customerId: string, input: Partial<BusinessInput>, id?: string) {
  return accountTransaction(db, customerId, async tx => {
    const previous = id ? await ownedBusiness(tx, customerId, id) : null;
    if (id && !previous) throw missing();
    if (!previous && await tx.businessBillingProfile.count({ where: { customerId } }) >= maximum) {
      throw conflict("You can save up to 50 business billing profiles.");
    }
    const { address, ...fields } = input;
    const data = parse(businessFields, { ...(previous ? businessFields.strip().parse(previous) : {}), ...fields });
    let savedAddressId = previous?.savedAddressId ?? null;
    let registeredAddress = previous ? billingAddressInput.parse(previous.registeredAddress) : undefined;
    if (address?.mode === "saved") {
      const source = await ownedAddress(tx, customerId, address.id);
      if (!source) throw missing();
      registeredAddress = addressSnapshot(source);
      savedAddressId = source.id;
    }
    if (address?.mode === "manual") {
      registeredAddress = address.details;
      savedAddressId = null;
    }
    if (!registeredAddress) throw new ApiError(400, "BILLING_ADDRESS_REQUIRED", "Provide a registered billing address.");
    const gstIssue = registrationError(data.gstRegistration, data.gstin, registeredAddress.stateCode);
    if (gstIssue) throw new ApiError(400, "INVALID_GSTIN", gstIssue);
    const isDefault = Boolean(previous?.isDefault || data.isDefault);
    if (isDefault) await tx.businessBillingProfile.updateMany({
      where: { customerId, isDefault: true, ...(id ? { id: { not: id } } : {}) }, data: { isDefault: false },
    });
    const gstin = data.gstRegistration === "REGISTERED" ? data.gstin ?? null : null;
    const values = {
      ...data, isDefault, gstin, gstStateCode: gstin?.slice(0, 2) ?? null,
      registeredAddress, savedAddressId, billingStateCode: registeredAddress.stateCode,
    };
    return previous ? tx.businessBillingProfile.update({ where: { id: previous.id, customerId }, data: values })
      : tx.businessBillingProfile.create({ data: { ...values, customerId } });
  });
}

export function deleteBusiness(db: PrismaClient, customerId: string, id: string) {
  return accountTransaction(db, customerId, async tx => {
    const current = await ownedBusiness(tx, customerId, id);
    if (!current) throw missing();
    await tx.businessBillingProfile.delete({ where: { id, customerId } });
    const replacement = current.isDefault ? await tx.businessBillingProfile.findFirst({ where: { customerId }, orderBy: [...oldest] }) : null;
    if (replacement) await tx.businessBillingProfile.update({ where: { id: replacement.id, customerId }, data: { isDefault: true } });
    return { deleted: true, reassigned: Boolean(replacement) };
  });
}
