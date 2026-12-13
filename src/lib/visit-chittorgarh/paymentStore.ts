import { invalidatePartnershipSummaryCache } from '../partnership/partnershipStore.ts';
import { syncVisitContributionInTx } from '../partnership/syncVisitContribution.ts';
import { generateSecureId } from '../mail/mailer.ts';
import { calculateVisitChittorgarhFinancials, fromPaise, toPaise } from './calculator.ts';
import { deriveVisitInvoiceStatus } from './invoiceStore.ts';
import type { VisitChittorgarhRepository } from './repository.ts';
import { applyInvoiceDeltaInTx, invalidateVisitSummaryCache } from './summaryService.ts';
import type {
  CustomerPaymentStage,
  VisitChittorgarhContributionDoc,
  VisitChittorgarhCustomer,
  VisitChittorgarhInvoice,
  VisitChittorgarhPaymentDoc,
  VisitChittorgarhReceiptDoc,
  VisitChittorgarhSettingsDoc,
  VisitChittorgarhSupplierPaymentDoc,
  VisitChittorgarhSupplierPaymentInput,
  VisitInvoiceStatus,
  VisitPaymentMethod,
} from './types.ts';

export interface RecordCustomerPaymentUpdate {
  invoiceId: string;
  amountReceived: number;
  method: VisitPaymentMethod;
  paymentStage: CustomerPaymentStage;
  paymentDate: string;
  upiReference?: string;
  remarks?: string;
}

export interface RecordSupplierPaymentsUpdate {
  invoiceId: string;
  supplierPayments: VisitChittorgarhSupplierPaymentInput[];
  serviceCompleted?: boolean;
}

export interface CollectPendingPaymentInput {
  invoiceId: string;
  paymentAmount: number;
  method: VisitPaymentMethod;
  paymentDate: string;
  upiReference?: string;
  remarks?: string;
  idempotencyKey: string;
}

export interface CollectPendingPaymentResult {
  invoice: VisitChittorgarhInvoice;
  payment: VisitChittorgarhPaymentDoc;
  receipt: VisitChittorgarhReceiptDoc;
  newlyReceived: number;
  previousReceived: number;
  previousStatus: VisitInvoiceStatus;
  deduplicated: boolean;
}

function sanitizePaymentMarkerId(idempotencyKey: string): string {
  const safe = idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return `workspace_settings_pay_${safe}`;
}

/**
 * Atomic, idempotent incremental pending payment settlement against an existing Visit Chittorgarh invoice.
 * - Rejects zero, negative, and overpayments in integer paise.
 * - Creates a new linked payment transaction & receipt while preserving prior payment history.
 * - Updates original invoice, customer timestamp, dashboard summary, and Sawariya Ji contribution atomically.
 * - Preserves original invoiceNumber, issueDate, services, supplier costs, and contribution rates.
 */
