import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

// One-click unsubscribe for "I need a price" alerts. The link in every
// alert email carries the row's unsubscribe_token (a random UUID, in
// the migration) — no login, no email entry, nothing to guess: the
// token is the credential. Sets status='unsubscribed' so the dispatch
// never mails that alert again, and answers with a plain confirmation
// page either way (a used or unknown token gets the same honest page).

function page(message: string) {
    return new NextResponse(
        `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Price alerts</title></head>` +
            `<body style="font-family: sans-serif; max-width: 560px; margin: 40px auto; padding: 20px; color: #3D2B1F;">` +
            `<p style="font-size: 18px; line-height: 1.6;">${message}</p></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    )
}

export async function GET(req: Request) {
    const token = new URL(req.url).searchParams.get('token')?.trim()
    if (!token || !/^[0-9a-f-]{36}$/i.test(token)) {
        return page('That unsubscribe link is not complete. Open the link from your alert email and it will work in one click.')
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceKey) {
        console.error('price-alerts unsubscribe: Supabase service credentials missing')
        return page('Unsubscribe is unavailable right now. Please try the link again later.')
    }
    const supabase = createClient(supabaseUrl, serviceKey)

    const { data, error } = await supabase
        .from('price_alerts')
        .update({ status: 'unsubscribed' })
        .eq('unsubscribe_token', token)
        .neq('status', 'unsubscribed')
        .select('id')
    if (error) {
        console.error('price-alerts unsubscribe: update failed', error.message)
        return page('Unsubscribe is unavailable right now. Please try the link again later.')
    }
    if (!data || data.length === 0) {
        return page('This alert is already off. You will not get price alert emails from us.')
    }
    return page('Done. Your price alert is off, and you will not get that alert email.')
}
