export type ActiveTourismServiceCategoryId =
  | 'tourist_guide'
  | 'auto_rickshaw'
  | 'taxi_cab'
  | 'fort_tickets'
  | 'hotel_accommodation'
  | 'restaurant_dining';

/** Preserved solely for reading/rendering historical Firestore invoice records. */
export type LegacyTourismServiceCategoryId =
  | 'pickup_drop'
  | 'tour_package'
  | 'sound_light_tickets'
  | 'other_custom';

export type TourismServiceCategoryId =
  | ActiveTourismServiceCategoryId
  | LegacyTourismServiceCategoryId;

export type VisitPaymentMethod = 'UPI' | 'Cash';
export type CustomerPaymentStage =
  | 'PAYMENT_NOT_RECEIVED'
  | 'ADVANCE_RECEIVED'
  | 'FULL_PAYMENT_RECEIVED';
export type ServicePricingMode = 'PER_UNIT' | 'LUMP_SUM';
export type SupplierCostStatus = 'CONFIRMED' | 'ESTIMATED' | 'PENDING';
export type FinancialFinalizationStatus =
  | 'PENDING_SUPPLIER_COST'
  | 'ESTIMATED'
  | 'PENDING_SERVICE_COMPLETION'
  | 'PENDING_PAYMENT'
  | 'FINALIZED';
export type SupplierRoleType =
  | 'TAXI_DRIVER'
  | 'TOURIST_GUIDE'
  | 'AUTO_DRIVER'
  | 'HOTEL'
  | 'RESTAURANT'
  | 'TICKET_PROVIDER'
  | 'OTHER_SUPPLIER';

export type VisitInvoiceStatus = 'DRAFT' | 'PAID' | 'PARTIAL' | 'UNPAID' | 'CANCELLED';
export type VisitSignatureMode =
  | 'AUTO_FOUNDER_AUTHORIZATION'
  | 'MANUAL_SIGNATURE'
  | 'ELECTRONIC_SIGNATURE';

export type VisitSignatureVerificationStatus =
  | 'ELECTRONICALLY_AUTHORIZED'
  | 'MANUAL_PHYSICAL_SIGNATURE'
  | 'VISUAL_ELECTRONIC_SIGNATURE'
  | 'DSC_CRYPTOGRAPHIC_VERIFIED'
  | 'DSC_PENDING_CERTIFICATE';

export interface VisitInvoiceAuthorization {
  mode: VisitSignatureMode;
  signatoryName: string;
  designation: string;
  organization: string;
  signatureImageDataUrl?: string;
  signingDate: string;
  authorizedBy: string;
  integrityDigest?: string;
  cryptographicSigning: false;
  verificationStatus: VisitSignatureVerificationStatus;
  revision: number;
  lockedAt?: string;
  statusLabel: string;
}

