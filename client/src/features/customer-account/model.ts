import { z } from "zod";
import { addressInput, billingAddressInput, businessFields } from "../../../../server/src/modules/customer-account/validation";

export * from "../../../../server/src/modules/customer-account/validation";

const record = { id: z.uuid(), createdAt: z.string(), updatedAt: z.string() };
export const addressRecord = addressInput.extend(record);
export const businessRecord = businessFields.extend({
  ...record, registeredAddress: billingAddressInput, billingStateCode: z.string(),
  savedAddressId: z.uuid().nullable(), gstStateCode: z.string().nullable(),
});
export type Address = z.output<typeof addressRecord>;
export type Business = z.output<typeof businessRecord>;
export const deletion = z.object({ deleted: z.literal(true), reassigned: z.boolean(), detachedProfiles: z.number().optional() });
export const storedAddressFields = (address: z.output<typeof billingAddressInput>) => ({
  line1: address.line1, line2: address.line2 ?? "", locality: address.locality ?? "", landmark: address.landmark ?? "",
  city: address.city, district: address.district ?? "", stateCode: address.stateCode, pinCode: address.pinCode, countryCode: "IN" as const,
});