export async function collectPendingVisitCustomerPayment(
  repo: VisitChittorgarhRepository,
  input: CollectPendingPaymentInput,
  actorEmail: string
): Promise<CollectPendingPaymentResult> {
  const payPaise = toPaise(input.paymentAmount);
  if (payPaise <= 0) {
    throw new Error('Payment amount must be greater than ₹0.00.');
  }

  const markerId = sanitizePaymentMarkerId(input.idempotencyKey);

  // Fast idempotency check by indexed field if already processed
  const existingPaymentsByKey = await repo.findInSubcollection<VisitChittorgarhPaymentDoc>(
    'payments',
    'idempotencyKey',
    input.idempotencyKey,
    1
  );
  if (existingPaymentsByKey.length > 0) {
    const dupPay = existingPaymentsByKey[0];
    const [inv, receiptsByKey] = await Promise.all([
      repo.getDoc<VisitChittorgarhInvoice>(dupPay.invoiceId, 'invoices'),
      repo.findInSubcollection<VisitChittorgarhReceiptDoc>(
        'receipts',
        'idempotencyKey',
        input.idempotencyKey,
        1
      ),
    ]);
    if (inv) {
      return {
        invoice: inv,
        payment: dupPay,
        receipt:
          receiptsByKey[0] || {
            id: `receipt_${dupPay.id}`,
            docType: 'receipt',
            businessId: 'visit_chittorgarh',
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            paymentId: dupPay.id,
            customerId: inv.customerId,
            amount: dupPay.amount,
            method: dupPay.method,
            paymentDate: dupPay.paymentDate,
            note: `Receipt linked to ${dupPay.id}`,
            status: 'ACTIVE',
            previousReceivedAmount: dupPay.previousReceivedAmount,
            totalPaidToDate: inv.amountReceived,
            remainingBalance: inv.balanceDue,
            upiReference: dupPay.upiReference,
            remarks: dupPay.remarks,
            createdAt: dupPay.createdAt,
          },
        newlyReceived: dupPay.amount,
        previousReceived: dupPay.previousReceivedAmount ?? Math.max(0, inv.amountReceived - dupPay.amount),
        previousStatus: inv.status,
        deduplicated: true,
      };
    }
  }

  const result = await repo.runTransaction(async (tx) => {
    const markerDoc = await tx.getDoc<VisitChittorgarhSettingsDoc>(markerId, 'settings');
    const existing = await tx.getDoc<VisitChittorgarhInvoice>(input.invoiceId, 'invoices');
    if (!existing || existing.docType !== 'invoice') {
      throw new Error('Invoice not found.');
    }
    if (existing.businessId && existing.businessId !== 'visit_chittorgarh') {
      throw new Error('Namespace mismatch: invoice does not belong to Visit Chittorgarh.');
    }
    if (existing.status === 'CANCELLED') {
      throw new Error('Cannot collect payment on a cancelled invoice.');
    }

    const totalBillingPaise = toPaise(existing.finalCustomerBilling);
    const prevReceivedPaise = toPaise(existing.amountReceived);
    const outstandingPaise = Math.max(0, totalBillingPaise - prevReceivedPaise);

    if (markerDoc) {
      const paymentFallback = await tx.getDoc<VisitChittorgarhPaymentDoc>(
        `payment_${existing.id}`,
        'payments'
      );
      return {
        invoice: existing,
        payment:
          paymentFallback || {
            id: `payment_${existing.id}`,
            docType: 'payment',
            businessId: 'visit_chittorgarh',
            invoiceId: existing.id,
            invoiceNumber: existing.invoiceNumber,
            customerId: existing.customerId,
            amount: fromPaise(payPaise),
            method: input.method,
            paymentStage: existing.customerPayment.paymentStage,
            paymentDate: input.paymentDate,
            upiReference: (input.upiReference || '').trim(),
            remarks: (input.remarks || '').trim(),
            status: 'ACTIVE',
            createdAt: existing.updatedAt,
            updatedAt: existing.updatedAt,
          },
        receipt: {
          id: `receipt_${existing.id}`,
          docType: 'receipt' as const,
          businessId: 'visit_chittorgarh' as const,
          invoiceId: existing.id,
          invoiceNumber: existing.invoiceNumber,
          paymentId: paymentFallback?.id || `payment_${existing.id}`,
          customerId: existing.customerId,
          amount: fromPaise(payPaise),
          method: input.method,
          paymentDate: input.paymentDate,
          note: `Receipt linked to ${existing.invoiceNumber}`,
          status: 'ACTIVE' as const,
          totalPaidToDate: existing.amountReceived,
          remainingBalance: existing.balanceDue,
          createdAt: existing.updatedAt,
        },
        newlyReceived: fromPaise(payPaise),
        previousReceived: existing.amountReceived,
        previousStatus: existing.status,
        deduplicated: true,
      };
    }

    if (outstandingPaise <= 0) {
      throw new Error(`Invoice ${existing.invoiceNumber} is already fully paid.`);
    }
    if (payPaise > outstandingPaise) {
      throw new Error(
        `Amount ₹${fromPaise(payPaise).toFixed(2)} exceeds outstanding balance of ₹${fromPaise(
          outstandingPaise
        ).toFixed(2)}.`
      );
    }

    const newTotalReceivedPaise = prevReceivedPaise + payPaise;
    const newTotalReceivedRupees = fromPaise(newTotalReceivedPaise);

    const calc = calculateVisitChittorgarhFinancials({
      services: existing.services,
      discountAmount: existing.discountAmount,
      additionalCharges: existing.additionalCharges,
      additionalBusinessExpenses: existing.internalFinancials.additionalBusinessExpenses,
      amountReceived: newTotalReceivedRupees,
      serviceCompleted: existing.serviceCompleted,
      appliedContributionRate:
        existing.partnershipPreview?.appliedContributionRate ??
        existing.internalFinancials.sawariyaJiContributionRate ??
        5,
      supplierPayments: existing.internalFinancials.supplierPayments,
    });

    const [existingContribution, existingCustomer] = await Promise.all([
      tx.getDoc<VisitChittorgarhContributionDoc>(`contribution_${existing.id}`, 'contributions'),
      existing.customerId
        ? tx.getDoc<VisitChittorgarhCustomer>(existing.customerId, 'customers')
        : Promise.resolve(null),
    ]);

    const now = new Date().toISOString();
    const status = deriveVisitInvoiceStatus(calc.finalCustomerBilling, calc.amountReceived);
    const stage: CustomerPaymentStage =
      calc.balanceDue === 0 ? 'FULL_PAYMENT_RECEIVED' : 'ADVANCE_RECEIVED';

    const cleanRef = (input.upiReference || '').trim();
    const cleanRemarks = (input.remarks || '').trim();

    const baseNextInv: VisitChittorgarhInvoice = {
      ...existing,
      status,
      amountReceived: calc.amountReceived,
      balanceDue: calc.balanceDue,
      customerPayment: {
        method: input.method,
        paymentStage: stage,
        amountReceived: calc.amountReceived,
        paymentDate: input.paymentDate,
        upiReference: cleanRef || existing.customerPayment.upiReference || '',
        remarks: cleanRemarks || existing.customerPayment.remarks || '',
      },
      internalFinancials: {
        ...existing.internalFinancials,
        pendingSupplierCostCount: calc.pendingSupplierCostCount,
        estimatedSupplierCostCount: calc.estimatedSupplierCostCount,
        hasUnknownSupplierCost: calc.hasUnknownSupplierCost,
        hasEstimatedSupplierCost: calc.hasEstimatedSupplierCost,
        allSupplierCostsConfirmed: calc.allSupplierCostsConfirmed,
        financialFinalizationStatus: calc.financialFinalizationStatus,
        estimatedExpectedProfit: calc.estimatedExpectedProfit,
        provisionalRealizedProfit: calc.provisionalRealizedProfit,
        expectedProfit: calc.expectedProfit,
        realizedProfit: calc.realizedProfit,
        eligibleForContribution: calc.eligibleForContribution,
        sawariyaJiContribution: calc.sawariyaJiContribution,
        projectedContributionOnFullDelivery: calc.projectedContributionOnFullDelivery,
        remainingBusinessProfit: calc.remainingBusinessProfit,
      },
      updatedAt: now,
    };

    const syncedContrib = await syncVisitContributionInTx(tx, {
      invoice: baseNextInv,
      calc,
      existingContribution,
      actorEmail,
      now,
    });

    const isFinalized = calc.financialFinalizationStatus === 'FINALIZED';
    const nextInv: VisitChittorgarhInvoice = {
      ...baseNextInv,
      internalFinancials: {
        ...baseNextInv.internalFinancials,
        sawariyaJiContributionRate: syncedContrib.partnershipPreview.appliedContributionRate ?? 5,
        sawariyaJiContribution: isFinalized ? syncedContrib.actualContributionAmount : null,
        remainingBusinessProfit: isFinalized ? syncedContrib.remainingBusinessProfit : null,
      },
      partnershipPreview: syncedContrib.partnershipPreview,
    };

    await applyInvoiceDeltaInTx(tx, Boolean(existing.isTest), existing, nextInv, false);
    await tx.setDoc(nextInv);

    if (existingCustomer) {
      await tx.setDoc({
        ...existingCustomer,
        updatedAt: now,
      });
    }

    const newPaymentId = generateSecureId('payment');
    const newReceiptId = generateSecureId('receipt');

    const paymentDoc: VisitChittorgarhPaymentDoc = {
      id: newPaymentId,
      docType: 'payment',
      businessId: 'visit_chittorgarh',
      invoiceId: existing.id,
      invoiceNumber: existing.invoiceNumber,
      customerId: existing.customerId,
      amount: fromPaise(payPaise),
      method: input.method,
      paymentStage: stage,
      paymentDate: input.paymentDate,
      upiReference: cleanRef,
      remarks: cleanRemarks || `Pending balance installment collected (${existing.invoiceNumber})`,
      status: 'ACTIVE',
      idempotencyKey: input.idempotencyKey,
      previousReceivedAmount: existing.amountReceived,
      isTest: Boolean(existing.isTest),
      testRunId: existing.testRunId,
      createdAt: now,
      updatedAt: now,
    };
    await tx.setDoc(paymentDoc);

    const receiptDoc: VisitChittorgarhReceiptDoc = {
      id: newReceiptId,
      docType: 'receipt',
      businessId: 'visit_chittorgarh',
      invoiceId: existing.id,
      invoiceNumber: existing.invoiceNumber,
      paymentId: newPaymentId,
      customerId: existing.customerId,
      amount: fromPaise(payPaise),
      method: input.method,
      paymentDate: input.paymentDate,
      note: `Payment receipt linked to ${existing.invoiceNumber} (${newPaymentId})`,
      status: 'ACTIVE',
      idempotencyKey: input.idempotencyKey,
      previousReceivedAmount: existing.amountReceived,
      totalPaidToDate: calc.amountReceived,
      remainingBalance: calc.balanceDue,
      upiReference: cleanRef,
      remarks: cleanRemarks,
      isTest: Boolean(existing.isTest),
      testRunId: existing.testRunId,
      createdAt: now,
    };
    await tx.setDoc(receiptDoc);

    await tx.setDoc({
      id: markerId as unknown as VisitChittorgarhSettingsDoc['id'],
      docType: 'settings',
      businessId: 'visit_chittorgarh',
      tradeName: 'Visit Chittorgarh',
      founderName: '',
      founderDesignation: '',
      website: '',
      email: '',
      phone: '',
      location: '',
      invoicePrefix: 'VC',
      updatedAt: now,
    });

    return {
      invoice: nextInv,
      payment: paymentDoc,
      receipt: receiptDoc,
      newlyReceived: fromPaise(payPaise),
      previousReceived: existing.amountReceived,
      previousStatus: existing.status,
      deduplicated: false,
    };
  });

  if (!result.deduplicated) {
    invalidateVisitSummaryCache();
    invalidatePartnershipSummaryCache();
  }
  return result;
}

