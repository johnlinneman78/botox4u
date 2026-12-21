import { NICHE } from '@/config/niche'

export async function GET(request: Request) {
    const baseUrl = NICHE.baseUrl
    const lastMod = new Date().toISOString().split('T')[0]

    // City pages also render on demand for cities that have providers
    // but are not in the pre-built NICHE.cities list. Those live pages
    // (Southlake, TX and Garner, NC, added Dec 2026) belong in the
    // sitemap too, or they have no sitemap discovery path.
    const onDemandCities = [
        { name: 'Southlake', state: 'TX' },
        { name: 'Garner', state: 'NC' },
    ]
    const allCities = [...NICHE.cities]
    for (const extra of onDemandCities) {
        const exists = allCities.some(
            (c) => c.name.toLowerCase() === extra.name.toLowerCase() && c.state.toLowerCase() === extra.state.toLowerCase()
        )
        if (!exists) allCities.push(extra as any)
    }

    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    ${allCities.map((c) => {
        const citySlug = c.name.toLowerCase().replace(/\s+/g, '-');
        const stateCode = c.state.toLowerCase();
        return `
    <url>
        <loc>${baseUrl}/${NICHE.baseSlug}/${stateCode}/${citySlug}</loc>
        <lastmod>${lastMod}</lastmod>
        <changefreq>daily</changefreq>
        <priority>0.9</priority>
    </url>`;
    }).join('')}
</urlset>`

    return new Response(sitemap, {
        headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=59',
        },
    })
}
