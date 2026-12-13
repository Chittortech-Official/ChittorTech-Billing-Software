import { generateSecureId } from '../mail/mailer.ts';
import { syncVisitContributionInTx } from '../partnership/syncVisitContribution.ts';
import { calculateVisitChittorgarhFinancials } from './calculator.ts';
import { deriveVisitInvoiceStatus } from './invoiceStore.ts';
import type { VisitChittorgarhRepository } from './repository.ts';
import { applyInvoiceDeltaInTx, invalidateVisitSummaryCache } from './summaryService.ts';
import type {
  CustomerPaymentStage,
  VisitChittorgarhContributionDoc,
  VisitChittorgarhInvoice,
  VisitChittorgarhPaymentDoc,
  VisitChittorgarhReceiptDoc,
  VisitChittorgarhSupplierPaymentDoc,
  VisitChittorgarhSupplierPaymentInput,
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

    const isRefund = calc.amountReceived < existing.amountReceived;
    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: 'visit_chittorgarh',
      action: 'PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: existing.id,
      summary: isRefund
        ? `Refund / adjustment on ${existing.invoiceNumber}: Previous ₹${existing.amountReceived.toFixed(2)} → Net ₹${calc.amountReceived.toFixed(2)} (${input.method})`
        : `Updated customer payment on ${existing.invoiceNumber}: ₹${calc.amountReceived.toFixed(2)} via ${input.method}`,
      actorEmail,
      isTest: Boolean(existing.isTest),
      testRunId: existing.testRunId,
      createdAt: now,
    });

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

    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: 'visit_chittorgarh',
      action: 'SUPPLIER_PAYMENT_UPDATED',
      entityType: 'supplier_payment',
      entityId: existing.id,
      summary: `Updated supplier payout tracking on ${existing.invoiceNumber} (Paid: ₹${calc.totalSupplierAmountPaid.toFixed(2)})`,
      actorEmail,
      isTest: Boolean(existing.isTest),
      testRunId: existing.testRunId,
      createdAt: now,
    });

    return nextInv;
  });

  invalidateVisitSummaryCache();
  return updated;
}
