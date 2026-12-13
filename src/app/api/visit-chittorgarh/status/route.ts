import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { VISIT_CHITTORGARH_COLLECTION } from '@/lib/visit-chittorgarh/repository';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';

export async function GET(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const host = req.headers.get('host') || '';
  const appEnvironment =
    host.includes('localhost') || host.startsWith('127.0.0.1')
      ? 'Local Development'
      : 'Production';

  try {
    const repo = getVisitChittorgarhRepository();
    const connected = await repo.pingConnection();

    return NextResponse.json({
      businessId: 'visit_chittorgarh',
      connected,
      appEnvironment,
      repositoryMode: repo.mode,
      isLiveFirestore: repo.isLiveFirestore,
      collection: VISIT_CHITTORGARH_COLLECTION,
      projectId: process.env.FIREBASE_PROJECT_ID || 'chittor-tech',
    });
  } catch (err) {
    const status = err instanceof FirestoreUnavailableError ? 503 : 500;
    return NextResponse.json(
      {
        businessId: 'visit_chittorgarh',
        connected: false,
        appEnvironment,
        repositoryMode: 'unavailable',
        isLiveFirestore: false,
        collection: VISIT_CHITTORGARH_COLLECTION,
        projectId: process.env.FIREBASE_PROJECT_ID || 'chittor-tech',
        error: err instanceof Error ? err.message : 'Firebase Firestore unavailable',
      },
      { status }
    );
  }
}
