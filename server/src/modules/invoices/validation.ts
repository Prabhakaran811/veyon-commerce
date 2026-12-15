import { z } from "zod";
import { billingAddressInput, stateCode } from "../customer-account/validation";
import { sellerInput } from "../checkout/validation";

export const invoiceText = (max:number) => z.string().trim().max(max).refine(value=>!/[\u0000-\u001f\u007f<>]/u.test(value));
export const invoiceSettings = z.object({
  prefix:z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,3}$/),
  start:z.number().int().min(1).max(999999),
  mode:z.enum(["MANUAL","DISPATCH"]),
  registration:z.enum(["REGULAR","COMPOSITION","UNREGISTERED"]),
  verifiedGstin:z.string().trim().toUpperCase().regex(/^[A-Z0-9]{15}$/).nullable(),
  eInvoice:z.enum(["UNREVIEWED","NOT_REQUIRED","REQUIRED"]),
  allowExempt:z.boolean(),
  signatory:invoiceText(120),
  designation:invoiceText(100),
  footer:invoiceText(500),
  terms:invoiceText(500),
  showPo:z.boolean(),
  showHsn:z.boolean().default(true),
  showWords:z.boolean().default(true),
}).strict();
export type InvoiceSettingsValue=z.output<typeof invoiceSettings>;
export const defaults:InvoiceSettingsValue={
  prefix:"VEY",start:1,mode:"MANUAL",registration:"UNREGISTERED",verifiedGstin:null,eInvoice:"UNREVIEWED",
  allowExempt:false,signatory:"",designation:"",footer:"",terms:"",showPo:true,showHsn:true,showWords:true,
};
const money=z.string().regex(/^\d{1,20}\.\d{2}$/);
export const taxPart=z.object({kind:z.enum(["CGST","SGST","UTGST","IGST"]),rate:money,value:money});
const address=billingAddressInput.passthrough();
export const orderTaxSnapshot=z.object({
  seller:sellerInput,delivery:address,billing:z.object({
    stateCode,address:address.optional(),
    contact:z.object({fullName:z.string().min(1)}).optional(),
    profile:z.object({companyName:z.string().min(1),gstin:z.string().nullable().optional(),registeredAddress:address.optional()}).optional(),
  }),placeOfSupply:stateCode,
  shipping:z.object({pickup:z.boolean().optional()}),
  summary:z.object({
    taxable:money,productTax:money,shipping:money,shippingTax:money,totalTax:money,payable:money,
    shippingTaxBreakdown:z.array(taxPart),codFee:money.default("0.00"),codFeeTax:money.default("0.00"),codFeeTaxBreakdown:z.array(taxPart).default([]),
  }),
  extra:z.object({purchaseOrder:z.string().optional(),projectReference:z.string().optional()}).nullable(),
});
export const orderTaxLine=z.object({
  name:z.string().min(1),sku:z.string(),unit:z.string(),
  hsn:z.preprocess(value=>value===null||(typeof value==="string"&&!value.trim())?undefined:value,
    z.string().trim().regex(/^\d{4}(?:\d{2}){0,2}$/).optional()),
  price:z.object({effective:money,gstRate:money,priceIncludesGst:z.boolean()}),
  taxable:money,gst:money,total:money,taxes:z.array(taxPart),
});
