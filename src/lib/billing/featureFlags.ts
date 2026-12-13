import type { BillingInvoice } from '@/types';

/**
 * Controls whether GST-specific UI workflows (GSTIN inputs, CGST/SGST/IGST rates,
 * HSN/SAC columns, Tax Invoices, and GSTR-1 reports) are exposed in the active workspace.
 *
 * Disabled by default per current ChittorTech operational policy.
 * All underlying GST calculation engine, schema validation, and database fields remain
 * intact for future government tenders, corporate contracts, or historical tax records.
 */
export const BILLING_FEATURE_FLAGS = {
  gstEnabled: process.env.NEXT_PUBLIC_ENABLE_GST_MODE === 'true',
} as const;

export function isHistoricalTaxableInvoice(invoice?: Partial<BillingInvoice> | null): boolean {
  if (!invoice) return false;
  return Number(invoice.taxTotal || 0) > 0 || invoice.documentType === 'TAX_INVOICE';
}

