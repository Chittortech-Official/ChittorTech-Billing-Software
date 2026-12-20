export type ExpenseBusinessId = 'chittortech' | 'visit_chittorgarh';

export type ExpensePaymentMethod = 'UPI' | 'Cash' | 'Card' | 'Net Banking' | 'Other';
export type ExpensePaymentStatus = 'PAID' | 'PENDING';
export type ExpenseSourceType = 'GENERAL' | 'DOMAIN' | 'SUBSCRIPTION' | 'HARDWARE' | 'MARKETING';

export interface BusinessExpenseEntryDoc {
  id: string;
  docType: 'expense_entry';
  businessId: ExpenseBusinessId;
  expenseName: string;
  category: string;
  purchaseDate: string; // YYYY-MM-DD
  vendor: string;
  purchaseAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentStatus: ExpensePaymentStatus;
  paymentReference: string;
  notes: string;
  sourceType: ExpenseSourceType;
  sourceId?: string;
  sourceAction?: 'PURCHASE' | 'RENEWAL';
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RenewalHistoryItem {
  id: string;
  type: 'PURCHASE' | 'RENEWAL';
  date: string;
  expirationDate: string;
  amount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  expenseEntryId: string;
  notes?: string;
}

export interface BusinessDomainDoc {
  id: string;
  docType: 'domain';
  businessId: ExpenseBusinessId;
  domainName: string;
  registrar: string;
  accountEmail: string;
  registrationDate: string;
  expirationDate: string;
  registrationPeriod: string;
  originalPurchaseAmount: number;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  autoRenew: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  history: RenewalHistoryItem[];
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessSubscriptionDoc {
  id: string;
  docType: 'subscription';
  businessId: ExpenseBusinessId;
  serviceName: string;
  provider: string;
  accountEmail: string;
  businessEmail: string;
  plan: string;
  purchaseDate: string;
  expirationDate: string;
  nextRenewalDate: string;
  billingCycle: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  purchaseAmount: number;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  autoRenew: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  history: RenewalHistoryItem[];
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessAssetDoc {
  id: string;
  docType: 'asset';
  businessId: ExpenseBusinessId;
  assetName: string;
  brandModel: string;
  vendor: string;
  purchaseDate: string;
  purchaseAmount: number;
  paymentMethod: ExpensePaymentMethod;
  serialNumber: string;
  warrantyExpirationDate: string;
  notes: string;
  expenseEntryId: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessMarketingExpenseDoc {
  id: string;
  docType: 'marketing';
  businessId: ExpenseBusinessId;
  platform: 'Google Ads';
  campaignName: string;
  accountEmail: string;
  paymentDate: string;
  amountPaid: number;
  paymentMethod: ExpensePaymentMethod;
  transactionReference: string;
  notes: string;
  expenseEntryId: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpcomingRenewalItem {
  id: string;
  kind: 'DOMAIN' | 'SUBSCRIPTION';
  businessId: ExpenseBusinessId;
  title: string;
  provider: string;
  dueDate: string;
  amount: number;
  daysRemaining: number;
}

export interface BusinessExpenseSummary {
  businessId: ExpenseBusinessId;
  totalExpenditure: number;
  currentMonthExpenses: number;
  currentFyExpenses: number;
  pendingPayments: number;
  upcomingRenewalsCount: number;
  upcomingRenewals: UpcomingRenewalItem[];
  recentExpenses: BusinessExpenseEntryDoc[];
}

