import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { getFirebaseAdminDb } from '@/lib/firebase/admin';
import { getLivePartnershipAdapters } from '@/lib/partnership/adaptersProvider';
import {
  invalidatePartnershipSummaryCache,
  queryPartnershipContributionsPage,
  reconcilePartnershipSummaryFromSurvivingDocs,
  saveChittorTechManualProject,
} from '@/lib/partnership/partnershipStore';
import { partnershipManualProjectSchema } from '@/lib/partnership/validation';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import { FirestoreUnavailableError } from '@/lib/visit-chittorgarh/repositoryProvider';
import { invalidateVisitSummaryCache } from '@/lib/visit-chittorgarh/summaryService';

export async function POST(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = checkVisitApiRateLimit(session.email);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  try {
    const body = await req.json();
    if (body?.businessId && body.businessId !== 'chittortech') {
      return NextResponse.json(
        {
          error:
            'Visit Chittorgarh contributions synchronize automatically from Tourism Invoices. Manual entries are restricted to the ChittorTech workspace.',
        },
        { status: 400 }
      );
    }

    const parsed = partnershipManualProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid project entry payload' },
        { status: 400 }
      );
    }

    const adapters = getLivePartnershipAdapters();

    // Duplicate detection for new Miscellaneous / Tip entries
    if (!parsed.data.id && !parsed.data.allowDuplicate && parsed.data.entryCategory === 'MISCELLANEOUS') {
      const normalizedTitle = parsed.data.projectName.trim().toLowerCase();
      const existingPage = await queryPartnershipContributionsPage(adapters, {
        scope: 'miscellaneous',
        pageSize: 50,
        includeTest: Boolean(parsed.data.isTest),
      });
      const dupMatch = existingPage.items.find(
        (c) =>
          c.activityDate === parsed.data.receivedDate &&
          Math.abs(c.agreedBillingAmount - parsed.data.agreedAmount) < 0.005 &&
          c.projectName.trim().toLowerCase() === normalizedTitle
      );
      if (dupMatch) {
        return NextResponse.json(
          {
            error:
              'A miscellaneous entry with the exact same description, date, and amount already exists.',
            duplicateWarning: true,
            existingRef: dupMatch.projectRef,
            existingTitle: dupMatch.projectName,
            existingDate: dupMatch.activityDate,
            existingAmount: dupMatch.agreedBillingAmount,
          },
          { status: 409 }
        );
      }
    }

    const saved = await saveChittorTechManualProject(adapters, parsed.data, session.email);
    invalidateVisitSummaryCache();
    return NextResponse.json(saved, { status: parsed.data.id ? 200 : 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save manual project';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = checkVisitApiRateLimit(session.email);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const body = (await req.json().catch(() => null)) as { id?: string; reason?: string } | null;
    const projectId = (searchParams.get('id') || body?.id || '').trim();
    const reason = (body?.reason || searchParams.get('reason') || 'Removed by administrator').trim();

    if (!projectId) {
      return NextResponse.json({ error: 'Entry ID is required for deletion.' }, { status: 400 });
    }
    if (projectId.startsWith('invoice_')) {
      return NextResponse.json(
        {
          error:
            'Invoice-generated partnership records cannot be deleted here. Use the Invoices & Receipts cancellation workflow.',
        },
        { status: 400 }
      );
    }

    const db = getFirebaseAdminDb();
    if (!db) {
      throw new FirestoreUnavailableError('Database service is temporarily unavailable.');
    }
    const ws = db.collection('chittortech_partnership').doc('workspace');
    const projRef = ws.collection('projects').doc(projectId);
    const contribId = `contribution_${projectId}`;
    const contribRef = ws.collection('contributions').doc(contribId);
    const payQuery = ws
      .collection('contribution_payments')
      .where('contributionId', '==', contribId);

    const txResult = await db.runTransaction(async (tx) => {
      const [projSnap, contribSnap, paySnap] = await Promise.all([
        tx.get(projRef),
        tx.get(contribRef),
        tx.get(payQuery),
      ]);

      if (!projSnap.exists && !contribSnap.exists) {
        return { kind: 'not_found' as const };
      }

      const netPaid = paySnap.docs.reduce((sum, d) => sum + Number(d.data()?.amount || 0), 0);
      if (Math.abs(netPaid) > 0.005) {
        return { kind: 'has_payments' as const, netPaid };
      }

      const projData = projSnap.data() || {};
      const contribData = contribSnap.data() || {};
      const refLabel = String(projData.projectRef || contribData.projectRef || projectId);
      const nameLabel = String(projData.projectName || contribData.projectName || 'Entry');
      const amountVal = Number(projData.agreedAmount ?? contribData.agreedBillingAmount ?? 0);
      const dateVal = String(projData.receivedDate || contribData.activityDate || '');
      const isTest = Boolean(projData.isTest ?? contribData.isTest);
      const now = new Date().toISOString();
      const auditId = `audit_del_${projectId}_${Date.now()}`;

      tx.set(ws.collection('audit_logs').doc(auditId), {
        id: auditId,
        docType: 'audit',
        businessId: 'chittortech',
        action: 'MANUAL_PROJECT_UPDATED',
        entityType: 'manual_project',
        entityId: projectId,
        summary: `Deleted ${refLabel} (${nameLabel}, ₹${amountVal.toFixed(2)}, ${dateVal}). Reason: ${reason}`,
        actorEmail: session.email,
        isTest,
        createdAt: now,
      });
      if (projSnap.exists) tx.delete(projRef);
      if (contribSnap.exists) tx.delete(contribRef);

      return { kind: 'deleted' as const, refLabel, isTest };
    });

    if (txResult.kind === 'not_found') {
      return NextResponse.json({ error: 'Entry not found.' }, { status: 404 });
    }
    if (txResult.kind === 'has_payments') {
      return NextResponse.json(
        {
          error: `Cannot delete entry while ₹${txResult.netPaid.toFixed(2)} in contribution payment(s) remain active. Reverse linked payment(s) first.`,
        },
        { status: 409 }
      );
    }

    const adapters = getLivePartnershipAdapters();
    invalidatePartnershipSummaryCache();
    invalidateVisitSummaryCache();
    await reconcilePartnershipSummaryFromSurvivingDocs(adapters.chittortech, txResult.isTest);

    return NextResponse.json({
      deleted: true,
      projectId,
      contributionId: contribId,
      projectRef: txResult.refLabel,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete entry';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

