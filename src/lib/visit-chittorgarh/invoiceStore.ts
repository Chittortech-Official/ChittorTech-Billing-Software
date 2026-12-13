import type { z } from 'zod';
import { generateSecureId } from '../mail/mailer.ts';
import { syncVisitContributionInTx } from '../partnership/syncVisitContribution.ts';
import { calculateVisitChittorgarhFinancials } from './calculator.ts';
import { resolveOrCreateCustomerInTx } from './customerStore.ts';
import { reserveNextVisitInvoiceNumberInTx } from './invoiceNumberService.ts';
import type { CursorPageResult, VisitChittorgarhRepository } from './repository.ts';
import { authorizeVisitDocumentSignature } from './signatureAuthorizationService.ts';
import { applyInvoiceDeltaInTx, invalidateVisitSummaryCache } from './summaryService.ts';
import type {
  CustomerFacingVisitInvoice,
  HotelAccommodationDetails,
  VisitChittorgarhContributionDoc,
  VisitChittorgarhCustomer,
  VisitChittorgarhExpenseDoc,
  VisitChittorgarhInvoice,
  VisitChittorgarhPaymentDoc,
  VisitChittorgarhReceiptDoc,
  VisitChittorgarhServiceLineInput,
  VisitChittorgarhSignatureRecordDoc,
  VisitChittorgarhStayDoc,
  VisitChittorgarhSupplierPaymentDoc,
  VisitChittorgarhSupplierPaymentInput,
  VisitChittorgarhVisitorGroupDoc,
  VisitInvoiceStatus,
} from './types.ts';
import { visitInvoiceSaveSchema } from './validation.ts';

export type VisitInvoiceSaveInput = z.input<typeof visitInvoiceSaveSchema>;

export function sanitizeInvoiceForCustomer(
  invoice: VisitChittorgarhInvoice
): CustomerFacingVisitInvoice {
  const {
    internalFinancials: _internal,
    partnershipPreview: _partnership,
    idempotencyKey: _idemp,
    ...customerSafe
  } = invoice;
  void _internal;
  void _partnership;
  void _idemp;

  return {
    ...customerSafe,
    services: customerSafe.services.map((s) => {
      const sanitizedDetails = { ...((s.details || {}) as Record<string, unknown>) };
      delete sanitizedDetails.guideName;
      return {
        ...s,
        supplierCostAgreed: null,
        supplierCostConfirmed: false,
        supplierCostStatus: undefined,
        supplierName: '',
        details: sanitizedDetails,
      };
    }),
  };
}

export function deriveVisitInvoiceStatus(
  finalCustomerBilling: number,
  amountReceived: number,
  currentStatus?: VisitInvoiceStatus
): VisitInvoiceStatus {
  if (currentStatus === 'CANCELLED') return 'CANCELLED';
  if (finalCustomerBilling <= 0) return 'DRAFT';
  if (amountReceived >= finalCustomerBilling) return 'PAID';
  if (amountReceived > 0) return 'PARTIAL';
  return 'UNPAID';
}

export async function queryVisitInvoicesPage(
  repo: VisitChittorgarhRepository,
  options?: {
    pageSize?: number;
    cursor?: string | null;
    statusFilter?: 'ALL' | VisitInvoiceStatus;
    searchQuery?: string;
    customerId?: string;
    includeTest?: boolean;
  }
): Promise<CursorPageResult<VisitChittorgarhInvoice> & { totalCount: number }> {
  const includeTest = options?.includeTest ?? false;
  const statusFilter = options?.statusFilter || 'ALL';
  const q = (options?.searchQuery || '').trim().toLowerCase();
  const customerId = (options?.customerId || '').trim();

  const hasFilter = statusFilter !== 'ALL' || Boolean(q) || Boolean(customerId);

  const page = await repo.queryPage<VisitChittorgarhInvoice>({
    subcollection: 'invoices',
    pageSize: options?.pageSize || 25,
    cursor: options?.cursor,
    sortField: 'createdAt',
    includeTest,
    filterFn: hasFilter
      ? (inv) => {
          if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
          if (customerId && inv.customerId !== customerId) return false;
          if (q) {
            const match =
              inv.invoiceNumber.toLowerCase().includes(q) ||
              inv.customerSnapshot.fullName.toLowerCase().includes(q) ||
              inv.customerSnapshot.mobileNumber.toLowerCase().includes(q) ||
              inv.tourDetails.destination.toLowerCase().includes(q);
            if (!match) return false;
          }
          return true;
        }
      : undefined,
  });

  const totalCount = hasFilter
    ? page.items.length
    : await repo.countSubcollection('invoices', includeTest);

  return { ...page, totalCount };
}

