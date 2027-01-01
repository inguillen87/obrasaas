import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { verifyProductionSession } from '../../../../lib/verified-session.mjs';
import { sessionIdentityConfig } from '../../../../lib/production-identity-config.mjs';
import { connectWorkspace } from '../../../../lib/workspace-runtime.mjs';
import { isPlatformAdmin, platformProviders, readPlatformUsage } from '../../../api/_ai/platform-usage.mjs';
import { TRIAL_EXTENSION_DAYS, readPlatformCompanies } from '../../../api/_ai/platform-companies.mjs';
import { PlatformPanel } from './plataforma-panel';
import { platformCompanyRows } from './plataforma-view.mjs';
import styles from './plataforma.module.css';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Plataforma · ObraSaaS', robots: { index: false, follow: false } };
// Las fechas se escriben acá, en hora argentina: el navegador recibe el texto ya armado.
const format = (value, options) => value ? new Intl.DateTimeFormat('es-AR', { ...options, timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(value)) : '—';
const day = value => format(value, { day: 'numeric', month: 'short', year: 'numeric' }), moment = value => format(value, { dateStyle: 'short', timeStyle: 'short' });
const TRIAL_MESSAGE = { ok: 'Prueba extendida. Quedó registrado en el historial de la empresa.', 'no-prueba': 'Esa empresa no está en prueba gratuita, así que no hay prueba para extender.', error: 'No se pudo extender la prueba. Volvé a intentarlo.' };
export default async function PlatformPage({ searchParams }) {
  if (!sessionIdentityConfig().configured) notFound();
  const session = await verifyProductionSession(await headers());
  // Quien no es administrador de plataforma no debe saber que esta página existe.
  if (!isPlatformAdmin(session)) notFound();
  const [usage, setup, list] = [await readPlatformUsage({ connect: connectWorkspace }), platformProviders(), await readPlatformCompanies({ connect: connectWorkspace })];
  const outcome = (await searchParams)?.prueba, trialMessage = Object.hasOwn(TRIAL_MESSAGE, outcome ?? '') ? TRIAL_MESSAGE[outcome] : null;
  const dated = rows => rows.map(row => ({ ...row, lastText: moment(row.lastAt) }));
  const companies = platformCompanyRows(list.companies, new Date().getTime()).map(company => ({ ...company, trialEndsText: day(company.trialEndsAt) }));
  return <section className={styles.page} data-platform-usage>
    <header className={styles.top}><div><p className={styles.eyebrow}>Sólo administración de plataforma</p><h1>Centro de control</h1></div><p className={styles.lead}>Las empresas clientes no ven proveedores, modelos ni costos.</p><Link href="/cuenta" className={styles.back}>Volver a mi cuenta</Link></header>
    {trialMessage && <p className={styles.warning} data-outcome={outcome} id="empresas" role="status">{trialMessage}</p>}
    {!usage.available && <p className={styles.warning} role="status">No se pudo leer el consumo en este momento. Volvé a cargar la página.</p>}
    <PlatformPanel usage={{ ...usage, byProvider: dated(usage.byProvider), byStage: dated(usage.byStage), byOrganization: dated(usage.byOrganization) }} setup={setup} companies={companies} companiesAvailable={list.available} truncated={list.truncated} days={[...TRIAL_EXTENSION_DAYS]} />
  </section>;
}