export interface VisitChittorgarhCustomer {
  id: string;
  customerId?: string;
  docType: 'customer';
  businessId: 'visit_chittorgarh';
  fullName: string;
  country: string;
  countryCode: string;
  dialCode: string;
  mobileNumber: string;
  normalizedPhone: string;
  email: string;
  city: string;
  stateProvince: string;
  address: string;
  totalVisits: number;
  lastVisitDate?: string;
  isTest?: boolean;
  testRunId?: string;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface VisitChittorgarhTourDetails {
  arrivalDate: string;
  visitDate: string;
  departureDate: string;
  touristCount: number | null;
  destination: string;
}

export interface TouristGuideDetails {
  guideName?: string;
  preferredLanguage?: string;
  guideDuration?: string;
  serviceDate?: string;
  remarks?: string;
}

export interface AutoRickshawDetails {
  numberOfAutos?: number | null;
  pickupLocation?: string;
  destinationRoute?: string;
  serviceDate?: string;
  duration?: string;
  remarks?: string;
}

export interface TaxiCabDetails {
  vehicleCategory?: 'Sedan' | 'SUV' | 'Innova Crysta' | 'Tempo Traveller' | 'Other';
  customVehicleCategory?: string;
  numberOfVehicles?: number | null;
  pickupLocation?: string;
  dropLocation?: string;
  travelRoute?: string;
  travelStartDate?: string;
  travelEndDate?: string;
  remarks?: string;
}

export interface FortTicketsDetails {
  visitDate?: string;
  ticketCategory?: string;
  numberOfTickets?: number | null;
  remarks?: string;
}

export interface HotelAccommodationDetails {
  hotelName?: string;
  roomCategory?: string;
  numberOfRooms?: number | null;
  numberOfGuests?: number | null;
  checkInDate?: string;
  checkOutDate?: string;
  numberOfNights?: number | null;
  remarks?: string;
}

export interface RestaurantDiningDetails {
  restaurantName?: string;
  mealType?: string;
  numberOfGuests?: number | null;
  diningDate?: string;
  restaurantCommission?: number | null;
  remarks?: string;
}

export interface PickupDropDetails {
  transferType?: string;
  pickupLocation?: string;
  dropLocation?: string;
  transferDate?: string;
  pickupTime?: string;
  vehicleCategory?: string;
  remarks?: string;
}

export interface TourPackageDetails {
  packageName?: string;
  tourDuration?: string;
  includedServices?: string;
  packageDescription?: string;
  startDate?: string;
  endDate?: string;
  remarks?: string;
}

export interface SoundLightTicketsDetails {
  showDate?: string;
  sessionLanguage?: string;
  numberOfTickets?: number | null;
  remarks?: string;
}

export interface OtherCustomServiceDetails {
  customServiceName?: string;
  serviceDescription?: string;
  quantityNote?: string;
  serviceDate?: string;
  remarks?: string;
}

export type ServiceCategoryDetails =
  | TouristGuideDetails
  | AutoRickshawDetails
  | TaxiCabDetails
  | FortTicketsDetails
  | HotelAccommodationDetails
  | RestaurantDiningDetails
  | PickupDropDetails
  | TourPackageDetails
  | SoundLightTicketsDetails
  | OtherCustomServiceDetails;

export interface VisitChittorgarhServiceLineInput {
  id: string;
  category: TourismServiceCategoryId;
  serviceName: string;
  pricingMode: ServicePricingMode;
  quantity: number | null;
  customerUnitRate: number | null;
  /**
   * Actual negotiated total agreed cost to Visit Chittorgarh (NOT multiplied by quantity again).
   * Null means unknown / not yet confirmed.
   */
  supplierCostAgreed: number | null;
  supplierCostConfirmed: boolean;
  supplierCostStatus?: SupplierCostStatus;
  supplierName: string;
  details: ServiceCategoryDetails;
}

export interface CalculatedServiceLine
  extends Omit<VisitChittorgarhServiceLineInput, 'quantity' | 'customerUnitRate'> {
  quantity: number;
  customerUnitRate: number;
  customerLineTotal: number;
}

export interface VisitChittorgarhCustomerPaymentInput {
  method: VisitPaymentMethod;
  paymentStage: CustomerPaymentStage;
  amountReceived: number;
  paymentDate: string;
  upiReference: string;
  remarks: string;
}

export interface VisitChittorgarhCustomerPaymentDraft
  extends Omit<VisitChittorgarhCustomerPaymentInput, 'amountReceived'> {
  amountReceived: number | null;
}

export interface VisitChittorgarhSupplierPaymentInput {
  id: string;
  serviceLineId: string;
  serviceName: string;
  supplierRole: SupplierRoleType;
  supplierName: string;
  agreedCost: number;
  amountPaid: number;
  paymentDate: string;
  method: VisitPaymentMethod;
  transactionRef: string;
  remarks: string;
}

export interface VisitChittorgarhSupplierPaymentDraft
  extends Omit<VisitChittorgarhSupplierPaymentInput, 'amountPaid'> {
  amountPaid: number | null;
}

export interface VisitChittorgarhFinancialCalculation {
  services: CalculatedServiceLine[];
  grossBilling: number;
  discountAmount: number;
  additionalCharges: number;
  finalCustomerBilling: number;
  amountReceived: number;
  balanceDue: number;
  amountInWords: string;
  confirmedSupplierCosts: number;
  estimatedSupplierCosts: number;
  totalSupplierCosts: number;
  additionalBusinessExpenses: number;
  totalAttributableExpenses: number;
  totalSupplierAmountPaid: number;
  supplierBalancePending: number;
  pendingSupplierCostCount: number;
  estimatedSupplierCostCount: number;
  hasUnknownSupplierCost: boolean;
  hasEstimatedSupplierCost: boolean;
  allSupplierCostsConfirmed: boolean;
  financialFinalizationStatus: FinancialFinalizationStatus;
  estimatedExpectedProfit: number | null;
  provisionalRealizedProfit: number | null;
  expectedProfit: number | null;
  realizedProfit: number | null;
  eligibleForContribution: boolean;
  sawariyaJiContributionRate: number;
  sawariyaJiContribution: number | null;
  projectedContributionOnFullDelivery: number | null;
  remainingBusinessProfit: number | null;
}

export interface VisitChittorgarhInvoice {
  id: string;
  docType: 'invoice';
  businessId: 'visit_chittorgarh';
  invoiceNumber: string;
  financialYear: string;
  issueDate: string;
  status: VisitInvoiceStatus;
  currencySymbol: '₹';
  customerId: string;
  customerSnapshot: {
    fullName: string;
    country: string;
    countryCode: string;
    dialCode: string;
    mobileNumber: string;
    email: string;
    city: string;
    stateProvince: string;
    address: string;
  };
  tourDetails: VisitChittorgarhTourDetails;
  services: CalculatedServiceLine[];
  grossBilling: number;
  discountAmount: number;
  additionalCharges: number;
  finalCustomerBilling: number;
  amountReceived: number;
  balanceDue: number;
  amountInWords: string;
  customerPayment: VisitChittorgarhCustomerPaymentInput;
  terms: string[];
  notes: string;
  serviceCompleted: boolean;
  authorization?: VisitInvoiceAuthorization;
  visitorGroupId?: string;
  isTest?: boolean;
  testRunId?: string;
  internalFinancials: {
    confirmedSupplierCosts: number;
    estimatedSupplierCosts: number;
    totalSupplierCosts: number;
    additionalBusinessExpenses: number;
    totalAttributableExpenses: number;
    totalSupplierAmountPaid: number;
    supplierBalancePending: number;
    pendingSupplierCostCount?: number;
    estimatedSupplierCostCount?: number;
    hasUnknownSupplierCost: boolean;
    hasEstimatedSupplierCost?: boolean;
    allSupplierCostsConfirmed?: boolean;
    financialFinalizationStatus?: FinancialFinalizationStatus;
    estimatedExpectedProfit?: number | null;
    provisionalRealizedProfit?: number | null;
    expectedProfit: number | null;
    realizedProfit: number | null;
    eligibleForContribution: boolean;
    sawariyaJiContributionRate: number;
    sawariyaJiContribution: number | null;
    projectedContributionOnFullDelivery: number | null;
    remainingBusinessProfit: number | null;
    supplierPayments: VisitChittorgarhSupplierPaymentInput[];
    internalRemarks: string;
  };
  partnershipPreview: {
    sourceInvoiceId: string;
    invoiceNumber: string;
    businessId: 'visit_chittorgarh';
    contributionRate: number;
    standardContributionRate?: 5;
    appliedContributionRate?: number;
    standardContributionAmount?: number;
    actualContributionAmount?: number;
    isExceptionalRate?: boolean;
    exceptionReason?: string;
    historicalAgreementReference?: string;
    authorizedBy?: string;
    authorizedAt?: string;
    provisionalContribution?: number;
    netRealizedProfit: number;
    calculatedContribution: number;
    contributionPaid: number;
    pendingContribution?: number;
    excessContribution?: number;
    contributionStatus:
      | 'PROVISIONAL'
      | 'PENDING'
      | 'PARTIAL'
      | 'PARTIALLY_PAID'
      | 'PAID'
      | 'NOT_APPLICABLE'
      | 'ADJUSTED';
    eligibleForFinalization: boolean;
  };
  idempotencyKey: string;
  cancellationReason?: string;
  cancelledAt?: string;
  schemaVersion: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Customer-facing sanitized invoice DTO — strictly excludes supplier costs,
 * profit margins, internal expenses, and Sawariya Ji contribution details.
 */
export type CustomerFacingVisitInvoice = Omit<
  VisitChittorgarhInvoice,
  'internalFinancials' | 'partnershipPreview' | 'idempotencyKey'
>;

export interface VisitChittorgarhVisitorGroupDoc {
  id: string;
  docType: 'visitor_group';
  businessId: 'visit_chittorgarh';
  customerId: string;
  invoiceId: string;
  arrivalDate: string;
  visitDate: string;
  departureDate: string;
  numberOfTourists: number | null;
  destination: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitChittorgarhPaymentDoc {
  id: string;
  docType: 'payment';
  businessId: 'visit_chittorgarh';
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  amount: number;
  method: VisitPaymentMethod;
  paymentStage: CustomerPaymentStage;
  paymentDate: string;
  upiReference: string;
  remarks: string;
  status?: 'ACTIVE' | 'REFUNDED' | 'CANCELLED';
  refundedAmount?: number;
  refundDate?: string;
  idempotencyKey?: string;
  previousReceivedAmount?: number;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitChittorgarhSupplierPaymentDoc {
  id: string;
  docType: 'supplier_payment';
  businessId: 'visit_chittorgarh';
  invoiceId: string;
  serviceLineId: string;
  serviceName: string;
  supplierRole: SupplierRoleType;
  supplierName: string;
  agreedCost: number;
  amountPaid: number;
  method: VisitPaymentMethod;
  paymentDate: string;
  transactionRef: string;
  remarks: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitChittorgarhExpenseDoc {
  id: string;
  docType: 'expense';
  businessId: 'visit_chittorgarh';
  invoiceId: string;
  category: 'ADDITIONAL_BUSINESS_EXPENSE';
  amount: number;
  remarks: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitChittorgarhReceiptDoc {
  id: string;
  docType: 'receipt';
  businessId: 'visit_chittorgarh';
  invoiceId: string;
  invoiceNumber: string;
  paymentId: string;
  customerId: string;
  amount: number;
  method: VisitPaymentMethod;
  paymentDate: string;
  note: string;
  status?: 'ACTIVE' | 'REFUNDED' | 'CANCELLED';
  refundedAmount?: number;
  refundDate?: string;
  idempotencyKey?: string;
  previousReceivedAmount?: number;
  totalPaidToDate?: number;
  remainingBalance?: number;
  upiReference?: string;
  remarks?: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
}

export interface VisitChittorgarhSettingsDoc {
  id: 'settings_visit_chittorgarh';
  docType: 'settings';
  businessId: 'visit_chittorgarh';
  tradeName: string;
  founderName: string;
  founderDesignation: string;
  website: string;
  email: string;
  phone: string;
  location: string;
  invoicePrefix: string;
  updatedAt: string;
}

export interface VisitChittorgarhCounter {
  id: string;
  docType: 'counter';
  businessId: 'visit_chittorgarh';
  financialYear: string;
  lastSeq: number;
  isTest?: boolean;
  updatedAt: string;
}

export interface VisitChittorgarhStayDoc {
  id: string;
  docType: 'stay';
  businessId: 'visit_chittorgarh';
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  serviceLineId: string;
  hotelName: string;
  roomCategory: string;
  numberOfRooms: number | null;
  numberOfGuests: number | null;
  checkInDate: string;
  checkOutDate: string;
  numberOfNights: number | null;
  customerCharge: number;
  agreedSupplierCost: number | null;
  supplierName: string;
  remarks: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitChittorgarhContributionRateHistory {
  rate: number;
  previousRate?: number;
  isExceptionalRate: boolean;
  reason?: string;
  historicalAgreementReference?: string;
  authorizedBy: string;
  authorizedAt: string;
  note?: string;
}

export interface VisitChittorgarhContributionDoc {
  id: string;
  docType: 'contribution';
  businessId: 'visit_chittorgarh';
  originType?: 'INVOICE' | 'MANUAL_PROJECT';
  sourceInvoiceId: string;
  sourceProjectId?: string;
  projectRef?: string;
  invoiceNumber: string;
  projectName?: string;
  workDescription?: string;
  customerId: string;
  customerName: string;
  activityDate?: string;
  financialYear?: string;
  projectStatus?: 'RECEIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'ON_HOLD' | 'CANCELLED';
  agreedBillingAmount?: number;
  amountReceived?: number;
  supplierCosts?: number;
  additionalExpenses?: number;
  totalExpenses?: number;
  estimatedNetProfit?: number;
  netRealizedProfit: number;
  contributionRate: number;
  standardContributionRate?: 5;
  appliedContributionRate?: number;
  standardContributionAmount?: number;
  actualContributionAmount?: number;
  isExceptionalRate?: boolean;
  exceptionReason?: string;
  historicalAgreementReference?: string;
  authorizedBy?: string;
  authorizedAt?: string;
  contributionRateHistory?: VisitChittorgarhContributionRateHistory[];
  provisionalStandardContribution?: number;
  provisionalContribution?: number;
  calculatedContribution: number;
  manualAdjustment?: number;
  effectiveContributionLiability?: number;
  contributionPaid: number;
  pendingContribution?: number;
  excessContribution?: number;
  remainingBusinessProfit?: number;
  contributionStatus:
    | 'PROVISIONAL'
    | 'PENDING'
    | 'PARTIAL'
    | 'PARTIALLY_PAID'
    | 'PAID'
    | 'NOT_APPLICABLE'
    | 'ADJUSTED';
  eligibleForFinalization: boolean;
  hasUnknownSupplierCost?: boolean;
  hasEstimatedSupplierCost?: boolean;
  isProfitFinalized?: boolean;
  finalizedNetProfit?: number | null;
  financialFinalizationStatus?: FinancialFinalizationStatus;
  adjustmentNote?: string;
  lastPaymentDate?: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitChittorgarhContributionPaymentDoc {
  id: string;
  docType: 'contribution_payment';
  businessId: 'visit_chittorgarh';
  entryType: 'PAYMENT' | 'ADJUSTMENT' | 'REVERSAL';
  contributionId: string;
  sourceInvoiceId: string;
  projectRef: string;
  projectName: string;
  customerName: string;
  paymentDate: string;
  financialYear: string;
  amount: number;
  method: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'OTHER';
  transactionRef: string;
  templeReceiptNumber: string;
  remarks: string;
  recordedBy: string;
  recordedAt: string;
  idempotencyKey: string;
  reversedPaymentId?: string;
  adjustmentDelta?: number;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
}

export interface VisitChittorgarhPartnershipSummaryDoc {
  id: 'partnership_summary_prod' | 'partnership_summary_test';
  docType: 'partnership_summary';
  businessId: 'visit_chittorgarh';
  isTest: boolean;
  totalProjectsCount: number;
  completedProjectsCount: number;
  provisionalCount: number;
  pendingCount: number;
  partiallyPaidCount: number;
  paidCount: number;
  notApplicableCount: number;
  adjustedCount: number;
  totalBillingPaise: number;
  totalAmountReceivedPaise: number;
  totalSupplierCostsPaise: number;
  totalAdditionalExpensesPaise: number;
  totalExpensesPaise: number;
  totalEstimatedProfitPaise: number;
  totalRealizedProfitPaise: number;
  totalProvisionalContributionPaise: number;
  totalCalculatedContributionPaise: number;
  totalStandardContributionPaise: number;
  standardContributionCount: number;
  exceptionalContributionCount: number;
  totalManualAdjustmentPaise: number;
  totalContributionPaidPaise: number;
  totalPendingContributionPaise: number;
  totalExcessContributionPaise: number;
  totalRemainingBusinessProfitPaise: number;
  updatedAt: string;
}

export interface VisitChittorgarhSignatureRecordDoc {
  id: string;
  docType: 'signature_record';
  businessId: 'visit_chittorgarh';
  invoiceId: string;
  invoiceNumber: string;
  revision: number;
  mode: VisitSignatureMode;
  signatoryName: string;
  designation: string;
  organization: string;
  signingTimestamp: string;
  integrityDigest: string;
  cryptographicSigning: false;
  verificationStatus: VisitSignatureVerificationStatus;
  authorizedBy: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
}

export interface VisitChittorgarhDashboardSummaryDoc {
  id: 'dashboard_summary_prod' | 'dashboard_summary_test';
  docType: 'dashboard_summary';
  businessId: 'visit_chittorgarh';
  isTest: boolean;
  totalInvoices: number;
  activeInvoices: number;
  cancelledInvoices: number;
  paidInvoices: number;
  partialInvoices: number;
  unpaidInvoices: number;
  totalCustomers: number;
  totalCustomerBillingPaise: number;
  totalAmountReceivedPaise: number;
  outstandingReceivablesPaise: number;
  totalConfirmedExpensesPaise: number;
  totalEstimatedExpensesPaise: number;
  totalExpectedProfitPaise: number;
  totalRealizedProfitPaise: number;
  totalSawariyaJiContributionPaise: number;
  totalRemainingBusinessProfitPaise?: number;
  pendingSupplierBalancePaise: number;
  pendingSupplierCostInvoicesCount?: number;
  provisionalInvoicesCount?: number;
  provisionalBillingPaise?: number;
  updatedAt: string;
}

export interface VisitChittorgarhAuditEntry {
  id: string;
  docType: 'audit';
  businessId: 'visit_chittorgarh';
  action:
    | 'CUSTOMER_CREATED'
    | 'CUSTOMER_UPDATED'
    | 'INVOICE_CREATED'
    | 'INVOICE_UPDATED'
    | 'INVOICE_CANCELLED'
    | 'PAYMENT_RECORDED'
    | 'SUPPLIER_PAYMENT_UPDATED'
    | 'INVOICE_AUTHORIZED'
    | 'INVOICE_REAUTHORIZED'
    | 'CONTRIBUTION_SYNCED'
    | 'CONTRIBUTION_PAYMENT_RECORDED'
    | 'CONTRIBUTION_ADJUSTED'
    | 'CONTRIBUTION_PAYMENT_REVERSED';
  entityType:
    | 'customer'
    | 'invoice'
    | 'payment'
    | 'supplier_payment'
    | 'authorization'
    | 'contribution'
    | 'contribution_payment';
  entityId: string;
  summary: string;
  actorEmail: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
}

