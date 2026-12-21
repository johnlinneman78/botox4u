import { NICHE } from '@/config/niche'
import { createPublicClient } from '@/lib/supabase/public'

export async function GET() {
    const supabase = createPublicClient()

    if (!supabase) {
        // Fail loudly: an empty sitemap tells Google there are no provider pages
        return new Response('Sitemap unavailable: Supabase config missing', { status: 503 })
    }

    const baseUrl = NICHE.baseUrl

    // Note: the providers table has no updated_at column (selecting it
    // made this query fail), so lastmod uses the most recent enrichment
    // or creation date.
    // Supabase/PostgREST returns at most 1,000 rows per request, which
    // silently capped this sitemap at exactly 1,000 URLs while the site
    // has ~1,050 providers. Page through all rows in slug order until a
    // short page comes back, so every provider is listed.
    //
    // No google_place_id filter: real listings added by hand (MarSha
    // MedSpa, Garner NC and Medrein, Southlake TX, both Dec 2026) have
    // no Google place ID, and the old filter kept them out of the
    // sitemap even after the row cap was lifted. Every row in the
    // providers table has a live /provider/<slug> page, so all of
    // them are listed here.
    const providers: any[] = []
    const pageSize = 1000
    for (let from = 0; ; from += pageSize) {
        const { data: page, error } = await supabase
            .from('providers')
            .select('slug, created_at, enriched_at, npi_verified_at')
            .order('slug', { ascending: true })
            .range(from, from + pageSize - 1)

        if (error) {
            console.error('Sitemap providers error:', error.message)
            // 503 keeps Google on the last good copy instead of reading "no pages"
            return new Response('Sitemap temporarily unavailable', {
                status: 503,
                headers: { 'Retry-After': '3600' },
            })
        }

        providers.push(...(page || []))
        if (!page || page.length < pageSize) break
    }

    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    ${providers.map((p) => `
    <url>
        <loc>${baseUrl}/provider/${p.slug}</loc>
        <lastmod>${new Date(p.npi_verified_at || p.enriched_at || p.created_at || Date.now()).toISOString().split('T')[0]}</lastmod>
        <changefreq>weekly</changefreq>
        <priority>0.7</priority>
    </url>`).join('')}
</urlset>`

    return new Response(sitemap, {
        headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=59',
        },
    })
}
