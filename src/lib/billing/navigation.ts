import { BusinessId, DashboardTab } from '@/types';
import { BUSINESS_ORDER, DEFAULT_ACTIVE_BUSINESS_ID } from './businesses';

export type NavIconKey =
  | 'dashboard'
  | 'new_document'
  | 'invoices'
  | 'quotations'
  | 'customers'
  | 'expenses'
  | 'partnership'
  | 'business_settings';

export interface BusinessNavTab {
  id: DashboardTab;
  label: string;
  iconKey: NavIconKey;
}

/**
 * Centralized business-specific navigation registry.
 * Businesses & Audit is removed from active navigation in both workspaces (preserved in codebase).
 * Sawariya Ji Partnership is active across both ChittorTech and Visit Chittorgarh.
 */
export const BUSINESS_NAVIGATION_CONFIG: Record<BusinessId, BusinessNavTab[]> = {
  chittortech: [
    { id: 'dashboard', label: 'Dashboard', iconKey: 'dashboard' },
    { id: 'new_invoice', label: 'New Document', iconKey: 'new_document' },
    { id: 'invoices', label: 'Invoices & Receipts', iconKey: 'invoices' },
    { id: 'quotations', label: 'Quotations & Proforma', iconKey: 'quotations' },
    { id: 'customers', label: 'Customers', iconKey: 'customers' },
    { id: 'expenses', label: 'Expenses', iconKey: 'expenses' },
    { id: 'partnership', label: 'Sawariya Ji Partnership', iconKey: 'partnership' },
  ],
  visit_chittorgarh: [
    { id: 'dashboard', label: 'Dashboard', iconKey: 'dashboard' },
    { id: 'new_invoice', label: 'New Invoice', iconKey: 'new_document' },
    { id: 'invoices', label: 'Invoices & Receipts', iconKey: 'invoices' },
    { id: 'customers', label: 'Customers', iconKey: 'customers' },
    { id: 'expenses', label: 'Expenses', iconKey: 'expenses' },
    { id: 'partnership', label: 'Sawariya Ji Partnership', iconKey: 'partnership' },
  ],
};

export function getNavigationTabsForBusiness(businessId: BusinessId): BusinessNavTab[] {
  if (BUSINESS_ORDER.includes(businessId) && BUSINESS_NAVIGATION_CONFIG[businessId]) {
    return BUSINESS_NAVIGATION_CONFIG[businessId];
  }
  return BUSINESS_NAVIGATION_CONFIG[DEFAULT_ACTIVE_BUSINESS_ID];
}

export function isTabAllowedForBusiness(businessId: BusinessId, tab: DashboardTab): boolean {
  return getNavigationTabsForBusiness(businessId).some((item) => item.id === tab);
}

export function resolveTabForBusiness(businessId: BusinessId, tab: DashboardTab): DashboardTab {
  return isTabAllowedForBusiness(businessId, tab) ? tab : 'dashboard';
}

