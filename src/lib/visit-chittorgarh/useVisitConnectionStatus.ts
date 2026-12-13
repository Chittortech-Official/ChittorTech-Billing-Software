'use client';

import { useEffect, useState } from 'react';
import type { BusinessId } from '@/types';

export interface VisitConnectionStatusInfo {
  mode: string;
  connected: boolean;
  headerBadgeLabel: string;
  headerTone: 'emerald' | 'amber' | 'slate';
  pulse: boolean;
  headerTooltip: string;
  flyoutLabel: string;
  flyoutValue: string;
  footerLabel: string;
}

const DEFAULT_CHECKING: VisitConnectionStatusInfo = {
  mode: 'checking',
  connected: false,
  headerBadgeLabel: 'Connecting...',
  headerTone: 'slate',
  pulse: false,
  headerTooltip: 'Verifying database connection status...',
  flyoutLabel: 'Database Status',
  flyoutValue: 'Connecting...',
  footerLabel: 'Connecting...',
};

function mapStatusResponse(data: {
  connected?: boolean;
  error?: string;
}): VisitConnectionStatusInfo {
  if (data.connected) {
    return {
      mode: 'connected',
      connected: true,
      headerBadgeLabel: 'Database Connected',
      headerTone: 'emerald',
      pulse: true,
      headerTooltip: 'Database connection verified and active.',
      flyoutLabel: 'Database Status',
      flyoutValue: 'Connected',
      footerLabel: 'Database Connected',
    };
  }

  return {
    mode: 'disconnected',
    connected: false,
    headerBadgeLabel: 'Database Disconnected',
    headerTone: 'amber',
    pulse: false,
    headerTooltip: data.error || 'Database connection unavailable.',
    flyoutLabel: 'Database Status',
    flyoutValue: 'Disconnected',
    footerLabel: 'Database Disconnected',
  };
}

export function useVisitConnectionStatus(
  activeBusinessId: BusinessId,
  enabled = true
): VisitConnectionStatusInfo {
  const [status, setStatus] = useState<VisitConnectionStatusInfo>(DEFAULT_CHECKING);

  useEffect(() => {
    if (!enabled || activeBusinessId !== 'visit_chittorgarh') return;
    let active = true;

    fetch('/api/visit-chittorgarh/status')
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          connected?: boolean;
          error?: string;
        } | null;
        if (!active) return;
        setStatus(
          mapStatusResponse({
            connected: res.ok && Boolean(data?.connected),
            error: data?.error,
          })
        );
      })
      .catch(() => {
        if (active) {
          setStatus(
            mapStatusResponse({
              connected: false,
              error: 'Unable to reach database service.',
            })
          );
        }
      });

    return () => {
      active = false;
    };
  }, [activeBusinessId, enabled]);

  return status;
}
