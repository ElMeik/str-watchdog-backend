const SMOOBU_BASE = 'https://login.smoobu.com'

export interface SmoobuApartment {
  id: number
  name: string
  address?: {
    street?: string
    zip?: string
    city?: string
    country?: string
  }
}

export interface SmoobuMe {
  id: number
  email: string
  firstName?: string
  lastName?: string
}

async function smoobuFetch<T>(path: string, apiKey: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${SMOOBU_BASE}${path}`, {
    ...options,
    headers: {
      'Api-Key': apiKey,
      'Cache-Control': 'no-cache',
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  })

  if (!res.ok) {
    throw new Error(`Smoobu API error: ${res.status} ${res.statusText}`)
  }

  return res.json() as Promise<T>
}

export async function smoobuGetMe(apiKey: string): Promise<SmoobuMe> {
  return smoobuFetch<SmoobuMe>('/api/me', apiKey)
}

export async function smoobuGetApartments(apiKey: string): Promise<SmoobuApartment[]> {
  const data = await smoobuFetch<{ apartments: SmoobuApartment[] }>('/api/apartments', apiKey)
  return data.apartments ?? []
}

export async function smoobuCheckAvailability(
  apiKey: string,
  customerId: number,
  apartmentId: number,
  arrivalDate: string,
  departureDate: string,
): Promise<boolean> {
  const data = await smoobuFetch<{ availableApartments: number[] }>(
    '/booking/checkApartmentAvailability',
    apiKey,
    {
      method: 'POST',
      body: JSON.stringify({
        arrivalDate,
        departureDate,
        customerId,
        apartments: [apartmentId],
      }),
    },
  )
  return (data.availableApartments ?? []).includes(apartmentId)
}