export async function listVisitInvoices(
  repo: VisitChittorgarhRepository,
  options?: { limit?: number; includeTest?: boolean }
): Promise<VisitChittorgarhInvoice[]> {
  const res = await queryVisitInvoicesPage(repo, {
    pageSize: options?.limit ?? 25,
    includeTest: options?.includeTest ?? false,
  });
  return res.items;
}

export async function getVisitInvoiceById(
  repo: VisitChittorgarhRepository,
  id: string
): Promise<VisitChittorgarhInvoice | null> {
  const doc = await repo.getDoc<VisitChittorgarhInvoice>(id, 'invoices');
  if (!doc || doc.docType !== 'invoice') return null;
  return doc;
}

/**
 * Atomically persists a Visit Chittorgarh invoice & all hierarchical subcollection docs:
 * - workspace/customers/customer_<id>
 * - workspace/visitor_groups/visitor_group_<id>
 * - workspace/stays/stay_<invoiceId>_<serviceLineId> (when hotel_accommodation included)
 * - workspace/invoices/invoice_<id>
 * - workspace/payments/payment_<invoiceId> + workspace/receipts/receipt_<invoiceId>
 * - workspace/supplier_payments/supplier_payment_<invoiceId>_<lineId>
 * - workspace/expenses/expense_<invoiceId>
 * - workspace/contributions/contribution_<invoiceId>
 * - workspace/signature_records/sig_<invoiceId>_r<rev>
 * - workspace/counters/counter_invoice_<fy> (or counter_invoice_test_<fy>)
 * - workspace/settings/dashboard_summary_{prod|test}
 * - workspace/audit_logs/audit_<id>
 */
