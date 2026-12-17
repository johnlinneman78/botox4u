import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { checkRateLimit } from '@/lib/validation'

// "I need a price" alert signups (Frey Chu playbook build, Dec 16, 2026).
//
// A visitor on a listing with no published price leaves an email and
// gets ONE email when a patient-reported price for that clinic (or
// that city) is in the pool. Sending happens in the dispatch route
// (app/api/price-alerts/dispatch), never here.
//
// The email is the record: an alert is a contact by design, the one
// place this build collects one. It is stored in price_alerts ONLY —
// never on a price report, never linked to one. Dispatch counts only
// approved, non-outlier reports, and the alert email never shows a
// price or a single report (see the migration header for the rules).
//
// Writes run server side with the service-role key, the same pattern
// as /api/price-reports: RLS has no anonymous policy on price_alerts,
// and validation below runs before the service key touches anything.
// Until the 20261216_price_alerts.sql migration is applied in the
// Supabase SQL Editor, inserts fail and this route returns 500 — the
// signup form says so honestly instead of pretending to save.

const alertSchema = z
    .object({
        email: z
            .string()
            .max(254)
            .refine((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()), 'Please enter a valid email'),
        provider_id: z.string().uuid().nullable().optional(),
        city: z.string().max(100).nullable().optional(),
        state: z.string().max(100).nullable().optional(),
        product: z.enum(['botox', 'dysport', 'daxxify', 'xeomin']).optional(),
    })
    .superRefine((data, ctx) => {
        if (!data.provider_id && !data.city?.trim()) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['city'],
                message: 'Please pick a clinic or a city',
            })
        }
    })

export async function POST(req: Request) {
    try {
        const body = await req.json()
        const validated = alertSchema.safeParse(body)
        if (!validated.success) {
            const firstError = Object.values(validated.error.flatten().fieldErrors).flat()[0] || 'Please check your answers.'
            return NextResponse.json({ error: firstError }, { status: 400 })
        }
        const data = validated.data
        const email = data.email.trim().toLowerCase()
        const product = data.product ?? 'botox'

        // Rate limit: 5 signups per minute per IP, same in-memory
        // pattern and limits as /api/price-reports.
        const forwarded = req.headers.get('x-forwarded-for')
        const ip = forwarded ? forwarded.split(',')[0].trim() : 'unknown'
        if (!checkRateLimit(`price-alert:${ip}`, 5, 60000)) {
            return NextResponse.json({ error: 'Too many signups. Please wait a minute and try again.' }, { status: 429 })
        }

        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
        if (!supabaseUrl || !serviceKey) {
            console.error('price-alerts: Supabase service credentials missing')
            return NextResponse.json({ error: 'Alerts are unavailable right now' }, { status: 500 })
        }
        const supabase = createClient(supabaseUrl, serviceKey)

        // Clinic alert: the clinic must be a real row in providers, and
        // the city/state are filled from the row (same rule as detailed
        // price reports), so the alert survives on its own facts.
        let city = data.city?.trim() || null
        let state = data.state?.trim() || null
        if (data.provider_id) {
            const { data: provider, error: providerError } = await supabase
                .from('providers')
                .select('id, city, state')
                .eq('id', data.provider_id)
                .single()
            if (providerError || !provider) {
                return NextResponse.json({ error: 'Please pick a clinic from the list' }, { status: 400 })
            }
            city = provider.city ?? city
            state = provider.state ?? state
        }

        // Dedupe: an active alert for the same email + target + product
        // is already the whole signup. Say success, insert nothing.
        let existingQuery = supabase
            .from('price_alerts')
            .select('id')
            .eq('email', email)
            .eq('product', product)
            .eq('status', 'active')
        existingQuery = data.provider_id
            ? existingQuery.eq('provider_id', data.provider_id)
            : existingQuery.is('provider_id', null).ilike('city', city as string)
        const { data: existing } = await existingQuery.limit(1)
        if (existing && existing.length > 0) {
            return NextResponse.json({ success: true, already: true })
        }

        const { error } = await supabase.from('price_alerts').insert({
            email,
            provider_id: data.provider_id ?? null,
            city,
            state,
            product,
            status: 'active',
        })
        if (error) throw error

        return NextResponse.json({ success: true })
    } catch (error) {
        console.error('price-alerts: failed to save alert', error)
        return NextResponse.json({ error: 'Could not save your alert. Please try again.' }, { status: 500 })
    }
}
