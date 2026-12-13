import * as jsPdfNs from 'jspdf';
import * as autoTableNs from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { formatDateDDMMYYYY, formatINR } from '../billing/gstEngine.ts';
import type { PartnershipStatementPayload } from './types.ts';

const JsPdfCtor =
  (jsPdfNs as unknown as { jsPDF?: typeof jsPdfNs.jsPDF; default?: typeof jsPdfNs.jsPDF })
    .jsPDF ||
  (jsPdfNs as unknown as { default?: typeof jsPdfNs.jsPDF }).default ||
  (jsPdfNs as unknown as typeof jsPdfNs.jsPDF);

type AutoTableFn = (doc: jsPdfNs.jsPDF, options: autoTableNs.UserOptions) => void;

const rawAutoMod = autoTableNs as unknown as {
  default?: AutoTableFn | { default?: AutoTableFn };
  autoTable?: AutoTableFn;
};
const applyAutoTable: AutoTableFn =
  typeof rawAutoMod.default === 'function'
    ? rawAutoMod.default
    : typeof rawAutoMod.default === 'object' && typeof rawAutoMod.default?.default === 'function'
    ? rawAutoMod.default.default
    : typeof rawAutoMod.autoTable === 'function'
    ? rawAutoMod.autoTable
    : (rawAutoMod as unknown as AutoTableFn);

const REPORT_TITLES: Record<PartnershipStatementPayload['reportType'], string> = {
  MONTHLY: 'Monthly Contribution Statement',
  FINANCIAL_YEAR: 'Financial Year Contribution Statement',
  CUSTOM_RANGE: 'Custom Date-Range Contribution Statement',
  PROJECT_WISE: 'Project-Wise Profit & Contribution Report',
  PAYMENT_HISTORY: 'Contribution Payment & Disbursement History',
  PENDING_CONTRIBUTION: 'Pending Contribution Liability Statement',
  CONSOLIDATED_GROUP: 'Consolidated Group Contribution Report',
};

