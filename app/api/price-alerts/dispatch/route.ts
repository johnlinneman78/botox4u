import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { NICHE } from '@/config/niche'
import { SEED_PROVISIONAL_THRESHOLD } from '@/lib/price-pool-seed'

// "I need a price" alert dispatch (Frey Chu playbook build, Dec 16,
// 2026). Sends the ONE email each price_alerts signup promised.
//
// Trigger: Vercel Cron hits GET /api/price-alerts/dispatch?run=1 once
// a day (see vercel.json). Same gate as /api/digest: sending requires
// the x-vercel-cron header (or the vercel-cron user agent). A plain
// GET, or ?run=1 without cron proof, is a preview only — counts plus
// masked emails, nothing sent — so the route can be opened safely.
//
// When an alert fires (counts are APPROVED, non-outlier reports only,
// matching the aggregation rules in lib/price-pool-seed.ts):
//   clinic alert  >= 1 approved report for that clinic + product. The
//                 email says a patient-reported price is in the pool.
//                 It never shows the price or any single report —
//                 public ranges still need 20+ reports, and the copy
//                 in the email says exactly that.
//   city alert    the city + product pool reaches 20 approved reports,
//                 the site's published "Early range" threshold.
// After a successful send the alert is marked 'notified' and never
// mails again. A failed send leaves the alert active for the next run
// and is logged — the Resend SDK returns rejections as result.error
// instead of throwing, so the result is always inspected.

export const dynamic = 'force-dynamic'

const MAX_SENDS_PER_RUN = 50

type AlertRow = {
    id: string
    email: string
    provider_id: string | null
    city: string | null
    state: string | null
    product: string
    unsubscribe_token: string
}

function maskEmail(email: string): string {
    const at = email.indexOf('@')
    if (at <= 1) return '***'
    return `${email.slice(0, 2)}***${email.slice(at)}`
}

function productLabel(product: string): string {
    return product.charAt(0).toUpperCase() + product.slice(1)
}

function cityPath(city: string, state: string | null): string {
    const slug = city.toLowerCase().replace(/\s+/g, '-')
    return state ? `/injectors/${state.toLowerCase()}/${slug}` : '/find-providers'
}

export async function GET(req: Request) {
    const url = new URL(req.url)
    const cronHeader = req.headers.get('x-vercel-cron')
    const cronAgent = (req.headers.get('user-agent') || '').includes('vercel-cron')
    const isCron = !!cronHeader || cronAgent
    const wantsSend = url.searchParams.get('run') === '1'
    const shouldSend = wantsSend && isCron
    if (wantsSend && !isCron) {
        console.warn('price-alerts dispatch: send refused — ?run=1 without Vercel Cron proof')
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceKey) {
        console.error('price-alerts dispatch: Supabase service credentials missing')
        return NextResponse.json({ error: 'Alert dispatch is unavailable right now' }, { status: 500 })
    }
    const supabase = createClient(supabaseUrl, serviceKey)

    const { data: alerts, error: alertsError } = await supabase
        .from('price_alerts')
        .select('id, email, provider_id, city, state, product, unsubscribe_token')
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(500)
    if (alertsError) {
        // Until 20261216_price_alerts.sql is applied this is the
        // expected failure; say so in the log, not to a visitor.
        console.error('price-alerts dispatch: could not read price_alerts', alertsError.message)
        return NextResponse.json({ error: 'Alert dispatch is unavailable right now' }, { status: 500 })
    }

    // Work out which alerts fire, before any sending decision.
    type Ready = { alert: AlertRow; headline: string; link: string }
    const ready: Ready[] = []
    for (const alert of (alerts ?? []) as AlertRow[]) {
        let countQuery = supabase
            .from('price_reports')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'approved')
            .eq('flagged_outlier', false)
            .eq('product', alert.product)
        countQuery = alert.provider_id ? countQuery.eq('provider_id', alert.provider_id) : countQuery.ilike('city', alert.city as string)
        const { count, error: countError } = await countQuery
        if (countError) {
            console.error('price-alerts dispatch: count failed for alert', alert.id, countError.message)
            continue
        }
        const approved = count ?? 0

        if (alert.provider_id) {
            if (approved < 1) continue
            const { data: provider } = await supabase
                .from('providers')
                .select('name, slug')
                .eq('id', alert.provider_id)
                .single()
            if (!provider) continue
            ready.push({
                alert,
                headline: provider.name as string,
                link: `https://${NICHE.domain}/provider/${provider.slug}`,
            })
        } else {
            if (approved < SEED_PROVISIONAL_THRESHOLD) continue
            ready.push({
                alert,
                headline: `${alert.city} ${productLabel(alert.product)}`,
                link: `https://${NICHE.domain}${cityPath(alert.city as string, alert.state)}`,
            })
        }
    }

    if (!shouldSend) {
        return NextResponse.json({
            preview: true,
            activeAlerts: (alerts ?? []).length,
            readyToSend: ready.length,
            sample: ready.slice(0, 3).map((r) => ({ email: maskEmail(r.alert.email), target: r.headline })),
        })
    }

    const apiKey = process.env.SENDGRID_API_KEY || process.env.RESEND_API_KEY
    const senderEmail = process.env.CONTACT_EMAIL || NICHE.outreach.senderEmail
    if (!apiKey || !senderEmail) {
        console.error('price-alerts dispatch: email credentials missing, nothing sent')
        return NextResponse.json({ error: 'Email is unavailable right now' }, { status: 500 })
    }
    const resend = new Resend(apiKey)

    let sent = 0
    let failed = 0
    for (const { alert, headline, link } of ready.slice(0, MAX_SENDS_PER_RUN)) {
        const isClinic = Boolean(alert.provider_id)
        const unsubscribeUrl = `https://${NICHE.domain}/api/price-alerts/unsubscribe?token=${alert.unsubscribe_token}`
        const result = await resend.emails.send({
            from: `${NICHE.siteName} <${senderEmail}>`,
            to: alert.email,
            subject: isClinic ? `A price was reported for ${headline}` : `${headline} prices are in`,
            html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                <h2 style="color: #3D2B1F;">${isClinic ? `A price was reported for ${headline}` : `${headline} prices are in`}</h2>
                <p>You asked us to tell you when a patient-reported ${productLabel(alert.product)} price ${
                    isClinic ? `for ${headline}` : `in ${alert.city}`
                } landed. One has. It is in the pool now.</p>
                <p>We never show one person's price on its own. Prices publish as combined ranges once enough reports land — 20 or more reports makes an Early range, 100 or more makes a full range. See where things stand: <a href="${link}">${headline}</a>.</p>
                <p>Share what you paid and the range gets closer: <a href="https://${NICHE.domain}/find-providers">add your price</a>.</p>
                <p style="color: #3D2B1F99; font-size: 13px;">You got this email because you asked for a price alert on ${NICHE.siteName}. It is a one-time alert and it has now fired, so it is off. <a href="${unsubscribeUrl}">Unsubscribe</a> stops any other alerts on this email.</p>
            </div>`,
        })
        if (result.error) {
            console.error('price-alerts dispatch: send failed for alert', alert.id, result.error)
            failed++
            continue
        }
        const { error: markError } = await supabase
            .from('price_alerts')
            .update({ status: 'notified', notified_at: new Date().toISOString() })
            .eq('id', alert.id)
        if (markError) {
            console.error('price-alerts dispatch: sent but could not mark alert', alert.id, markError.message)
        }
        sent++
    }

    return NextResponse.json({ sent, failed, ready: ready.length, activeAlerts: (alerts ?? []).length })
}
