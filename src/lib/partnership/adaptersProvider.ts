import { getVisitChittorgarhRepository } from '../visit-chittorgarh/repositoryProvider.ts';
import { getChittorTechPartnershipRepository } from './chittortechRepository.ts';
import type { PartnershipAdapters } from './partnershipStore.ts';
import {
  createChittorTechPartnershipAdapter,
  createVisitPartnershipAdapter,
} from './repository.ts';

export function getLivePartnershipAdapters(): PartnershipAdapters {
  const visitRepo = getVisitChittorgarhRepository();
  const ctRepo = getChittorTechPartnershipRepository();
  return {
    visit_chittorgarh: createVisitPartnershipAdapter(visitRepo),
    chittortech: createChittorTechPartnershipAdapter(ctRepo),
  };
}

