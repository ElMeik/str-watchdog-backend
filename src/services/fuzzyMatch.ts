import type { SmoobuApartment } from '../lib/smoobu'
import type { ExtractedListing } from './addressExtraction'

export interface MatchResult {
  confidence: 'high' | 'medium' | 'low' | 'none'
  smoobuName: string
  portalName: string
  smoobuAddress: string
  portalAddress: string | null
  recommendation: 'accept' | 'warn' | 'reject'
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\bstr\.?\b/g, 'strasse')
    .replace(/\bpl\.?\b/g, 'platz')
    .replace(/\bweg\b/g, 'weg')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenSet(s: string): Set<string> {
  return new Set(normalize(s).split(' ').filter(t => t.length >= 2))
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0
  let intersection = 0
  for (const t of a) if (b.has(t)) intersection++
  return intersection / (a.size + b.size - intersection)
}

function extractZip(s: string): string | null {
  return s.match(/\b(\d{5})\b/)?.[1] ?? null
}

// City from text after a German PLZ: "01796 Pirna" → "pirna"
function extractCityAfterZip(s: string): string {
  const m = s.match(/\d{5}\s+([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß\s-]+)/)
  return normalize(m?.[1]?.split(',')[0] ?? '')
}

function buildSmoobuAddress(apartment: SmoobuApartment): string {
  return [apartment.address?.street, apartment.address?.zip, apartment.address?.city]
    .filter(Boolean)
    .join(', ')
}

export function calculateMatch(
  apartment: SmoobuApartment,
  portal: ExtractedListing,
): MatchResult {
  const smoobuAddr = buildSmoobuAddress(apartment)
  const portalAddrFull = portal.address ?? ''

  // ZIP
  const smoobuZip = apartment.address?.zip ?? extractZip(smoobuAddr)
  const portalZip = portal.zip ?? extractZip(portalAddrFull)
  const zipMatch = !!(smoobuZip && portalZip && smoobuZip === portalZip)

  // City — normalize both, check containment
  const smoobuCity = normalize(apartment.address?.city ?? extractCityAfterZip(smoobuAddr))
  const portalCity = normalize(
    portal.city ?? extractCityAfterZip(portalAddrFull) ?? extractCityAfterZip(portalAddrFull),
  )
  const cityMatch =
    smoobuCity.length >= 3 &&
    portalCity.length >= 3 &&
    (portalCity.includes(smoobuCity) || smoobuCity.includes(portalCity))

  // Street — token Jaccard similarity
  const smoobuStreetTokens = tokenSet(apartment.address?.street ?? smoobuAddr)
  const portalStreetTokens = tokenSet(portal.street ?? portalAddrFull)
  const streetSim =
    smoobuStreetTokens.size > 0 ? jaccard(smoobuStreetTokens, portalStreetTokens) : 0

  let confidence: MatchResult['confidence']
  let recommendation: MatchResult['recommendation']

  if (zipMatch && streetSim >= 0.4) {
    // ZIP + matching street tokens → high confidence
    confidence = 'high'
    recommendation = 'accept'
  } else if (zipMatch || (cityMatch && streetSim >= 0.25)) {
    // ZIP alone, or city + some street overlap → medium
    confidence = 'medium'
    recommendation = 'warn'
  } else if (cityMatch) {
    // City only → low
    confidence = 'low'
    recommendation = 'warn'
  } else {
    confidence = 'none'
    recommendation = 'reject'
  }

  return {
    confidence,
    smoobuName: apartment.name,
    portalName: portal.name ?? '',
    smoobuAddress: smoobuAddr,
    portalAddress: portal.address,
    recommendation,
  }
}
