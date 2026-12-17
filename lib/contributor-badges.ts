/**
 * Contributor badges (Frey Chu playbook build, Dec 16, 2026).
 *
 * Earned only: a badge exists because this browser submitted price
 * reports. No clinic money, no referral codes, no purchase — the
 * plasma-directory referral-code mechanic was deliberately NOT copied
 * (see the playbook): clinic money attached to contributor rewards
 * would break the neutral pricing position. Badges are recognition
 * only, and they never change ranking, scoring, or visibility.
 *
 * Honest mechanics, same as the give-to-get unlock in
 * lib/price-pool-seed.ts: this is a soft, device-local record in
 * localStorage. It is NOT an account. Clearing the browser, or using
 * another device, starts over — and the copy wherever badges show
 * must say "on this device" rather than implying a saved profile.
 * Nothing here is sent to the server; submission counts that matter
 * for publication come from price_reports rows, never from this file.
 */

export interface ContributorBadge {
    key: string
    /** Reports submitted from this browser needed to earn it. */
    reports: number
    label: string
}

export const CONTRIBUTOR_BADGES: readonly ContributorBadge[] = [
    { key: 'price-reporter', reports: 1, label: 'Price Reporter' },
    { key: 'price-scout', reports: 3, label: 'Price Scout' },
    { key: 'price-guide', reports: 5, label: 'Price Guide' },
] as const

const COUNT_KEY = 'va:contributor:report-count'

export interface ContributorState {
    count: number
    earned: ContributorBadge[]
    /** The next badge not yet earned, null when all are earned. */
    next: ContributorBadge | null
    /** The badge this report just earned, when a submission crosses a tier. */
    justEarned: ContributorBadge | null
}

function stateFor(count: number, justEarned: ContributorBadge | null): ContributorState {
    return {
        count,
        earned: CONTRIBUTOR_BADGES.filter((b) => count >= b.reports),
        next: CONTRIBUTOR_BADGES.find((b) => count < b.reports) ?? null,
        justEarned,
    }
}

export function getContributorState(): ContributorState {
    try {
        const raw = window.localStorage.getItem(COUNT_KEY)
        const count = raw ? Math.max(0, parseInt(raw, 10) || 0) : 0
        return stateFor(count, null)
    } catch {
        return stateFor(0, null)
    }
}

/** Call once per successful price-report submission. */
export function recordReport(): ContributorState {
    try {
        const before = getContributorState().count
        const count = before + 1
        window.localStorage.setItem(COUNT_KEY, String(count))
        const justEarned = CONTRIBUTOR_BADGES.find((b) => b.reports === count) ?? null
        return stateFor(count, justEarned)
    } catch {
        return stateFor(0, null)
    }
}
