'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'

// "I need a price" alert signup — Frey Chu playbook build, Dec 16, 2026.
//
// Placement: inside the missing-price price-report block on provider
// pages — the listing has no published price, so next to "share what
// you paid" sits "tell me when a price lands." The email goes to
// price_alerts ONLY (see app/api/price-alerts): it is never linked to
// any price report, and the alert is one email, fired by the dispatch
// route when an approved report for this clinic is in the pool.

interface PriceAlertSignupProps {
    providerId?: string
    providerName?: string
    city?: string | null
    state?: string | null
}

const inputClass =
    'w-full px-4 py-3 rounded-2xl border border-[#3D2B1F]/15 bg-white outline-none transition-all text-base text-[#3D2B1F] focus:ring-4 focus:ring-[#C9A96E]/20'

export function PriceAlertSignup({ providerId, providerName, city, state }: PriceAlertSignupProps) {
    const [email, setEmail] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isDone, setIsDone] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError(null)
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            setError('Please enter a valid email.')
            return
        }
        setIsSubmitting(true)
        try {
            const res = await fetch('/api/price-alerts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: email.trim(),
                    provider_id: providerId ?? null,
                    city: providerId ? null : (city ?? null),
                    state: state ?? null,
                    product: 'botox',
                }),
            })
            const data = await res.json()
            if (!res.ok) {
                setError(data.error || 'Could not save your alert. Please try again.')
                return
            }
            setIsDone(true)
        } catch {
            setError('Could not save your alert. Please try again.')
        } finally {
            setIsSubmitting(false)
        }
    }

    if (isDone) {
        return (
            <div className="mt-6 border-t border-[#3D2B1F]/10 pt-5">
                <p className="text-[#3D2B1F] font-medium">You are on the list.</p>
                <p className="text-[#3D2B1F]/60 leading-relaxed mt-1">
                    We will send one email when a patient-reported price
                    {providerName ? ` for ${providerName}` : ''} is in the pool. Nothing else.
                </p>
            </div>
        )
    }

    return (
        <div className="mt-6 border-t border-[#3D2B1F]/10 pt-5">
            <p className="text-[#3D2B1F] font-medium">Not treated here yet? Get told when a price lands.</p>
            <p className="text-[#3D2B1F]/60 leading-relaxed mt-1">
                Leave an email and we will send one message when a patient-reported price
                {providerName ? ` for ${providerName}` : ' for this city'} is in the pool. One email. Nothing else.
            </p>
            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row">
                <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Your email"
                    maxLength={254}
                    autoComplete="email"
                    aria-label="Email for price alert"
                    className={inputClass}
                />
                <Button type="submit" disabled={isSubmitting} className="shrink-0">
                    {isSubmitting ? 'Saving…' : 'Alert me'}
                </Button>
            </form>
            {error && (
                <p role="alert" className="text-sm font-medium text-red-700 mt-3">
                    {error}
                </p>
            )}
        </div>
    )
}