export async function recordVisitCustomerPayment(
  repo: VisitChittorgarhRepository,
  input: RecordCustomerPaymentUpdate,
  actorEmail: string
): Promise<VisitChittorgarhInvoice> {
  const updated = await repo.runTransaction(async (tx) => {
    const existing = await tx.getDoc<VisitChittorgarhInvoice>(input.invoiceId, 'invoices');
    if (!existing || existing.docType !== 'invoice') {
      throw new Error('Invoice not found.');
    }
    if (existing.status === 'CANCELLED') {
      throw new Error('Cannot record payment on a cancelled invoice.');
    }

    const calc = calculateVisitChittorgarhFinancials({
      services: existing.services,
      discountAmount: existing.discountAmount,
      additionalCharges: existing.additionalCharges,
      additionalBusinessExpenses: existing.internalFinancials.additionalBusinessExpenses,
      amountReceived: input.amountReceived,
      serviceCompleted: existing.serviceCompleted,
      supplierPayments: existing.internalFinancials.supplierPayments,
    });

    const existingContribution = await tx.getDoc<VisitChittorgarhContributionDoc>(
      `contribution_${existing.id}`,
      'contributions'
    );
    const paymentId = `payment_${existing.id}`;
    const receiptId = `receipt_${existing.id}`;
    const existingPaymentDoc = await tx.getDoc<VisitChittorgarhPaymentDoc>(paymentId, 'payments');
    const existingReceiptDoc = await tx.getDoc<VisitChittorgarhReceiptDoc>(receiptId, 'receipts');

    const now = new Date().toISOString();
    const status = deriveVisitInvoiceStatus(calc.finalCustomerBilling, calc.amountReceived);
    const stage: CustomerPaymentStage =
      calc.amountReceived <= 0
        ? 'PAYMENT_NOT_RECEIVED'
        : calc.balanceDue === 0
        ? 'FULL_PAYMENT_RECEIVED'
        : input.paymentStage === 'PAYMENT_NOT_RECEIVED'
        ? 'ADVANCE_RECEIVED'
        : input.paymentStage;

    const baseNextInv: VisitChittorgarhInvoice = {
      ...existing,
      status,
      amountReceived: calc.amountReceived,
      balanceDue: calc.balanceDue,
      customerPayment: {
        method: input.method,
        paymentStage: stage,
        amountReceived: calc.amountReceived,
        paymentDate: input.paymentDate,
        upiReference: (input.upiReference || '').trim(),
        remarks: (input.remarks || '').trim(),
      },
      internalFinancials: {
        ...existing.internalFinancials,
        pendingSupplierCostCount: calc.pendingSupplierCostCount,
        estimatedSupplierCostCount: calc.estimatedSupplierCostCount,
        hasUnknownSupplierCost: calc.hasUnknownSupplierCost,
        hasEstimatedSupplierCost: calc.hasEstimatedSupplierCost,
        allSupplierCostsConfirmed: calc.allSupplierCostsConfirmed,
        financialFinalizationStatus: calc.financialFinalizationStatus,
        estimatedExpectedProfit: calc.estimatedExpectedProfit,
        provisionalRealizedProfit: calc.provisionalRealizedProfit,
        expectedProfit: calc.expectedProfit,
        realizedProfit: calc.realizedProfit,
        eligibleForContribution: calc.eligibleForContribution,
        sawariyaJiContribution: calc.sawariyaJiContribution,
        projectedContributionOnFullDelivery: calc.projectedContributionOnFullDelivery,
        remainingBusinessProfit: calc.remainingBusinessProfit,
      },
      updatedAt: now,
    };

    const syncedContrib = await syncVisitContributionInTx(tx, {
      invoice: baseNextInv,
      calc,
      existingContribution,
      actorEmail,
      now,
    });

    const isFinalized = calc.financialFinalizationStatus === 'FINALIZED';
    const nextInv: VisitChittorgarhInvoice = {
      ...baseNextInv,
      internalFinancials: {
        ...baseNextInv.internalFinancials,
        sawariyaJiContributionRate: syncedContrib.partnershipPreview.appliedContributionRate ?? 5,
        sawariyaJiContribution: isFinalized ? syncedContrib.actualContributionAmount : null,
        remainingBusinessProfit: isFinalized ? syncedContrib.remainingBusinessProfit : null,
      },
      partnershipPreview: syncedContrib.partnershipPreview,
    };

    await applyInvoiceDeltaInTx(tx, Boolean(existing.isTest), existing, nextInv, false);
    await tx.setDoc(nextInv);

    if (calc.amountReceived > 0) {
      const paymentDoc: VisitChittorgarhPaymentDoc = {
        id: paymentId,
        docType: 'payment',
        businessId: 'visit_chittorgarh',
        invoiceId: existing.id,
        invoiceNumber: existing.invoiceNumber,
        customerId: existing.customerId,
        amount: calc.amountReceived,
        method: input.method,
        paymentStage: stage,
        paymentDate: input.paymentDate,
        upiReference: (input.upiReference || '').trim(),
        remarks: (input.remarks || '').trim(),
        status: 'ACTIVE',
        isTest: Boolean(existing.isTest),
        testRunId: existing.testRunId,
        createdAt: existingPaymentDoc?.createdAt || existing.createdAt,
        updatedAt: now,
      };
      await tx.setDoc(paymentDoc);

      const receiptDoc: VisitChittorgarhReceiptDoc = {
        id: receiptId,
        docType: 'receipt',
        businessId: 'visit_chittorgarh',
        invoiceId: existing.id,
        invoiceNumber: existing.invoiceNumber,
        paymentId,
        customerId: existing.customerId,
        amount: calc.amountReceived,
        method: input.method,
        paymentDate: input.paymentDate,
        note: `Receipt linked to ${paymentId} (does not duplicate revenue)`,
        status: 'ACTIVE',
        isTest: Boolean(existing.isTest),
        testRunId: existing.testRunId,
        createdAt: existingReceiptDoc?.createdAt || existing.createdAt,
      };
      await tx.setDoc(receiptDoc);
    } else if (existingPaymentDoc || existingReceiptDoc) {
      const priorAmount = existingPaymentDoc?.amount || existing.amountReceived || 0;
      if (existingPaymentDoc) {
        await tx.setDoc({
          ...existingPaymentDoc,
          amount: 0,
          paymentStage: 'PAYMENT_NOT_RECEIVED',
          status: 'REFUNDED',
          refundedAmount: priorAmount,
          refundDate: now.slice(0, 10),
          remarks: (input.remarks || '').trim() || `Full refund of ₹${priorAmount.toFixed(2)} processed`,
          updatedAt: now,
        });
      }
      if (existingReceiptDoc) {
        await tx.setDoc({
          ...existingReceiptDoc,
          amount: 0,
          status: 'REFUNDED',
          refundedAmount: priorAmount,
          refundDate: now.slice(0, 10),
          note: `Receipt voided after full refund of ₹${priorAmount.toFixed(2)} (original history preserved)`,
        });
      }
    }

    return nextInv;
  });

  invalidateVisitSummaryCache();
  return updated;
}

