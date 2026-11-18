import { NextRequest, NextResponse } from 'next/server'
import { getProvidersWithSearch } from '@/lib/actions/providers'

// Bulk-pull cap (Nov 18, 2026): one call never returns more than 100
// records. Before this cap, ?limit=2000 pulled all 988 providers
// (1.4 MB) in a single unauthenticated call.
const MAX_LIMIT = 100

export async function GET(request: NextRequest) {
    const searchParams = request.nextUrl.searchParams
    const query = searchParams.get('query') || ''
    const city = searchParams.get('city') || undefined
    const requested = parseInt(searchParams.get('limit') || '10')
    const limit = Number.isFinite(requested)
        ? Math.min(Math.max(requested, 1), MAX_LIMIT)
        : 10

    try {
        const providers = await getProvidersWithSearch({ query, city, limit })
        return NextResponse.json({ providers: providers.slice(0, limit) })
    } catch (error) {
        console.error('API Error searching providers:', error)
        return NextResponse.json({ error: 'Search failed', providers: [] }, { status: 500 })
    }
}
