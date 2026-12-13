import type {
  ActiveTourismServiceCategoryId,
  LegacyTourismServiceCategoryId,
  SupplierRoleType,
  TourismServiceCategoryId,
} from './types.ts';

export interface TourismServiceDefinition<T extends TourismServiceCategoryId = TourismServiceCategoryId> {
  id: T;
  name: string;
  shortDesc: string;
  supplierRole: SupplierRoleType;
  supplierRoleLabel: string;
  defaultUnitLabel: string;
}

/**
 * Approved active Visit Chittorgarh tourism service categories (exact sequence).
 */
export const TOURISM_SERVICE_CATALOG: TourismServiceDefinition<ActiveTourismServiceCategoryId>[] = [
  {
    id: 'tourist_guide',
    name: 'Tourist Guide',
    shortDesc: 'Licensed heritage & multilingual fort/city guiding',
    supplierRole: 'TOURIST_GUIDE',
    supplierRoleLabel: 'Tourist Guide Payment',
    defaultUnitLabel: 'Session / Day',
  },
  {
    id: 'auto_rickshaw',
    name: 'Auto Rickshaw',
    shortDesc: 'Local fort circuit & city auto rickshaw transport',
    supplierRole: 'AUTO_DRIVER',
    supplierRoleLabel: 'Auto Driver Payment',
    defaultUnitLabel: 'Auto(s)',
  },
  {
    id: 'taxi_cab',
    name: 'Taxi / Cab',
    shortDesc: 'Sedan, SUV, Innova Crysta or Tempo Traveller charter',
    supplierRole: 'TAXI_DRIVER',
    supplierRoleLabel: 'Taxi Driver Payment',
    defaultUnitLabel: 'Vehicle(s)',
  },
  {
    id: 'fort_tickets',
    name: 'Chittorgarh Fort Tickets',
    shortDesc: 'Indian, foreign & custom monument entry ticket charges',
    supplierRole: 'TICKET_PROVIDER',
    supplierRoleLabel: 'Ticket Purchase Cost',
    defaultUnitLabel: 'Tickets',
  },
  {
    id: 'hotel_accommodation',
    name: 'Hotel / Accommodation',
    shortDesc: 'Hotel rooms, heritage stays & multi-night lodging',
    supplierRole: 'HOTEL',
    supplierRoleLabel: 'Hotel Payment',
    defaultUnitLabel: 'Room Nights',
  },
  {
    id: 'restaurant_dining',
    name: 'Restaurant / Dining',
    shortDesc: 'Group meals, traditional Mewari dining, buffet & cafe stops',
    supplierRole: 'RESTAURANT',
    supplierRoleLabel: 'Restaurant Payment',
    defaultUnitLabel: 'Meal / Group',
  },
];

/** Historical service metadata preserved strictly for backward-compatible rendering of legacy invoices. */
const LEGACY_TOURISM_SERVICE_DEFINITIONS: TourismServiceDefinition<LegacyTourismServiceCategoryId>[] = [
  {
    id: 'pickup_drop',
    name: 'Pickup & Drop',
    shortDesc: 'Historical transfer record',
    supplierRole: 'TAXI_DRIVER',
    supplierRoleLabel: 'Taxi / Transfer Driver Payment',
    defaultUnitLabel: 'Transfer(s)',
  },
  {
    id: 'tour_package',
    name: 'Tour Package',
    shortDesc: 'Historical package record',
    supplierRole: 'OTHER_SUPPLIER',
    supplierRoleLabel: 'Package / Supplier Payment',
    defaultUnitLabel: 'Package',
  },
  {
    id: 'sound_light_tickets',
    name: 'Sound & Light Show Tickets',
    shortDesc: 'Historical show ticket record',
    supplierRole: 'TICKET_PROVIDER',
    supplierRoleLabel: 'Show Ticket Cost',
    defaultUnitLabel: 'Tickets',
  },
  {
    id: 'other_custom',
    name: 'Other / Customized Service',
    shortDesc: 'Historical custom arrangement record',
    supplierRole: 'OTHER_SUPPLIER',
    supplierRoleLabel: 'Other Supplier Payment',
    defaultUnitLabel: 'Service',
  },
];