function sanitizeFilename(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function buildPartnershipPdfDocument(payload: PartnershipStatementPayload): {
  pdf: jsPdfNs.jsPDF;
  filename: string;
} {
  const isPaymentReport = payload.reportType === 'PAYMENT_HISTORY';
  const pdf = new JsPdfCtor({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });

  // Clean saffron-accented slate header (no internal infrastructure strings)
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, 297, 26, 'F');
  pdf.setFillColor(217, 119, 6);
  pdf.rect(0, 26, 297, 1.5, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(13.5);
  pdf.text(`Shri Sawariya Ji Partnership — ${REPORT_TITLES[payload.reportType]}`, 12, 10.5);

  pdf.setFontSize(8.5);
  pdf.setTextColor(226, 232, 240);
  pdf.text(
    `Business Scope: ${payload.businessDisplayName}   |   Reporting Period: ${payload.periodLabel}`,
    12,
    17
  );
  pdf.text(
    `Generated: ${formatDateDDMMYYYY(payload.generatedAt)}   |   Prepared By: ${payload.generatedBy}   |   Confidential Internal Financial Report`,
    12,
    22.5
  );

  // Executive KPI summary band
  const t = payload.totals;
  applyAutoTable(pdf, {
    startY: 31,
    head: [
      [
        'Projects / Bookings',
        'Total Billing',
        'Amount Received',
        'Supplier + Other Exp.',
        'Net Realized Profit',
        'Authorized Contribution',
        'Paid to Date',
        'Pending Liability',
        'Remaining Business Profit',
      ],
    ],
    body: [
      [
        `${t.totalProjects} (${t.exceptionalContributionCount} Exceptional)`,
        formatINR(t.totalBusinessBilling, 'INR '),
        formatINR(t.totalAmountReceived, 'INR '),
        formatINR(t.totalAttributableExpenses, 'INR '),
        formatINR(t.totalNetProfit, 'INR '),
        formatINR(t.totalSawariyaJiContribution, 'INR '),
        formatINR(t.totalContributionPaid, 'INR '),
        formatINR(t.totalPendingContribution, 'INR '),
        formatINR(t.remainingBusinessProfit, 'INR '),
      ],
    ],
    styles: { fontSize: 7.5, cellPadding: 2, halign: 'right' },
    headStyles: { fillColor: [255, 251, 235], textColor: [146, 64, 14], fontStyle: 'bold', halign: 'right' },
    columnStyles: { 0: { halign: 'left' } },
  });

  const lastY = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 52;

  if (isPaymentReport) {
    applyAutoTable(pdf, {
      startY: lastY + 5,
      head: [
        [
          'Payment Date',
          'Entity',
          'Type',
          'Ref / Invoice',
          'Project / Booking',
          'Method & UTR',
          'Temple Receipt',
          'Amount (INR)',
          'Recorded By',
          'Remarks',
        ],
      ],
      body: payload.payments.map((p) => [
        formatDateDDMMYYYY(p.paymentDate),
        p.originType === 'MISCELLANEOUS' || p.contributionId.startsWith('contribution_proj_misc_')
          ? 'Miscellaneous'
          : p.businessId === 'visit_chittorgarh'
          ? 'Visit Chittorgarh'
          : 'ChittorTech',
        p.entryType,
        p.projectRef,
        p.projectName.slice(0, 32),
        `${p.method}${p.transactionRef ? ` (${p.transactionRef})` : ''}`,
        p.templeReceiptNumber || '-',
        formatINR(p.amount, 'INR '),
        p.recordedBy,
        (p.remarks || '-').slice(0, 36),
      ]),
      styles: { fontSize: 7.2, cellPadding: 1.8 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  } else {
    applyAutoTable(pdf, {
      startY: lastY + 5,
      head: [
        [
          'Date',
          'Entity',
          'Ref / Invoice',
          'Customer & Project',
          'Billing',
          'Received',
          'Costs + Exp.',
          'Net Profit',
          'Rate',
          'Contribution',
          'Paid',
          'Pending',
          'Status',
        ],
      ],
      body: payload.contributions.map((c) => [
        formatDateDDMMYYYY(c.activityDate),
        c.originType === 'MISCELLANEOUS'
          ? 'Miscellaneous'
          : c.businessId === 'visit_chittorgarh'
          ? 'Visit Chittorgarh'
          : 'ChittorTech',
        c.projectRef,
        `${c.customerName} — ${c.projectName}`.slice(0, 34),
        c.agreedBillingAmount.toFixed(2),
        c.amountReceived.toFixed(2),
        c.totalExpenses.toFixed(2),
        c.netRealizedProfit.toFixed(2),
        c.isExceptionalRate
          ? `${c.appliedContributionRate}% (Exc.)`
          : `${c.appliedContributionRate}% (Std.)`,
        c.actualContributionAmount.toFixed(2),
        c.contributionPaid.toFixed(2),
        c.pendingContribution.toFixed(2),
        c.contributionStatus,
      ]),
      foot: [
        [
          'TOTAL',
          `${payload.contributions.length} rows`,
          '',
          '',
          t.totalBusinessBilling.toFixed(2),
          t.totalAmountReceived.toFixed(2),
          t.totalAttributableExpenses.toFixed(2),
          t.totalNetProfit.toFixed(2),
          `${t.standardContributionCount} Std / ${t.exceptionalContributionCount} Exc`,
          t.totalSawariyaJiContribution.toFixed(2),
          t.totalContributionPaid.toFixed(2),
          t.totalPendingContribution.toFixed(2),
          '',
        ],
      ],
      styles: { fontSize: 7, cellPadding: 1.7 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [255, 251, 235], textColor: [146, 64, 14], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  }

  const pageCount = pdf.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    pdf.setPage(i);
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `Shri Sawariya Ji Partnership • Confidential Internal Financial Report • Generated ${formatDateDDMMYYYY(
        payload.generatedAt
      )} • Page ${i} of ${pageCount}`,
      12,
      204
    );
  }

  const filename = sanitizeFilename(
    `SawariyaJi_${payload.reportType}_${payload.scope}_${payload.generatedAt.slice(0, 10)}.pdf`
  );
  return { pdf, filename };
}

export function downloadPartnershipPdf(payload: PartnershipStatementPayload): string {
  const { pdf, filename } = buildPartnershipPdfDocument(payload);
  pdf.save(filename);
  return filename;
}

export function buildPartnershipExcelWorkbook(payload: PartnershipStatementPayload): {
  workbook: XLSX.WorkBook;
  filename: string;
} {
  const wb = XLSX.utils.book_new();
  const t = payload.totals;

  // Sheet 1: Executive Summary
  const summaryRows = [
    { Field: 'Report Title', Value: `Shri Sawariya Ji Partnership — ${REPORT_TITLES[payload.reportType]}` },
    { Field: 'Business Scope', Value: payload.businessDisplayName },
    { Field: 'Reporting Period', Value: payload.periodLabel },
    { Field: 'Generated Date', Value: formatDateDDMMYYYY(payload.generatedAt) },
    { Field: 'Prepared By', Value: payload.generatedBy },
    { Field: 'Total Projects / Bookings', Value: t.totalProjects },
    { Field: 'Standard 5% Entries', Value: t.standardContributionCount },
    { Field: 'Authorized Exceptional Entries', Value: t.exceptionalContributionCount },
    { Field: 'Total Business Billing (INR)', Value: t.totalBusinessBilling },
    { Field: 'Total Amount Received (INR)', Value: t.totalAmountReceived },
    { Field: 'Total Supplier Costs (INR)', Value: t.totalSupplierCosts },
    { Field: 'Additional Business Expenses (INR)', Value: t.totalBusinessExpenses },
    { Field: 'Total Attributable Expenses (INR)', Value: t.totalAttributableExpenses },
    { Field: 'Total Net Realized Profit (INR)', Value: t.totalNetProfit },
    { Field: 'Standard 5% Benchmark Contribution (INR)', Value: t.totalStandardContribution },
    { Field: 'Authorized Applicable Contribution (INR)', Value: t.totalSawariyaJiContribution },
    { Field: 'Total Contribution Paid (INR)', Value: t.totalContributionPaid },
    { Field: 'Pending Contribution (INR)', Value: t.totalPendingContribution },
    { Field: 'Remaining Business Profit (INR)', Value: t.remainingBusinessProfit },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 38 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // Sheet 2: Contribution & Profit Ledger
  const ledgerRows = payload.contributions.map((c) => ({
    Date: formatDateDDMMYYYY(c.activityDate),
    Business:
      c.originType === 'MISCELLANEOUS'
        ? 'Miscellaneous / Other Income'
        : c.businessId === 'visit_chittorgarh'
        ? 'Visit Chittorgarh'
        : 'ChittorTech',
    Origin:
      c.originType === 'INVOICE'
        ? 'Tourism Invoice'
        : c.originType === 'MISCELLANEOUS'
        ? c.incomeCategory
          ? `Miscellaneous (${c.incomeCategory})`
          : 'Miscellaneous / Tip'
        : 'Manual Project',
    Reference: c.projectRef,
    Customer: c.customerName,
    Project: c.projectName,
    'Project Status': c.projectStatus,
    'Billing Amount (INR)': c.agreedBillingAmount,
    'Amount Received (INR)': c.amountReceived,
    'Supplier Costs (INR)': c.supplierCosts,
    'Additional Expenses (INR)': c.additionalExpenses,
    'Total Costs (INR)': c.totalExpenses,
    'Estimated Net Profit (INR)': c.estimatedNetProfit,
    'Realized Net Profit (INR)': c.netRealizedProfit,
    'Standard Rate %': c.standardContributionRate,
    'Applied Rate %': c.appliedContributionRate,
    'Rate Type': c.isExceptionalRate ? 'Authorized Exceptional' : 'Standard 5%',
    'Exception Reason': c.exceptionReason || '',
    'Historical Agreement Ref': c.historicalAgreementReference || '',
    'Standard 5% Benchmark (INR)': c.standardContributionAmount,
    'Authorized Contribution (INR)': c.actualContributionAmount,
    'Contribution Paid (INR)': c.contributionPaid,
    'Pending Contribution (INR)': c.pendingContribution,
    'Excess Adjustment (INR)': c.excessContribution,
    'Remaining Business Profit (INR)': c.remainingBusinessProfit,
    'Contribution Status': c.contributionStatus,
  }));
  const wsLedger = XLSX.utils.json_to_sheet(ledgerRows);
  XLSX.utils.book_append_sheet(wb, wsLedger, 'Project Ledger');

  // Sheet 3: Payment & Adjustment History
  const paymentRows = payload.payments.map((p) => ({
    'Payment Date': formatDateDDMMYYYY(p.paymentDate),
    Business: p.businessId === 'visit_chittorgarh' ? 'Visit Chittorgarh' : 'ChittorTech',
    'Entry Type': p.entryType,
    'Reference / Invoice': p.projectRef,
    Project: p.projectName,
    Amount: p.amount,
    Method: p.method,
    'Transaction / UTR Ref': p.transactionRef,
    'Temple Receipt No': p.templeReceiptNumber,
    Remarks: p.remarks,
    'Recorded By': p.recordedBy,
    'Recorded Timestamp': p.recordedAt,
  }));
  const wsPay = XLSX.utils.json_to_sheet(paymentRows);
  XLSX.utils.book_append_sheet(wb, wsPay, 'Payment History');

  // Sheet 4: Consolidated Business Breakdown
  const breakdownRows = [payload.byBusiness.visit_chittorgarh, payload.byBusiness.chittortech].map(
    (b) => ({
      Business: b.businessId === 'visit_chittorgarh' ? 'Visit Chittorgarh' : 'ChittorTech',
      Projects: b.totalProjects,
      Billing: b.totalBusinessBilling,
      Received: b.totalAmountReceived,
      'Total Costs': b.totalAttributableExpenses,
      'Net Profit': b.totalNetProfit,
      'Authorized Contribution': b.totalSawariyaJiContribution,
      Paid: b.totalContributionPaid,
      Pending: b.totalPendingContribution,
      'Remaining Profit': b.remainingBusinessProfit,
    })
  );
  const wsBiz = XLSX.utils.json_to_sheet(breakdownRows);
  XLSX.utils.book_append_sheet(wb, wsBiz, 'Entity Breakdown');

  const filename = sanitizeFilename(
    `SawariyaJi_${payload.reportType}_${payload.scope}_${payload.generatedAt.slice(0, 10)}.xlsx`
  );
  return { workbook: wb, filename };
}

export function downloadPartnershipExcel(payload: PartnershipStatementPayload): string {
  const { workbook, filename } = buildPartnershipExcelWorkbook(payload);
  XLSX.writeFile(workbook, filename);
  return filename;
}