export async function createOrUpdateVisitInvoice(
  repo: VisitChittorgarhRepository,
  rawInput: VisitInvoiceSaveInput,
  actorEmail: string
): Promise<{
  invoice: VisitChittorgarhInvoice;
  deduplicated: boolean;
  createdDocIds: string[];
}> {
  const parsed = visitInvoiceSaveSchema.parse(rawInput);
  const isTest = Boolean(parsed.isTest);
  const testRunId = parsed.testRunId;

  const createdDocIds: string[] = [];

  const result = await repo.runTransaction(async (tx) => {
    // 1. Targeted idempotency query before any writes (avoids counter increments on double click)
    if (!parsed.id) {
      const existingByIdemp = await tx.listByDocType<VisitChittorgarhInvoice>('invoice', 100);
      const duplicate = existingByIdemp.find(
        (inv) => inv.idempotencyKey === parsed.idempotencyKey
      );
      if (duplicate) {
        return { invoice: duplicate, deduplicated: true };
      }
    }

    const existingToEdit = parsed.id
      ? await tx.getDoc<VisitChittorgarhInvoice>(parsed.id, 'invoices')
      : null;

    if (parsed.id && (!existingToEdit || existingToEdit.docType !== 'invoice')) {
      throw new Error('Invoice not found for update.');
    }
    if (existingToEdit?.status === 'CANCELLED') {
      throw new Error('Cancelled invoices cannot be edited.');
    }
    if (existingToEdit) {
      const existingLegacyById = new Map(
        existingToEdit.services.map((line) => [line.id, line.category])
      );
      const retiredCategories = new Set([
        'pickup_drop',
        'tour_package',
        'sound_light_tickets',
        'other_custom',
      ]);
      for (const line of parsed.services) {
        if (
          retiredCategories.has(line.category) &&
          existingLegacyById.get(line.id) !== line.category
        ) {
          throw new Error(
            'Retired service categories cannot be newly added when editing an invoice.'
          );
        }
      }
    }

    // Normalize new Chittorgarh Fort Tickets lines strictly to total-amount mode (no quantity multiplication)
    const servicesForCalc: VisitChittorgarhServiceLineInput[] = parsed.services.map((s) => {
      if (!parsed.id && s.category === 'fort_tickets') {
        const detailTickets = (s.details as { numberOfTickets?: number | null })?.numberOfTickets;
        const resolvedCount =
          typeof detailTickets === 'number' && Number.isInteger(detailTickets) && detailTickets >= 1
            ? detailTickets
            : s.quantity;
        return {
          ...s,
          pricingMode: 'LUMP_SUM',
          quantity: resolvedCount,
          details: {
            ...(s.details || {}),
            numberOfTickets: resolvedCount,
          },
        };
      }
      return s as VisitChittorgarhServiceLineInput;
    });

    // 2. Server-authoritative integer-paise calculation
    const calc = calculateVisitChittorgarhFinancials({
      services: servicesForCalc,
      discountAmount: parsed.discountAmount,
      additionalCharges: parsed.additionalCharges,
      additionalBusinessExpenses: parsed.additionalBusinessExpenses,
      amountReceived: parsed.customerPayment.amountReceived,
      serviceCompleted: parsed.serviceCompleted,
      supplierPayments: parsed.supplierPayments as VisitChittorgarhSupplierPaymentInput[],
    });

    if (calc.finalCustomerBilling <= 0) {
      throw new Error(
        'Final invoice payable amount must be greater than ₹0.00 before issuing a commercial invoice.'
      );
    }

    // 3. Resolve/create customer & reserve invoice number BEFORE staging writes
    const { customer, created: customerCreated } = await resolveOrCreateCustomerInTx(
      tx,
      {
        ...parsed.customer,
        id: parsed.customerId || parsed.customer.id,
        isTest,
        testRunId,
      },
      actorEmail,
      parsed.tourDetails.visitDate
    );
    if (customerCreated) createdDocIds.push(`customers/${customer.id}`);

    const isCreate = !existingToEdit;
    const now = new Date().toISOString();

    let invoiceId: string;
    let invoiceNumber: string;
    let financialYear: string;

    if (isCreate) {
      invoiceId = generateSecureId('invoice');
      const reserved = await reserveNextVisitInvoiceNumberInTx(tx, parsed.issueDate, isTest);
      invoiceNumber = reserved.invoiceNumber;
      financialYear = reserved.financialYear;
      createdDocIds.push(`counters/${reserved.counterId}`);

      const updatedCustomer: VisitChittorgarhCustomer = {
        ...customer,
        totalVisits: (customer.totalVisits || 0) + 1,
        lastVisitDate: parsed.tourDetails.visitDate,
        updatedAt: now,
      };
      await tx.setDoc(updatedCustomer);
    } else {
      invoiceId = existingToEdit.id;
      invoiceNumber = existingToEdit.invoiceNumber;
      financialYear = existingToEdit.financialYear;
    }

    // 4. Automatic Electronic Authorization & Immutable Revision Snapshot
    const authorization = authorizeVisitDocumentSignature({
      invoiceId,
      invoiceNumber,
      finalCustomerBilling: calc.finalCustomerBilling,
      signingDate: existingToEdit?.authorization?.signingDate || now,
      authorizedBy: actorEmail,
      previousRevision: existingToEdit?.authorization?.revision || 0,
    });

    const sigRecordId = `sig_${invoiceId}_r${authorization.revision}`;
    const sigRecordDoc: VisitChittorgarhSignatureRecordDoc = {
      id: sigRecordId,
      docType: 'signature_record',
      businessId: 'visit_chittorgarh',
      invoiceId,
      invoiceNumber,
      revision: authorization.revision,
      mode: authorization.mode,
      signatoryName: authorization.signatoryName,
      designation: authorization.designation,
      organization: authorization.organization,
      signingTimestamp: authorization.signingDate,
      integrityDigest: authorization.integrityDigest || '',
      cryptographicSigning: false,
      verificationStatus: authorization.verificationStatus,
      authorizedBy: actorEmail,
      isTest,
      testRunId,
      createdAt: now,
    };
    await tx.setDoc(sigRecordDoc);
    createdDocIds.push(`signature_records/${sigRecordId}`);

    // 5. Visitor Group Doc
    const visitorGroupId = existingToEdit?.visitorGroupId || generateSecureId('visitor_group');
    const visitorGroupDoc: VisitChittorgarhVisitorGroupDoc = {
      id: visitorGroupId,
      docType: 'visitor_group',
      businessId: 'visit_chittorgarh',
      customerId: customer.id,
      invoiceId,
      arrivalDate: parsed.tourDetails.arrivalDate,
      visitDate: parsed.tourDetails.visitDate,
      departureDate: parsed.tourDetails.departureDate,
      numberOfTourists: parsed.tourDetails.touristCount ?? null,
      destination: parsed.tourDetails.destination,
      isTest,
      testRunId,
      createdAt: existingToEdit?.createdAt || now,
      updatedAt: now,
    };
    await tx.setDoc(visitorGroupDoc);
    createdDocIds.push(`visitor_groups/${visitorGroupId}`);

    // 6. Dedicated Stay Docs for any Hotel/Accommodation services
    for (const line of calc.services) {
      if (line.category === 'hotel_accommodation') {
        const hd = (line.details || {}) as HotelAccommodationDetails;
        const stayId = `stay_${invoiceId}_${line.id}`;
        const stayDoc: VisitChittorgarhStayDoc = {
          id: stayId,
          docType: 'stay',
          businessId: 'visit_chittorgarh',
          invoiceId,
          invoiceNumber,
          customerId: customer.id,
          customerName: customer.fullName,
          serviceLineId: line.id,
          hotelName: hd.hotelName || line.serviceName,
          roomCategory: hd.roomCategory || '',
          numberOfRooms: hd.numberOfRooms ?? null,
          numberOfGuests: hd.numberOfGuests ?? null,
          checkInDate: hd.checkInDate || '',
          checkOutDate: hd.checkOutDate || '',
          numberOfNights: hd.numberOfNights ?? null,
          customerCharge: line.customerLineTotal,
          agreedSupplierCost: line.supplierCostAgreed,
          supplierName: line.supplierName,
          remarks: hd.remarks || '',
          isTest,
          testRunId,
          createdAt: existingToEdit?.createdAt || now,
          updatedAt: now,
        };
        await tx.setDoc(stayDoc);
        createdDocIds.push(`stays/${stayId}`);
      }
    }

    // 7. Customer Payment & Receipt Docs (preserve audit trail & void on full refund)
    const paymentId = `payment_${invoiceId}`;
    const receiptId = `receipt_${invoiceId}`;
    const existingPaymentDoc = existingToEdit
      ? await tx.getDoc<VisitChittorgarhPaymentDoc>(paymentId, 'payments')
      : null;
    const existingReceiptDoc = existingToEdit
      ? await tx.getDoc<VisitChittorgarhReceiptDoc>(receiptId, 'receipts')
      : null;

    const derivedPaymentStage =
      calc.amountReceived <= 0
        ? 'PAYMENT_NOT_RECEIVED'
        : calc.balanceDue === 0
        ? 'FULL_PAYMENT_RECEIVED'
        : parsed.customerPayment.paymentStage === 'PAYMENT_NOT_RECEIVED'
        ? 'ADVANCE_RECEIVED'
        : parsed.customerPayment.paymentStage;

    if (calc.amountReceived > 0) {
      const paymentDoc: VisitChittorgarhPaymentDoc = {
        id: paymentId,
        docType: 'payment',
        businessId: 'visit_chittorgarh',
        invoiceId,
        invoiceNumber,
        customerId: customer.id,
        amount: calc.amountReceived,
        method: parsed.customerPayment.method,
        paymentStage: derivedPaymentStage,
        paymentDate: parsed.customerPayment.paymentDate,
        upiReference: parsed.customerPayment.upiReference,
        remarks: parsed.customerPayment.remarks,
        status: 'ACTIVE',
        isTest,
        testRunId,
        createdAt: existingPaymentDoc?.createdAt || existingToEdit?.createdAt || now,
        updatedAt: now,
      };
      await tx.setDoc(paymentDoc);
      createdDocIds.push(`payments/${paymentId}`);

      const receiptDoc: VisitChittorgarhReceiptDoc = {
        id: receiptId,
        docType: 'receipt',
        businessId: 'visit_chittorgarh',
        invoiceId,
        invoiceNumber,
        paymentId,
        customerId: customer.id,
        amount: calc.amountReceived,
        method: parsed.customerPayment.method,
        paymentDate: parsed.customerPayment.paymentDate,
        note: `Receipt linked to ${paymentId} (does not duplicate revenue)`,
        status: 'ACTIVE',
        isTest,
        testRunId,
        createdAt: existingReceiptDoc?.createdAt || existingToEdit?.createdAt || now,
      };
      await tx.setDoc(receiptDoc);
      createdDocIds.push(`receipts/${receiptId}`);
    } else if (existingPaymentDoc || existingReceiptDoc) {
      const priorAmount = existingPaymentDoc?.amount || existingToEdit?.amountReceived || 0;
      if (existingPaymentDoc) {
        await tx.setDoc({
          ...existingPaymentDoc,
          amount: 0,
          paymentStage: 'PAYMENT_NOT_RECEIVED',
          status: 'REFUNDED',
          refundedAmount: priorAmount,
          refundDate: now.slice(0, 10),
          remarks: parsed.customerPayment.remarks || 'Full refund applied — net collected ₹0.00',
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
          note: `Receipt voided after full refund of ₹${priorAmount.toFixed(2)} (audit history preserved)`,
        });
      }
    }

    // 8. Supplier Payment Docs
    for (const sp of parsed.supplierPayments) {
      const spId = sp.id.startsWith('supplier_payment_')
        ? sp.id
        : `supplier_payment_${invoiceId}_${sp.serviceLineId}`;
      const spDoc: VisitChittorgarhSupplierPaymentDoc = {
        id: spId,
        docType: 'supplier_payment',
        businessId: 'visit_chittorgarh',
        invoiceId,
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
        isTest,
        testRunId,
        createdAt: existingToEdit?.createdAt || now,
        updatedAt: now,
      };
      await tx.setDoc(spDoc);
      createdDocIds.push(`supplier_payments/${spId}`);
    }

    // 9. Expense Doc
    if (calc.additionalBusinessExpenses > 0) {
      const expenseId = `expense_${invoiceId}`;
      const expenseDoc: VisitChittorgarhExpenseDoc = {
        id: expenseId,
        docType: 'expense',
        businessId: 'visit_chittorgarh',
        invoiceId,
        category: 'ADDITIONAL_BUSINESS_EXPENSE',
        amount: calc.additionalBusinessExpenses,
        remarks: parsed.internalRemarks || 'Additional attributable business expense',
        isTest,
        testRunId,
        createdAt: existingToEdit?.createdAt || now,
        updatedAt: now,
      };
      await tx.setDoc(expenseDoc);
      createdDocIds.push(`expenses/${expenseId}`);
    }

    // 10 & 11. Build Canonical Invoice Doc + Synchronized Sawariya Ji Contribution Doc
    const status = deriveVisitInvoiceStatus(calc.finalCustomerBilling, calc.amountReceived);
    const existingContribution = await tx.getDoc<VisitChittorgarhContributionDoc>(
      `contribution_${invoiceId}`,
      'contributions'
    );

    const baseInvoice: VisitChittorgarhInvoice = {
      id: invoiceId,
      docType: 'invoice',
      businessId: 'visit_chittorgarh',
      invoiceNumber,
      financialYear,
      issueDate: parsed.issueDate,
      status,
      currencySymbol: '₹',
      customerId: customer.id,
      visitorGroupId,
      isTest,
      testRunId,
      customerSnapshot: {
        fullName: customer.fullName,
        country: customer.country,
        countryCode: customer.countryCode,
        dialCode: customer.dialCode,
        mobileNumber: customer.mobileNumber,
        email: customer.email,
        city: customer.city,
        stateProvince: customer.stateProvince,
        address: customer.address,
      },
      tourDetails: {
        arrivalDate: parsed.tourDetails.arrivalDate,
        visitDate: parsed.tourDetails.visitDate,
        departureDate: parsed.tourDetails.departureDate,
        touristCount: parsed.tourDetails.touristCount ?? null,
        destination: parsed.tourDetails.destination,
      },
      services: calc.services,
      grossBilling: calc.grossBilling,
      discountAmount: calc.discountAmount,
      additionalCharges: calc.additionalCharges,
      finalCustomerBilling: calc.finalCustomerBilling,
      amountReceived: calc.amountReceived,
      balanceDue: calc.balanceDue,
      amountInWords: calc.amountInWords,
      customerPayment: {
        method: parsed.customerPayment.method,
        paymentStage: derivedPaymentStage,
        amountReceived: calc.amountReceived,
        paymentDate: parsed.customerPayment.paymentDate,
        upiReference: parsed.customerPayment.upiReference,
        remarks: parsed.customerPayment.remarks,
      },
      terms: parsed.terms,
      notes: parsed.notes,
      serviceCompleted: parsed.serviceCompleted,
      authorization,
      internalFinancials: {
        confirmedSupplierCosts: calc.confirmedSupplierCosts,
        estimatedSupplierCosts: calc.estimatedSupplierCosts,
        totalSupplierCosts: calc.totalSupplierCosts,
        additionalBusinessExpenses: calc.additionalBusinessExpenses,
        totalAttributableExpenses: calc.totalAttributableExpenses,
        totalSupplierAmountPaid: calc.totalSupplierAmountPaid,
        supplierBalancePending: calc.supplierBalancePending,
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
        sawariyaJiContributionRate: calc.sawariyaJiContributionRate,
        sawariyaJiContribution: calc.sawariyaJiContribution,
        projectedContributionOnFullDelivery: calc.projectedContributionOnFullDelivery,
        remainingBusinessProfit: calc.remainingBusinessProfit,
        supplierPayments: parsed.supplierPayments as VisitChittorgarhSupplierPaymentInput[],
        internalRemarks: parsed.internalRemarks,
      },
      partnershipPreview: {
        sourceInvoiceId: invoiceId,
        invoiceNumber,
        businessId: 'visit_chittorgarh',
        contributionRate: calc.sawariyaJiContributionRate,
        netRealizedProfit: calc.realizedProfit ?? 0,
        calculatedContribution: calc.sawariyaJiContribution ?? 0,
        contributionPaid: existingContribution?.contributionPaid ?? 0,
        contributionStatus: 'PENDING',
        eligibleForFinalization: calc.eligibleForContribution,
      },
      idempotencyKey: parsed.idempotencyKey,
      schemaVersion: 2,
      createdBy: existingToEdit?.createdBy || actorEmail,
      createdAt: existingToEdit?.createdAt || now,
      updatedAt: now,
    };

    const syncedContrib = await syncVisitContributionInTx(tx, {
      invoice: baseInvoice,
      calc,
      existingContribution,
      rateAuthorization: parsed.partnershipRateAuthorization,
      actorEmail,
      now,
    });
    createdDocIds.push(`contributions/${syncedContrib.contributionDoc.id}`);

    const isFinalized = calc.financialFinalizationStatus === 'FINALIZED';
    const invoice: VisitChittorgarhInvoice = {
      ...baseInvoice,
      internalFinancials: {
        ...baseInvoice.internalFinancials,
        sawariyaJiContributionRate: syncedContrib.partnershipPreview.appliedContributionRate ?? 5,
        sawariyaJiContribution: isFinalized ? syncedContrib.actualContributionAmount : null,
        remainingBusinessProfit: isFinalized ? syncedContrib.remainingBusinessProfit : null,
      },
      partnershipPreview: syncedContrib.partnershipPreview,
    };

    await tx.setDoc(invoice);
    createdDocIds.push(`invoices/${invoice.id}`);

    // 12. Aggregated Dashboard Summary Delta Update
    await applyInvoiceDeltaInTx(tx, isTest, existingToEdit, invoice, customerCreated);

    // 13. Audit Logs
    const auditInvoiceId = generateSecureId('audit');
    await tx.setDoc({
      id: auditInvoiceId,
      docType: 'audit',
      businessId: 'visit_chittorgarh',
      action: isCreate ? 'INVOICE_CREATED' : 'INVOICE_UPDATED',
      entityType: 'invoice',
      entityId: invoice.id,
      summary: `${isCreate ? 'Created' : 'Updated'} ${invoice.invoiceNumber} for ${customer.fullName} (₹${invoice.finalCustomerBilling.toFixed(2)})`,
      actorEmail,
      isTest,
      testRunId,
      createdAt: now,
    });
    createdDocIds.push(`audit_logs/${auditInvoiceId}`);

    const auditAuthId = generateSecureId('audit');
    await tx.setDoc({
      id: auditAuthId,
      docType: 'audit',
      businessId: 'visit_chittorgarh',
      action: authorization.revision > 1 ? 'INVOICE_REAUTHORIZED' : 'INVOICE_AUTHORIZED',
      entityType: 'authorization',
      entityId: invoice.id,
      summary: `Authorized rev-${authorization.revision} of ${invoice.invoiceNumber} via ${authorization.mode} (${authorization.signatoryName})`,
      actorEmail,
      isTest,
      testRunId,
      createdAt: now,
    });
    createdDocIds.push(`audit_logs/${auditAuthId}`);

    return { invoice, deduplicated: false };
  });

  if (!result.deduplicated) {
    invalidateVisitSummaryCache();
  }

  return {
    ...result,
    createdDocIds: Array.from(new Set(createdDocIds)),
  };
}