export const SERVICE_CATEGORY_MAP: Record<TourismServiceCategoryId, TourismServiceDefinition> = [
  ...TOURISM_SERVICE_CATALOG,
  ...LEGACY_TOURISM_SERVICE_DEFINITIONS,
].reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TourismServiceCategoryId, TourismServiceDefinition>
);

export interface CountryDialOption {
  code: string;
  name: string;
  dialCode: string;
}

export const COUNTRY_DIAL_OPTIONS: CountryDialOption[] = [
  { code: 'IN', name: 'India', dialCode: '+91' },
  { code: 'US', name: 'United States', dialCode: '+1' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44' },
  { code: 'FR', name: 'France', dialCode: '+33' },
  { code: 'DE', name: 'Germany', dialCode: '+49' },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971' },
  { code: 'AU', name: 'Australia', dialCode: '+61' },
  { code: 'CA', name: 'Canada', dialCode: '+1' },
  { code: 'JP', name: 'Japan', dialCode: '+81' },
  { code: 'SG', name: 'Singapore', dialCode: '+65' },
  { code: 'IT', name: 'Italy', dialCode: '+39' },
  { code: 'ES', name: 'Spain', dialCode: '+34' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31' },
  { code: 'CH', name: 'Switzerland', dialCode: '+41' },
  { code: 'IL', name: 'Israel', dialCode: '+972' },
  { code: 'KR', name: 'South Korea', dialCode: '+82' },
  { code: 'TH', name: 'Thailand', dialCode: '+66' },
  { code: 'MY', name: 'Malaysia', dialCode: '+60' },
  { code: 'NP', name: 'Nepal', dialCode: '+977' },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880' },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27' },
  { code: 'BR', name: 'Brazil', dialCode: '+55' },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64' },
  { code: 'OTHER', name: 'Other Country', dialCode: '+' },
];

export const SUGGESTED_DESTINATIONS: string[] = [
  'Chittorgarh Fort & Heritage Circuit',
  'Chittorgarh City & Vijay Stambh',
  'Shri Sanwaliyaji Temple (Mandaphia)',
  'Bassi Wildlife Sanctuary & Fort',
  'Menal Waterfall & Temple Circuit',
  'Sitamata Wildlife Sanctuary',
  'Chittorgarh - Udaipur Transfer / Tour',
  'Chittorgarh - Jaipur Tour',
  'Mewar Heritage Multi-Day Tour',
];

export const TAXI_VEHICLE_CATEGORIES = [
  'Sedan',
  'SUV',
  'Innova Crysta',
  'Tempo Traveller',
  'Other',
] as const;

export const VISIT_CHITTORGARH_BRAND = {
  tradeName: 'Visit Chittorgarh',
  legalName: 'Visit Chittorgarh',
  parentName: 'ChittorTech',
  parentWebsite: 'https://chittortech.in/',
  parentLogoUrl: '/branding/chittortech-logo.png',
  initiativeLabel: 'A ChittorTech Initiative',
  headerSubtitle: 'Tourism Services, Sightseeing & Travel Coordination',
  footerTagline: 'Tourism, Heritage & Travel Services',
  website: 'https://www.visitchittorgarh.in/',
  websiteDisplay: 'www.visitchittorgarh.in',
  phone: '+91 75974 51057',
  phoneHref: 'tel:+917597451057',
  email: 'visitchittorgarh@gmail.com',
  officialEmails: [
    'visitchittorgarh@gmail.com',
    'contact@chittortech.in',
    'business@chittortech.in',
  ],
  location: 'Chittorgarh, Rajasthan, India – 312001',
  authorizationLocation: 'Chittorgarh, Rajasthan, India',
  logoUrl: '/branding/visit-chittorgarh-logo.png',
  founderName: 'Lav Sharma',
  founderDesignation: 'Founder & Authorized Signatory',
  invoicePrefix: 'VC',
  defaultTerms: [
    'All tourism services are subject to confirmed itinerary and agreed schedule.',
    'Advance payments are adjusted strictly against the total billed invoice amount.',
    'Please retain this invoice reference for any itinerary updates or support.',
    'Subject to Chittorgarh, Rajasthan jurisdiction.',
  ],
} as const;

