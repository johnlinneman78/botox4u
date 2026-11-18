import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Webhook } from 'svix';

const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Resend signs its webhooks with Svix. The signing secret comes from the
// Resend dashboard (Webhooks → signing secret) and must be set in Vercel
// as RESEND_WEBHOOK_SECRET. Fail closed: without a configured secret, or
// with missing/bad Svix headers, the POST is rejected before anything is
// read or written — a forged bounce/complaint must never be able to mark
// providers unsubscribed.
export async function POST(req: NextRequest) {
    const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!secret) {
        console.error('resend webhook: RESEND_WEBHOOK_SECRET is not configured, rejecting webhook');
        return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 401 });
    }

    const svixId = req.headers.get('svix-id');
    const svixTimestamp = req.headers.get('svix-timestamp');
    const svixSignature = req.headers.get('svix-signature');
    if (!svixId || !svixTimestamp || !svixSignature) {
        console.warn('resend webhook: missing Svix signature headers, rejecting');
        return NextResponse.json({ error: 'Missing signature headers' }, { status: 401 });
    }

    // Verify against the RAW body — parsing JSON first would change it.
    // NOTE (svix 2.x): verify() returns undefined on success and THROWS
    // WebhookVerificationError on a bad signature or stale timestamp, so
    // the payload is parsed separately only after verification passes.
    const rawBody = await req.text();
    try {
        const wh = new Webhook(secret);
        wh.verify(rawBody, {
            'svix-id': svixId,
            'svix-timestamp': svixTimestamp,
            'svix-signature': svixSignature,
        });
    } catch {
        console.warn('resend webhook: Svix signature verification failed, rejecting');
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const { type, data } = payload;

    console.log(`Webhook received: ${type}`);

    if (type === 'email.delivered' || type === 'email.opened') {
        console.log(`✅ Email ${type} for ${data.to?.[0] || 'unknown'}`);
        // Optional: Update last_engaged_at or similar in DB later
    }

    // Resend webhook types: email.bounced, email.complained, etc.
    if (type === 'email.bounced' || type === 'email.complained') {
        const email = data.to?.[0];
        if (!email) return NextResponse.json({ received: true });

        // Extract domain from email to be safe
        const domain = email.split('@')[1];

        console.log(`🚫 Unsubscribing domain: ${domain} due to ${type} for ${email}`);

        // Update all providers with this domain or this specific email
        const { error } = await supabase
            .from('providers')
            .update({ outreach_status: 'unsubscribed' })
            .or(`website.ilike.%${domain}%,enriched_attrs->>email.eq.${email}`);

        if (error) {
            console.error('Error updating unsubscribe status:', error);
            return NextResponse.json({ error: error.message }, { status: 500 });
        }
    }

    return NextResponse.json({ received: true });
}
