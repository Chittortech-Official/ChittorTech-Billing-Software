import type {
  CalculatedLineItem,
  DiscountType,
  GstConfig,
  InvoiceLineItemInput,
} from '@/types';
import {
  paiseToRupees,
  parseDecimalToPaise,
  roundHalfAwayFromZero,
} from '../numericInput.ts';

export const STANDARD_GST_RATES = [0, 5, 12, 18, 28] as const;

export function round2(value: number): number {
  return paiseToRupees(parseDecimalToPaise(value));
}

/**
 * Computes Indian Financial Year string (April 1 – March 31), e.g., "2026-27".
 */
export function getIndianFinancialYear(dateInput?: string | Date): string {
  const dt = dateInput ? new Date(dateInput) : new Date();
  const safeDate = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const year = safeDate.getFullYear();
  const month = safeDate.getMonth() + 1; // 1..12
  if (month >= 4) {
    return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
  }
  return `${year - 1}-${String(year % 100).padStart(2, '0')}`;
}

export function formatINR(amount: number, symbol = '₹'): string {
  const val = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateDDMMYYYY(raw?: string | Date | null): string {
  if (!raw) return '—';
  const str = String(raw).trim();
  if (/^\d{2}-\d{2}-\d{4}$/.test(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-');
    return `${d}-${m}-${y}`;
  }
  const dt = raw instanceof Date ? raw : new Date(str);
  if (Number.isNaN(dt.getTime())) return str;
  const d = String(dt.getDate()).padStart(2, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const y = dt.getFullYear();
  return `${d}-${m}-${y}`;
}

export function formatLongDateIN(raw?: string | Date | null): string {
  if (!raw) return '—';
  const dt = raw instanceof Date ? raw : new Date(String(raw));
  if (Number.isNaN(dt.getTime())) return String(raw);
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatAsiaKolkataDate(raw?: string | Date | null): string {
  if (!raw) return '—';
  const str = String(raw).trim();
  const dt =
    /^\d{4}-\d{2}-\d{2}$/.test(str)
      ? new Date(`${str}T12:00:00+05:30`)
      : raw instanceof Date
      ? raw
      : new Date(str);
  if (Number.isNaN(dt.getTime())) return str;
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Converts a rupee amount into Indian English words (Crore / Lakh / Thousand / Hundred / Paise).
 */
export function numberToIndianWords(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return 'Zero Rupees Only';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  const convertBelowThousand = (n: number): string => {
    let str = '';
    if (n >= 100) {
      str += `${ones[Math.floor(n / 100)]} Hundred `;
      n %= 100;
    }
    if (n > 0) {
      if (n < 20) {
        str += `${ones[n]} `;
      } else {
        str += `${tens[Math.floor(n / 10)]} `;
        if (n % 10 > 0) str += `${ones[n % 10]} `;
      }
    }
    return str;
  };

  const totalPaise = Math.max(0, parseDecimalToPaise(num));
  const integerPart = Math.floor(totalPaise / 100);
  const paisePart = totalPaise % 100;

  let rem = integerPart;
  let result = '';

  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  if (crore > 0) result += `${convertBelowThousand(crore)}Crore `;

  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  if (lakh > 0) result += `${convertBelowThousand(lakh)}Lakh `;

  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  if (thousand > 0) result += `${convertBelowThousand(thousand)}Thousand `;

  if (rem > 0) result += convertBelowThousand(rem);

  const rupeeText = (result.trim() || 'Zero') + ' Rupees';
  if (paisePart > 0) {
    const paiseText = convertBelowThousand(paisePart).trim();
    return `${rupeeText} and ${paiseText} Paise Only`.replace(/\s+/g, ' ');
  }
  return `${rupeeText} Only`.replace(/\s+/g, ' ');
}

function computeDiscountPaise(basePaise: number, type: DiscountType = 'NONE', value = 0): number {
  if (basePaise <= 0 || !Number.isFinite(value) || value <= 0 || type === 'NONE') return 0;
  if (type === 'PERCENT') {
    const pct = Math.min(100, Math.max(0, value));
    const bps = roundHalfAwayFromZero(pct * 100);
    return roundHalfAwayFromZero((basePaise * bps) / 10_000);
  }
  return Math.min(basePaise, Math.max(0, parseDecimalToPaise(value)));
}

export interface InvoiceCalculationResult {
  items: CalculatedLineItem[];
  subtotal: number;
  itemDiscountTotal: number;
  invoiceDiscountAmount: number;
  discountTotal: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  roundOff: number;
  grandTotal: number;
  amountInWords: string;
}

/**
 * Centralized deterministic GST & Invoice calculation engine.
 * Used identically on the client preview AND server-side before Firestore persistence.
 */
export function calculateInvoiceTotals(
  rawItems: InvoiceLineItemInput[],
  gstConfig: GstConfig
): InvoiceCalculationResult {
  const baseGstRate =
    gstConfig.taxType === 'EXEMPT' ? 0 : Math.max(0, Math.min(100, Number(gstConfig.gstRate) || 0));

  // Step 1: Compute line-level gross & line discounts in integer paise
  const preliminary = rawItems.map((item) => {
    const qty = Math.max(0, Number(item.qty) || 0);
    const ratePaise = Math.max(0, parseDecimalToPaise(item.rate));
    const rate = paiseToRupees(ratePaise);
    const grossPaise =
      item.manualAmount !== undefined && item.manualAmount !== null && item.manualAmount >= 0
        ? parseDecimalToPaise(item.manualAmount)
        : roundHalfAwayFromZero(qty * ratePaise);

    const discountPaise = computeDiscountPaise(
      grossPaise,
      item.discountType || 'NONE',
      Number(item.discountValue) || 0
    );
    const netAfterLineDiscountPaise = Math.max(0, grossPaise - discountPaise);

    const itemRate =
      gstConfig.taxType === 'EXEMPT'
        ? 0
        : item.gstRate !== undefined && item.gstRate !== null
        ? Math.max(0, Math.min(100, Number(item.gstRate)))
        : baseGstRate;

    return {
      ...item,
      qty,
      rate,
      grossPaise,
      discountPaise,
      netAfterLineDiscountPaise,
      grossAmount: paiseToRupees(grossPaise),
      discountAmount: paiseToRupees(discountPaise),
      netAfterLineDiscount: paiseToRupees(netAfterLineDiscountPaise),
      appliedGstRate: itemRate,
    };
  });

  const subtotalPaise = preliminary.reduce((s, it) => s + it.grossPaise, 0);
  const itemDiscountTotalPaise = preliminary.reduce((s, it) => s + it.discountPaise, 0);
  const netLinesSumPaise = preliminary.reduce((s, it) => s + it.netAfterLineDiscountPaise, 0);

  // Step 2: Invoice-level discount distributed proportionally so per-line GST remains accurate
  const invoiceDiscountPaise = computeDiscountPaise(
    netLinesSumPaise,
    gstConfig.invoiceDiscountType || 'NONE',
    Number(gstConfig.invoiceDiscountValue) || 0
  );

  let remainingInvDiscountPaise = invoiceDiscountPaise;
  const calculatedItemsPaise = preliminary.map((it, idx) => {
    let lineInvDiscountSharePaise = 0;
    if (invoiceDiscountPaise > 0 && netLinesSumPaise > 0) {
      if (idx === preliminary.length - 1) {
        lineInvDiscountSharePaise = remainingInvDiscountPaise;
      } else {
        lineInvDiscountSharePaise = roundHalfAwayFromZero(
          (it.netAfterLineDiscountPaise / netLinesSumPaise) * invoiceDiscountPaise
        );
        remainingInvDiscountPaise -= lineInvDiscountSharePaise;
      }
    }

    const taxablePaise = Math.max(0, it.netAfterLineDiscountPaise - lineInvDiscountSharePaise);

    let cgstRate = 0;
    let sgstRate = 0;
    let igstRate = 0;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;

    if (gstConfig.taxType === 'CGST_SGST' && it.appliedGstRate > 0) {
      cgstRate = round2(it.appliedGstRate / 2);
      sgstRate = round2(it.appliedGstRate / 2);
      cgstPaise = roundHalfAwayFromZero((taxablePaise * roundHalfAwayFromZero(cgstRate * 100)) / 10_000);
      sgstPaise = roundHalfAwayFromZero((taxablePaise * roundHalfAwayFromZero(sgstRate * 100)) / 10_000);
    } else if (gstConfig.taxType === 'IGST' && it.appliedGstRate > 0) {
      igstRate = it.appliedGstRate;
      igstPaise = roundHalfAwayFromZero((taxablePaise * roundHalfAwayFromZero(igstRate * 100)) / 10_000);
    }

    const taxPaise = cgstPaise + sgstPaise + igstPaise;
    const lineTotalPaise = taxablePaise + taxPaise;

    return {
      taxablePaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      item: {
        ...it,
        taxableAmount: paiseToRupees(taxablePaise),
        cgstRate,
        sgstRate,
        igstRate,
        cgstAmount: paiseToRupees(cgstPaise),
        sgstAmount: paiseToRupees(sgstPaise),
        igstAmount: paiseToRupees(igstPaise),
        taxAmount: paiseToRupees(taxPaise),
        lineTotal: paiseToRupees(lineTotalPaise),
      } satisfies CalculatedLineItem,
    };
  });

  const calculatedItems: CalculatedLineItem[] = calculatedItemsPaise.map((x) => x.item);
  const taxableValuePaise = calculatedItemsPaise.reduce((s, x) => s + x.taxablePaise, 0);
  const cgstTotalPaise = calculatedItemsPaise.reduce((s, x) => s + x.cgstPaise, 0);
  const sgstTotalPaise = calculatedItemsPaise.reduce((s, x) => s + x.sgstPaise, 0);
  const igstTotalPaise = calculatedItemsPaise.reduce((s, x) => s + x.igstPaise, 0);
  const taxTotalPaise = cgstTotalPaise + sgstTotalPaise + igstTotalPaise;
  const discountTotalPaise = itemDiscountTotalPaise + invoiceDiscountPaise;

  const rawGrandTotalPaise = taxableValuePaise + taxTotalPaise;
  const grandTotal = gstConfig.enableRoundOff
    ? Math.round(rawGrandTotalPaise / 100)
    : paiseToRupees(rawGrandTotalPaise);
  const grandTotalPaise = gstConfig.enableRoundOff ? grandTotal * 100 : rawGrandTotalPaise;
  const roundOff = gstConfig.enableRoundOff
    ? paiseToRupees(grandTotalPaise - rawGrandTotalPaise)
    : 0;

  return {
    items: calculatedItems,
    subtotal: paiseToRupees(subtotalPaise),
    itemDiscountTotal: paiseToRupees(itemDiscountTotalPaise),
    invoiceDiscountAmount: paiseToRupees(invoiceDiscountPaise),
    discountTotal: paiseToRupees(discountTotalPaise),
    taxableValue: paiseToRupees(taxableValuePaise),
    cgstTotal: paiseToRupees(cgstTotalPaise),
    sgstTotal: paiseToRupees(sgstTotalPaise),
    igstTotal: paiseToRupees(igstTotalPaise),
    taxTotal: paiseToRupees(taxTotalPaise),
    roundOff,
    grandTotal,
    amountInWords: numberToIndianWords(grandTotal),
  };
}
