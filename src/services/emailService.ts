import { Resend } from 'resend'
import { config } from '../config'
import { CheckResult, Customer } from '@prisma/client'

const resend = config.RESEND_API_KEY ? new Resend(config.RESEND_API_KEY) : null

const FROM_ADDRESS = 'STR Watchdog <alerts@strwatchdog.de>'

export async function sendPasswordResetEmail(
  customer: Pick<Customer, 'id' | 'email' | 'checkTimeUtc'>,
  resetUrl: string,
): Promise<void> {
  if (!resend) {
    console.warn('[EMAIL] Resend not configured, skipping password reset email')
    return
  }

  const subject = 'STR Watchdog: Passwort zurücksetzen'

  const html = `
<h2>Passwort zurücksetzen</h2>
<p>Für Ihr STR-Watchdog-Konto wurde ein Passwort-Reset angefordert.</p>
<p><a href="${resetUrl}">Passwort jetzt zurücksetzen</a></p>
<p>Wenn Sie diese E-Mail nicht angefordert haben, können Sie sie ignorieren.</p>
<hr>
<small>STR Watchdog | <a href="${config.APP_URL}/impressum">Impressum</a> | <a href="${config.APP_URL}/datenschutz">Datenschutz</a></small>
`

  await resend.emails.send({ from: FROM_ADDRESS, to: customer.email, subject, html })
}

export async function sendGapAlert(
  customer: Customer,
  runId: string,
  gaps: CheckResult[],
): Promise<void> {
  if (!resend) {
    console.warn('[EMAIL] Resend not configured, skipping gap alert')
    return
  }

  const to = customer.alertEmail ?? customer.email
  const subject = `⚠️ STR Watchdog: ${gaps.length} Verfügbarkeitslücke${gaps.length > 1 ? 'n' : ''} entdeckt`

  const gapRows = gaps
    .map(g => {
      const date = new Date(g.checkDate).toLocaleDateString('de-DE')
      return `<tr><td>${date}</td><td>${g.platformStatus}</td><td>${g.smoobuStatus}</td></tr>`
    })
    .join('')

  const html = `
<h2>Verfügbarkeitslücken entdeckt</h2>
<p>STR Watchdog hat bei der heutigen Prüfung <strong>${gaps.length} kritische Abweichung${gaps.length > 1 ? 'en' : ''}</strong> gefunden.</p>
<p>Das bedeutet: Ihr Objekt ist in Smoobu als verfügbar markiert, aber auf dem Buchungsportal <strong>nicht buchbar oder nicht sichtbar</strong>.</p>

<table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse">
  <thead>
    <tr><th>Datum</th><th>Portal-Status</th><th>Smoobu-Status</th></tr>
  </thead>
  <tbody>${gapRows}</tbody>
</table>

<p>Bitte prüfen Sie Ihr Portal-Konto und beheben Sie die Ursache.</p>
<p><a href="${config.APP_URL}/dashboard">Dashboard öffnen</a></p>
<hr>
<small>STR Watchdog | <a href="${config.APP_URL}/impressum">Impressum</a> | <a href="${config.APP_URL}/datenschutz">Datenschutz</a></small>
`

  await resend.emails.send({ from: FROM_ADDRESS, to, subject, html })
}

export async function sendMappingNotification(
  customer: Customer,
  runId: string,
  mappings: CheckResult[],
): Promise<void> {
  if (!resend) {
    console.warn('[EMAIL] Resend not configured, skipping mapping notification')
    return
  }

  const to = customer.alertEmail ?? customer.email
  const subject = `STR Watchdog: Wöchentliche Zusammenfassung – ${mappings.length} Statushinweis${mappings.length > 1 ? 'e' : ''}`

  const rows = mappings
    .map(m => {
      const date = new Date(m.checkDate).toLocaleDateString('de-DE')
      return `<tr><td>${date}</td><td>${m.platformStatus}</td><td>${m.notes ?? ''}</td></tr>`
    })
    .join('')

  const html = `
<h2>Statushinweise aus dem letzten Check</h2>
<p>Diese Abweichungen sind weniger kritisch (kein direkter Einnahmeverlust), können aber auf Synchronisierungsprobleme hinweisen.</p>

<table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse">
  <thead>
    <tr><th>Datum</th><th>Portal-Status</th><th>Hinweis</th></tr>
  </thead>
  <tbody>${rows}</tbody>
</table>

<p><a href="${config.APP_URL}/dashboard">Dashboard öffnen</a></p>
<hr>
<small>STR Watchdog | <a href="${config.APP_URL}/impressum">Impressum</a> | <a href="${config.APP_URL}/datenschutz">Datenschutz</a></small>
`

  await resend.emails.send({ from: FROM_ADDRESS, to, subject, html })
}

export async function sendOnboardingConfirmation(customer: Customer): Promise<void> {
  if (!resend) return

  const to = customer.email
  const subject = 'STR Watchdog: Ihr Konto ist eingerichtet'

  const html = `
<h2>Willkommen bei STR Watchdog!</h2>
<p>Ihr Konto wurde erfolgreich eingerichtet. Ab sofort wird täglich um ${customer.checkTimeUtc} Uhr (UTC) automatisch geprüft, ob Ihre Objekte auf den Buchungsportalen sichtbar und buchbar sind.</p>
<p><a href="${config.APP_URL}/dashboard">Zum Dashboard</a></p>
<hr>
<small>STR Watchdog | <a href="${config.APP_URL}/impressum">Impressum</a> | <a href="${config.APP_URL}/datenschutz">Datenschutz</a></small>
`

  await resend.emails.send({ from: FROM_ADDRESS, to, subject, html })
}
