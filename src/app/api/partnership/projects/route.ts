import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { getLivePartnershipAdapters } from '@/lib/partnership/adaptersProvider';
import { saveChittorTechManualProject } from '@/lib/partnership/partnershipStore';
import { partnershipManualProjectSchema } from '@/lib/partnership/validation';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import { FirestoreUnavailableError } from '@/lib/visit-chittorgarh/repositoryProvider';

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
    const saved = await saveChittorTechManualProject(adapters, parsed.data, session.email);
    return NextResponse.json(saved, { status: parsed.data.id ? 200 : 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save manual project';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 400 }
    );
  }
}

