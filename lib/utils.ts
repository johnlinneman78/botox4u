import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs))
}

export function slugify(text: string): string {
    return text
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/[\s_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
}

export function formatCurrency(amount: number): string {
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(amount)
}

// Clinic-posted price as displayed with the "Price posted by the clinic"
// label: a two-decimal range ("$12.60–$14.50") when the clinic posted a
// top end, otherwise the single price in the standard formatCurrency
// style. Matches the provider page's range rendering exactly.
export function formatClinicPostedPrice(perUnit: number, maxPerUnit?: number | null): string {
    if (maxPerUnit != null) {
        return `$${Number(perUnit).toFixed(2)}–$${Number(maxPerUnit).toFixed(2)}`
    }
    return formatCurrency(perUnit)
}

export function formatPhoneNumber(phone: string): string {
    const cleaned = phone.replace(/\D/g, '')
    const match = cleaned.match(/^(\d{3})(\d{3})(\d{4})$/)
    if (match) {
        return `(${match[1]}) ${match[2]}-${match[3]}`
    }
    return phone
}

// business_type is a raw DB enum. 'organization' is an old import value
// that reads as nonsense in customer copy ("Washington organization"), so
// map it to a human label. Other values pass through as-is.
export function businessTypeLabel(businessType?: string | null, fallback = 'Aesthetic Medicine Provider'): string {
    if (businessType === 'organization') return 'Medical Spa'
    return businessType || fallback
}
