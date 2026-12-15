import { z } from "zod";

export const states = [
  ["01", "Jammu and Kashmir"], ["02", "Himachal Pradesh"], ["03", "Punjab"], ["04", "Chandigarh"],
  ["05", "Uttarakhand"], ["06", "Haryana"], ["07", "Delhi"], ["08", "Rajasthan"], ["09", "Uttar Pradesh"],
  ["10", "Bihar"], ["11", "Sikkim"], ["12", "Arunachal Pradesh"], ["13", "Nagaland"], ["14", "Manipur"],
  ["15", "Mizoram"], ["16", "Tripura"], ["17", "Meghalaya"], ["18", "Assam"], ["19", "West Bengal"],
  ["20", "Jharkhand"], ["21", "Odisha"], ["22", "Chhattisgarh"], ["23", "Madhya Pradesh"], ["24", "Gujarat"],
  ["26", "Dadra and Nagar Haveli and Daman and Diu"], ["27", "Maharashtra"], ["29", "Karnataka"], ["30", "Goa"],
  ["31", "Lakshadweep"], ["32", "Kerala"], ["33", "Tamil Nadu"], ["34", "Puducherry"],
  ["35", "Andaman and Nicobar Islands"], ["36", "Telangana"], ["37", "Andhra Pradesh"], ["38", "Ladakh"],
].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));

export const stateCode = z.string().refine(code => states.some(state => state.code === code), "Select an Indian state or union territory.");
export const addressType = z.enum(["HOME", "OFFICE", "FACTORY", "WAREHOUSE", "OTHER"]);
export const purchaseType = z.enum(["INDIVIDUAL", "BUSINESS"]);
export const registration = z.enum(["REGISTERED", "UNREGISTERED"]);

const text = (label: string, max: number) => z.string().trim().min(1, label + " is required.").max(max)
  .refine(value => !/[<>\u0000-\u001f\u007f]/.test(value), "Enter plain text without control characters.");
const optional = (schema: z.ZodString | z.ZodType<string, string>) =>
  z.union([z.string().trim().length(0).transform(() => null), schema, z.null()]).optional();
const mobile = z.string().trim().transform(value => value.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^(?:(?:\+91|91|0))?[6-9]\d{9}$/, "Enter a valid Indian mobile number."))
  .transform(value => "+91" + value.slice(-10));
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const website = z.string().trim().max(254).pipe(z.url({ protocol: /^https?$/, hostname: z.regexes.domain }))
  .refine(value => { const url = new URL(value); return !url.username && !url.password; }, "Enter a public company website.");
export const addressFields = z.object({
  line1: text("Address line 1", 140),
  line2: text("Street or road", 140),
  locality: text("Locality", 100),
  landmark: optional(text("Landmark", 100)),
  city: text("City", 100),
  district: optional(text("District", 100)),
  stateCode,
  pinCode: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a valid six-digit PIN code."),
  countryCode: z.literal("IN").default("IN"),
}).strict();
export const addressInput = addressFields.extend({
  fullName: text("Full name", 100),
  mobile, alternateMobile: optional(mobile), company: optional(text("Company", 140)),
  label: optional(text("Label", 60)), type: addressType, instructions: optional(text("Delivery instructions", 300)),
  defaultDelivery: z.boolean().default(false), defaultBilling: z.boolean().default(false),
}).strict();

const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function gstinError(value: string, billingState?: string): string | undefined {
  const gstin = value.trim().toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return "Enter a GSTIN in the standard 15-character format.";
  const state = gstin.slice(0, 2);
  if (!states.some(entry => entry.code === state)) return "The GSTIN has an unsupported Indian state code.";
  let total = 0;
  for (let index = 13, factor = 2; index >= 0; index--, factor = 3 - factor) {
    const product = digits.indexOf(gstin[index]) * factor;
    total += Math.floor(product / 36) + product % 36;
  }
  if (digits[(36 - total % 36) % 36] !== gstin[14]) return "The GSTIN checksum is invalid.";
  if (billingState && billingState !== state) return "The GSTIN state must match the registered billing address.";
}

export const gstinRequest = z.object({
  gstin: z.string().trim().toUpperCase().min(1).max(30), stateCode: stateCode.optional(),
}).strict();
export const businessFields = z.object({
  profileName: text("Profile name", 80), companyName: text("Registered company name", 150),
  tradeName: optional(text("Trade name", 150)), gstRegistration: registration,
  gstin: optional(z.string().trim().toUpperCase().max(30)), website: optional(website),
  contactName: text("Contact name", 100), designation: optional(text("Designation", 100)),
  billingEmail: email, accountsEmail: optional(email), mobile, alternateMobile: optional(mobile),
  isDefault: z.boolean().default(false),
}).strict();
export const billingAddressInput = addressFields.extend({
  line2: optional(text("Address line 2", 140)), locality: optional(text("Locality", 100)),
}).strict();
export const addressChoice = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("saved"), id: z.uuid() }).strict(),
  z.object({ mode: z.literal("manual"), details: billingAddressInput }).strict(),
]);
export const businessInput = businessFields.extend({ address: addressChoice });
export const individualBillingInput = z.object({
  fullName: text("Full name", 100), billingEmail: email, mobile, address: addressChoice,
}).strict();

export function registrationError(status: z.infer<typeof registration>, gstin: string | null | undefined, state?: string) {
  if (status === "UNREGISTERED") return gstin ? "Remove the GSTIN for an unregistered business." : undefined;
  if (!gstin) return "GSTIN is required for a GST-registered business.";
  return gstinError(gstin, state);
}
