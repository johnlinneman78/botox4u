'use client'

import { useEffect, useState } from 'react'
import { getContributorState, type ContributorState } from '@/lib/contributor-badges'

// Earned contributor badges, shown from the device-local record in
// lib/contributor-badges.ts. Renders nothing until this browser has
// submitted at least one price report, and says "on this device"
// wherever it appears: the record is not an account, and this
// component never pretends otherwise. Badges are recognition only —
// they never change ranking, scoring, or what a visitor can see
// (the give-to-get breakdown unlock is a separate mechanic, in
// lib/price-pool-seed.ts).

export function ContributorBadges() {
    const [state, setState] = useState<ContributorState | null>(null)

    useEffect(() => {
        setState(getContributorState())
    }, [])

    if (!state || state.count === 0) return null

    return (
        <div className="mt-6 border-t border-[#3D2B1F]/10 pt-5">
            <p className="text-sm font-bold text-[#3D2B1F] uppercase tracking-wider">Your contributor badges</p>
            <div className="mt-3 flex flex-wrap gap-2">
                {state.earned.map((badge) => (
                    <span
                        key={badge.key}
                        className="inline-flex items-center rounded-full bg-[#3D2B1F] px-3 py-1.5 text-sm font-medium text-[#FAF8F5]"
                    >
                        {badge.label}
                    </span>
                ))}
                {state.next && (
                    <span className="inline-flex items-center rounded-full border border-dashed border-[#3D2B1F]/30 px-3 py-1.5 text-sm text-[#3D2B1F]/60">
                        {state.next.label} at {state.next.reports} reports
                    </span>
                )}
            </div>
            <p className="text-sm text-[#3D2B1F]/50 leading-relaxed mt-3">
                {state.count} {state.count === 1 ? 'price' : 'prices'} shared on this device. Badges live on this
                device only — they are a thank-you, not an account.
            </p>
        </div>
    )
}