export async function recordVisitSupplierPayments(
  repo: VisitChittorgarhRepository,
  input: RecordSupplierPaymentsUpdate,
  actorEmail: string
): Promise<VisitChittorgarhInvoice> {
  const updated = await repo.runTransaction(async (tx) => {
    const existing = await tx.getDoc<VisitChittorgarhInvoice>(input.invoiceId, 'invoices');
    if (!existing || existing.docType !== 'invoice') {
      throw new Error('Invoice not found.');
    }
    if (existing.status === 'CANCELLED') {
      throw new Error('Cannot update supplier payments on a cancelled invoice.');
    }

    const serviceCompleted = input.serviceCompleted ?? existing.serviceCompleted;
    const calc = calculateVisitChittorgarhFinancials({
      services: existing.services,
      discountAmount: existing.discountAmount,
      additionalCharges: existing.additionalCharges,
      additionalBusinessExpenses: existing.internalFinancials.additionalBusinessExpenses,
      amountReceived: existing.amountReceived,
      serviceCompleted,
      supplierPayments: input.supplierPayments,
    });

    const existingContribution = await tx.getDoc<VisitChittorgarhContributionDoc>(
      `contribution_${existing.id}`,
      'contributions'
    );

    const now = new Date().toISOString();
    const isFinalized = calc.financialFinalizationStatus === 'FINALIZED';
    const baseNextInv: VisitChittorgarhInvoice = {
      ...existing,
      serviceCompleted,
      internalFinancials: {
        ...existing.internalFinancials,
        totalSupplierAmountPaid: calc.totalSupplierAmountPaid,
        supplierBalancePending: calc.supplierBalancePending,
        financialFinalizationStatus: calc.financialFinalizationStatus,
        expectedProfit: calc.expectedProfit,
        realizedProfit: calc.realizedProfit,
        eligibleForContribution: calc.eligibleForContribution,
        sawariyaJiContribution: calc.sawariyaJiContribution,
        projectedContributionOnFullDelivery: calc.projectedContributionOnFullDelivery,
        remainingBusinessProfit: calc.remainingBusinessProfit,
        supplierPayments: input.supplierPayments,
      },
      updatedAt: now,
    };

    const syncedContrib = await syncVisitContributionInTx(tx, {
      invoice: baseNextInv,
      calc,
      existingContribution,
      actorEmail,
      now,
    });

    const nextInv: VisitChittorgarhInvoice = {
      ...baseNextInv,
      internalFinancials: {
        ...baseNextInv.internalFinancials,
        sawariyaJiContributionRate: syncedContrib.partnershipPreview.appliedContributionRate ?? 5,
        sawariyaJiContribution: isFinalized ? syncedContrib.actualContributionAmount : null,
        remainingBusinessProfit: isFinalized ? syncedContrib.remainingBusinessProfit : null,
      },
      partnershipPreview: syncedContrib.partnershipPreview,
    };

    await applyInvoiceDeltaInTx(tx, Boolean(existing.isTest), existing, nextInv, false);
    await tx.setDoc(nextInv);

    for (const sp of input.supplierPayments) {
      const spId = sp.id.startsWith('supplier_payment_')
        ? sp.id
        : `supplier_payment_${existing.id}_${sp.serviceLineId}`;
      const spDoc: VisitChittorgarhSupplierPaymentDoc = {
        id: spId,
        docType: 'supplier_payment',
        businessId: 'visit_chittorgarh',
        invoiceId: existing.id,
        serviceLineId: sp.serviceLineId,
        serviceName: sp.serviceName,
        supplierRole: sp.supplierRole,
        supplierName: sp.supplierName,
        agreedCost: sp.agreedCost,
        amountPaid: sp.amountPaid,
        method: sp.method,
        paymentDate: sp.paymentDate,
        transactionRef: sp.transactionRef,
        remarks: sp.remarks,
        isTest: Boolean(existing.isTest),
        testRunId: existing.testRunId,
        createdAt: existing.createdAt,
        updatedAt: now,
      };
      await tx.setDoc(spDoc);
    }

    return nextInv;
  });

  invalidateVisitSummaryCache();
  return updated;
}
