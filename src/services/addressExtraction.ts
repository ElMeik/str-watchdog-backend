import { Platform } from '@prisma/client'

export interface ExtractedListing {
  name: string | null
  address: string | null
  city: string | null
  zip: string | null
  street: string | null
}

const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
}

async function fetchHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: FETCH_HEADERS,
      signal: AbortSignal.timeout(10_000),
      redirect: 'follow',
    })
    if (!res.ok) return null
    return res.text()
  } catch {
    return null
  }
}

function parseJsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = []
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m
  while ((m = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1])
      if (Array.isArray(parsed)) blocks.push(...parsed)
      else blocks.push(parsed)
    } catch {
      // malformed JSON-LD — skip
    }
  }
  return blocks
}

const LODGING_TYPES = new Set([
  'LodgingBusiness',
  'Hotel',
  'Motel',
  'BedAndBreakfast',
  'Hostel',
  'VacationRental',
  'Apartment',
  'Resort',
])

function extractFromJsonLd(blocks: unknown[]): Partial<ExtractedListing> {
  for (const block of blocks) {
    const b = block as Record<string, unknown>
    const type = b['@type']
    if (typeof type !== 'string' || !LODGING_TYPES.has(type)) continue

    const name = typeof b.name === 'string' ? b.name : null
    const addr = b.address as Record<string, string> | undefined | null

    if (addr && typeof addr === 'object') {
      const street = addr.streetAddress ?? null
      const city = addr.addressLocality ?? null
      const zip = addr.postalCode ?? null
      return {
        name,
        street,
        city,
        zip,
        address: [street, zip, city].filter(Boolean).join(', ') || null,
      }
    }

    if (name) return { name }
  }
  return {}
}

function extractOgTitle(html: string): string | null {
  const m =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)
  return m?.[1]?.trim() ?? null
}

// Airbnb embeds server-side props in a <script id="__NEXT_DATA__"> tag
function extractAirbnbNextData(html: string): Partial<ExtractedListing> | null {
  const m = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/)
  if (!m) return null
  try {
    const nd = JSON.parse(m[1]) as Record<string, unknown>
    const pp = (nd.props as Record<string, unknown>)?.pageProps as
      | Record<string, unknown>
      | undefined
    const listing =
      (pp?.listing as Record<string, unknown> | undefined) ??
      ((pp?.listingData as Record<string, unknown> | undefined)
        ?.listing as Record<string, unknown> | undefined) ??
      null

    if (!listing) return null

    const name = typeof listing.name === 'string' ? listing.name : null
    // Airbnb rarely exposes full street address in __NEXT_DATA__ but may have city
    const location =
      (listing.location as Record<string, unknown> | undefined)?.city ??
      (listing.pdpContextualPictures as unknown[] | undefined)?.[0]
    const city = typeof location === 'string' ? location : null

    return { name, city, address: null, zip: null, street: null }
  } catch {
    return null
  }
}

export async function extractListingInfo(
  url: string,
  platform: Platform,
): Promise<ExtractedListing | null> {
  const html = await fetchHtml(url)
  if (!html) return null

  const blocks = parseJsonLdBlocks(html)
  const fromLd = extractFromJsonLd(blocks)
  const ogTitle = extractOgTitle(html)

  // JSON-LD with address is the best source — use if we have city/zip/street
  if (fromLd.city ?? fromLd.zip ?? fromLd.street) {
    return {
      name: fromLd.name ?? ogTitle ?? null,
      address: fromLd.address ?? null,
      city: fromLd.city ?? null,
      zip: fromLd.zip ?? null,
      street: fromLd.street ?? null,
    }
  }

  // Airbnb-specific: __NEXT_DATA__
  if (platform === 'airbnb') {
    const nd = extractAirbnbNextData(html)
    if (nd) {
      return {
        name: nd.name ?? fromLd.name ?? ogTitle ?? null,
        address: nd.address ?? null,
        city: nd.city ?? null,
        zip: null,
        street: null,
      }
    }
  }

  // Minimal fallback: name only (still enables name-based sanity check)
  const name = fromLd.name ?? ogTitle
  if (name) {
    return { name, address: null, city: null, zip: null, street: null }
  }

  return null
}
