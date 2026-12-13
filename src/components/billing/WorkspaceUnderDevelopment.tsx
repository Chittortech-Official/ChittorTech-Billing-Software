'use client';

import React, { useEffect, useRef } from 'react';
import Image from 'next/image';
import gsap from 'gsap';
import { ArrowRight, Construction, Crown } from 'lucide-react';

interface WorkspaceUnderDevelopmentProps {
  onSwitchToVisitChittorgarh: () => void;
}

export const WorkspaceUnderDevelopment: React.FC<WorkspaceUnderDevelopmentProps> = ({
  onSwitchToVisitChittorgarh,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || !cardRef.current) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        cardRef.current,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    });
    return () => ctx.revert();
  }, []);

  return (
    <div className="w-full py-6 sm:py-10 flex items-center justify-center">
      <div
        ref={cardRef}
        className="w-full max-w-2xl rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-7 sm:p-10 shadow-sm text-center space-y-6"
      >
        <div className="flex items-center justify-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-1.5 shadow-2xs shrink-0">
            <Image
              src="/assets/images/ct-logo.png"
              alt="ChittorTech Logo"
              width={32}
              height={32}
              className="object-contain"
            />
          </div>
          <div className="text-left">
            <div className="flex items-center gap-1.5">
              <span className="text-base font-extrabold tracking-tight text-[#334155]">
                Chittor<span className="text-[#2563EB]">Tech</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-[#EAF3FF] border border-[#D6E8FF] px-2 py-0.5 text-[10px] font-bold text-[#2563EB] uppercase tracking-wider">
                <Crown className="w-3 h-3" />
                Parent Organization
              </span>
            </div>
            <p className="text-xs font-medium text-[#64748B]">ChittorTech Billing Suite</p>
          </div>
        </div>

        <div className="h-px bg-[#E2E8F0]" />

        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EAF3FF] border border-[#D6E8FF] text-[#2563EB]">
          <Construction className="w-7 h-7" />
        </div>

        <div className="space-y-2.5 max-w-lg mx-auto">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#FDE68A] bg-[#FEF3C7] px-3 py-1 text-[11px] font-bold text-[#B45309]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B45309]" />
            <span>Status: Development in Progress</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0F172A] pt-1">
            ChittorTech Billing — Under Development
          </h2>

          <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
            The ChittorTech Billing workspace is currently under development. Our Visit Chittorgarh
            billing workspace is being developed first as part of the phased implementation of the
            ChittorTech Billing Suite.
          </p>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={onSwitchToVisitChittorgarh}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition-colors"
          >
            <span>Switch to Visit Chittorgarh</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

