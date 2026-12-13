import { BillingDocumentType, BillingInvoice, BusinessId } from '@/types';

export type SignatureMethodOption = 'digital' | 'manual' | 'both';
export type SignatureRenderMode = 'digital' | 'manual';

export interface BusinessSignatureConfig {
  businessId: BusinessId;
  signatoryName: string;
  designation: string;
  signatureImageDataUrl: string;
  stampImageDataUrl: string;
  updatedAt: string;
}

export interface DocumentAuthorizationRecord {
  invoiceId: string;
  businessId: BusinessId;
  invoiceNumber: string;
  documentType: BillingDocumentType;
  mode: SignatureMethodOption;
  signatureKind: 'ELECTRONIC_SIGNATURE' | 'MANUAL_SIGNATURE';
  cryptographicSigning: false;
  signatoryName: string;
  designation: string;
  signatureImageDataUrl: string;
  stampImageDataUrl: string;
  authorizedBy: string;
  authorizedAt: string;
  integrityDigest: string;
}

export const MAX_SIGNATURE_IMAGE_BYTES = 256 * 1024; // 256 KB per PNG asset
const SESSION_SIGNATURES_KEY = 'ct_billing_session_signatures_v1';
const SESSION_AUTH_SNAPSHOTS_KEY = 'ct_billing_session_auth_snapshots_v1';

const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function validatePngDataUrl(dataUrl: string): {
  valid: boolean;
  byteLength: number;
  error?: string;
} {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { valid: false, byteLength: 0, error: 'Image data is empty.' };
  }
  const prefix = 'data:image/png;base64,';
  if (!dataUrl.startsWith(prefix)) {
    return {
      valid: false,
      byteLength: 0,
      error: 'Only transparent PNG (.png) images are supported.',
    };
  }
  const b64 = dataUrl.slice(prefix.length).trim();
  if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
    return { valid: false, byteLength: 0, error: 'Invalid PNG base64 encoding.' };
  }

  // Decode base64 bytes cleanly in both browser and Node.js
  let bytes: Uint8Array;
  if (typeof Buffer !== 'undefined') {
    bytes = Uint8Array.from(Buffer.from(b64, 'base64'));
  } else {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
  }

  if (bytes.length < PNG_MAGIC_BYTES.length) {
    return { valid: false, byteLength: bytes.length, error: 'File is not a valid PNG image.' };
  }
  if (bytes.length > MAX_SIGNATURE_IMAGE_BYTES) {
    return {
      valid: false,
      byteLength: bytes.length,
      error: `PNG size (${Math.ceil(bytes.length / 1024)} KB) exceeds the 256 KB limit.`,
    };
  }
  for (let i = 0; i < PNG_MAGIC_BYTES.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC_BYTES[i]) {
      return {
        valid: false,
        byteLength: bytes.length,
        error: 'Invalid PNG signature header. Please upload a true PNG file.',
      };
    }
  }

  return { valid: true, byteLength: bytes.length };
}

export function buildAuthorizedPdfFilename(
  invoiceNumber: string,
  version: 'Digital' | 'Manual'
): string {
  const cleanNumber = (invoiceNumber || 'DOCUMENT')
    .trim()
    .replace(/[^a-zA-Z0-9-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${cleanNumber || 'DOCUMENT'}_${version}.pdf`;
}

export function loadSessionSignatures(): Record<string, BusinessSignatureConfig> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(SESSION_SIGNATURES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BusinessSignatureConfig>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getBusinessSignatureConfig(
  businessId: BusinessId
): BusinessSignatureConfig | null {
  const all = loadSessionSignatures();
  const cfg = all[businessId];
  // Strictly isolated per businessId: never fall back to ChittorTech or any other entity.
  if (!cfg || cfg.businessId !== businessId) return null;
  return cfg;
}

export function saveBusinessSessionSignature(
  config: BusinessSignatureConfig
): Record<string, BusinessSignatureConfig> {
  const all = loadSessionSignatures();
  const next: Record<string, BusinessSignatureConfig> = {
    ...all,
    [config.businessId]: {
      ...config,
      updatedAt: new Date().toISOString(),
    },
  };
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(SESSION_SIGNATURES_KEY, JSON.stringify(next));
  }
  return next;
}

export function removeBusinessSessionSignature(
  businessId: BusinessId
): Record<string, BusinessSignatureConfig> {
  const all = loadSessionSignatures();
  const next = { ...all };
  delete next[businessId];
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(SESSION_SIGNATURES_KEY, JSON.stringify(next));
  }
  return next;
}

export function loadSessionAuthSnapshots(): Record<string, DocumentAuthorizationRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(SESSION_AUTH_SNAPSHOTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, DocumentAuthorizationRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getDocumentAuthorizationSnapshot(
  invoice: BillingInvoice | null | undefined
): DocumentAuthorizationRecord | null {
  if (!invoice?.id) return null;
  const snapshots = loadSessionAuthSnapshots();
  const rec = snapshots[invoice.id];
  if (!rec || rec.businessId !== invoice.businessId) return null;
  return rec;
}

export function saveDocumentAuthorizationSnapshot(
  record: DocumentAuthorizationRecord
): void {
  if (typeof window === 'undefined' || !record.invoiceId) return;
  try {
    const all = loadSessionAuthSnapshots();
    all[record.invoiceId] = record;
    window.sessionStorage.setItem(SESSION_AUTH_SNAPSHOTS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function clearAllSessionSignatures(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_SIGNATURES_KEY);
    window.sessionStorage.removeItem(SESSION_AUTH_SNAPSHOTS_KEY);
  } catch {
    // ignore storage errors
  }
}

export function formatAuthorizationTimestamp(isoString: string): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

