import crypto from 'node:crypto';
import { VISIT_CHITTORGARH_BRAND } from './serviceCatalog.ts';
import type {
  VisitInvoiceAuthorization,
  VisitSignatureMode,
} from './types.ts';

export function buildDocumentIntegrityDigest(params: {
  invoiceId: string;
  invoiceNumber: string;
  finalCustomerBilling: number;
  signingDate: string;
  authorizedBy: string;
  mode: VisitSignatureMode;
  revision: number;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(params))
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
}

/**
 * Applies Visit Chittorgarh's single automatic electronic authorization policy:
 * - Always produces `AUTO_FOUNDER_AUTHORIZATION` (`Lav Sharma`, Founder & Authorized Signatory)
 * - Records Asia/Kolkata-renderable ISO timestamp cleanly on server without fake cryptographic DSC claims
 * - Preserves existing original authorization date when updating existing invoices and increments revision cleanly
 */
export function authorizeVisitDocumentSignature(params: {
  invoiceId: string;
  invoiceNumber: string;
  finalCustomerBilling: number;
  signingDate?: string;
  authorizedBy: string;
  previousRevision?: number;
}): VisitInvoiceAuthorization {
  const revision = (params.previousRevision || 0) + 1;
  const now = new Date().toISOString();
  const signingTimestamp = params.signingDate?.trim() || now;
  const mode: VisitSignatureMode = 'AUTO_FOUNDER_AUTHORIZATION';

  const integrityDigest = buildDocumentIntegrityDigest({
    invoiceId: params.invoiceId,
    invoiceNumber: params.invoiceNumber,
    finalCustomerBilling: params.finalCustomerBilling,
    signingDate: signingTimestamp,
    authorizedBy: params.authorizedBy,
    mode,
    revision,
  });

  return {
    mode,
    signatoryName: VISIT_CHITTORGARH_BRAND.founderName,
    designation: VISIT_CHITTORGARH_BRAND.founderDesignation,
    organization: VISIT_CHITTORGARH_BRAND.tradeName,
    signingDate: signingTimestamp,
    authorizedBy: params.authorizedBy,
    integrityDigest,
    cryptographicSigning: false,
    verificationStatus: 'ELECTRONICALLY_AUTHORIZED',
    revision,
    lockedAt: now,
    statusLabel: 'Electronically Authorized',
  };
}
