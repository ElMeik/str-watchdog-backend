import { Platform } from '@prisma/client'
import type { SmoobuApartment } from '../lib/smoobu'
import { extractListingInfo } from './addressExtraction'
import { calculateMatch, type MatchResult } from './fuzzyMatch'
import { config } from '../config'

export type { MatchResult }

const BOOKING_PATTERN = /^https:\/\/(www\.)?booking\.com\/(hotel|accommodation)\/.+/i
const AIRBNB_PATTERN = /^https:\/\/(www\.)?airbnb\.de\/rooms\/\d+/i

export function normalizeAirbnbUrl(url: string): string {
  return url.replace(
    /airbnb\.(com|co\.uk|at|ch|fr|it|es|nl|be|pl|com\.au|com\.br)/gi,
    'airbnb.de',
  )
}

export function validateUrlFormat(url: string, platform: Platform): boolean {
  if (platform === 'booking') return BOOKING_PATTERN.test(url)
  if (platform === 'airbnb') {
    const normalized = normalizeAirbnbUrl(url)
    return AIRBNB_PATTERN.test(normalized)
  }
  return false
}

export function extractListingId(url: string, platform: Platform): string | null {
  if (platform === 'airbnb') {
    const match = url.match(/\/rooms\/(\d+)/)
    return match?.[1] ?? null
  }
  if (platform === 'booking') {
    const match = url.match(/\/hotel\/[a-z]{2}\/([^.]+)/)
    return match?.[1] ?? null
  }
  return null
}

export async function checkUrlReachable(url: string): Promise<boolean> {
  try {
    // Try HEAD first
    let response = await fetch(url, {
      method: 'HEAD',
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; STRWatchdog/1.0)' },
      redirect: 'follow',
    })

    // Booking.com often returns 403 on HEAD — fall back to GET
    if (response.status === 403 || response.status === 405) {
      response = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        redirect: 'follow',
      })
    }

    return response.status < 400
  } catch {
    return false
  }
}

export interface Level1Result {
  ok: boolean
  normalizedUrl: string
  listingId: string | null
  message?: string
}

export async function validateLevel1(url: string, platform: Platform): Promise<Level1Result> {
  const normalizedUrl = platform === 'airbnb' ? normalizeAirbnbUrl(url) : url

  if (!config.SKIP_SMOOBU_VALIDATION && !validateUrlFormat(normalizedUrl, platform)) {
    const expected =
      platform === 'booking'
        ? 'https://www.booking.com/hotel/...'
        : 'https://www.airbnb.de/rooms/...'
    return {
      ok: false,
      normalizedUrl,
      listingId: null,
      message: `Diese URL hat nicht das erwartete Format für ${platform === 'booking' ? 'Booking.com' : 'Airbnb'} (erwartet: ${expected})`,
    }
  }

  const listingId = extractListingId(normalizedUrl, platform)

  const reachable = config.SKIP_SMOOBU_VALIDATION ? true : await checkUrlReachable(normalizedUrl)
  if (!reachable) {
    return {
      ok: false,
      normalizedUrl,
      listingId,
      message: 'Das Listing konnte nicht gefunden werden. Bitte prüfen Sie die URL.',
    }
  }

  return { ok: true, normalizedUrl, listingId }
}

// ─── Level 2: address-based fuzzy match ──────────────────────

export interface Level2Result {
  status: 'ok' | 'warn' | 'error'
  matchResult: MatchResult | null
  requiresConfirmation: boolean
  message: string
}

export async function validateLevel2(
  url: string,
  platform: Platform,
  apartment: SmoobuApartment,
): Promise<Level2Result> {
  let info
  try {
    info = await extractListingInfo(url, platform)
  } catch {
    info = null
  }

  if (!info) {
    return {
      status: 'warn',
      matchResult: null,
      requiresConfirmation: true,
      message:
        'Das Listing konnte nicht automatisch verifiziert werden. Bitte bestätigen Sie manuell, dass die URL zu Ihrem Objekt gehört.',
    }
  }

  const matchResult = calculateMatch(apartment, info)

  if (matchResult.recommendation === 'accept') {
    return {
      status: 'ok',
      matchResult,
      requiresConfirmation: false,
      message: 'Das Listing wurde erfolgreich verifiziert – Adresse stimmt mit Ihrem Smoobu-Objekt überein.',
    }
  }

  if (matchResult.recommendation === 'warn') {
    return {
      status: 'warn',
      matchResult,
      requiresConfirmation: true,
      message:
        'Die Adresse stimmt nicht vollständig überein. Bitte bestätigen Sie, dass es sich um Ihr Objekt handelt.',
    }
  }

  // reject
  return {
    status: 'error',
    matchResult,
    requiresConfirmation: false,
    message:
      'Das Listing unter dieser URL scheint nicht mit Ihrem Smoobu-Objekt übereinzustimmen. Bitte prüfen Sie die URL.',
  }
}