export async function cancelVisitInvoice(
  repo: VisitChittorgarhRepository,
  invoiceId: string,
  reason: string,
  actorEmail: string
): Promise<VisitChittorgarhInvoice> {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Cancellation reason is required.');
  }

  const cancelled = await repo.runTransaction(async (tx) => {
    const existing = await tx.getDoc<VisitChittorgarhInvoice>(invoiceId, 'invoices');
    if (!existing || existing.docType !== 'invoice') {
      throw new Error('Invoice not found.');
    }
    if (existing.status === 'CANCELLED') {
      return existing;
    }

    const existingContribution = await tx.getDoc<VisitChittorgarhContributionDoc>(
      `contribution_${existing.id}`,
      'contributions'
    );
    const existingPaymentDoc = await tx.getDoc<VisitChittorgarhPaymentDoc>(
      `payment_${existing.id}`,
      'payments'
    );
    const existingReceiptDoc = await tx.getDoc<VisitChittorgarhReceiptDoc>(
      `receipt_${existing.id}`,
      'receipts'
    );

    const now = new Date().toISOString();
    const baseCancelled: VisitChittorgarhInvoice = {
      ...existing,
      status: 'CANCELLED',
      cancellationReason: cleanReason,
      cancelledAt: now,
      internalFinancials: {
        ...existing.internalFinancials,
        financialFinalizationStatus: 'FINALIZED',
        expectedProfit: 0,
        realizedProfit: 0,
        eligibleForContribution: false,
        sawariyaJiContribution: 0,
        remainingBusinessProfit: 0,
      },
      updatedAt: now,
    };

    const syncedCancel = await syncVisitContributionInTx(tx, {
      invoice: baseCancelled,
      existingContribution,
      actorEmail,
      isCancel: true,
      now,
    });

    const updated: VisitChittorgarhInvoice = {
      ...baseCancelled,
      partnershipPreview: syncedCancel.partnershipPreview,
    };

    await tx.setDoc(updated);
    if (existingPaymentDoc) {
      await tx.setDoc({
        ...existingPaymentDoc,
        status: 'CANCELLED',
        updatedAt: now,
      });
    }
    if (existingReceiptDoc) {
      await tx.setDoc({
        ...existingReceiptDoc,
        status: 'CANCELLED',
        note: `Receipt voided — invoice ${updated.invoiceNumber} cancelled (${cleanReason})`,
      });
    }
    await applyInvoiceDeltaInTx(tx, Boolean(existing.isTest), existing, updated, false);

    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: 'visit_chittorgarh',
      action: 'INVOICE_CANCELLED',
      entityType: 'invoice',
      entityId: updated.id,
      summary: `Cancelled ${updated.invoiceNumber}: ${cleanReason}`,
      actorEmail,
      isTest: Boolean(updated.isTest),
      testRunId: updated.testRunId,
      createdAt: now,
    });

    return updated;
  });

  invalidateVisitSummaryCache();
  return cancelled;
}
