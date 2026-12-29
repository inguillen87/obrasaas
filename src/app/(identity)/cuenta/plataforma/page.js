import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { verifyProductionSession } from '../../../../lib/verified-session.mjs';
import { sessionIdentityConfig } from '../../../../lib/production-identity-config.mjs';
import { connectWorkspace } from '../../../../lib/workspace-runtime.mjs';
import { isPlatformAdmin, platformProviders, readPlatformUsage } from '../../../api/_ai/platform-usage.mjs';
import { TRIAL_EXTENSION_DAYS, readPlatformCompanies } from '../../../api/_ai/platform-companies.mjs';
import { extendTrialAction } from './actions';
import styles from './plataforma.module.css';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Plataforma · ObraSaaS', robots: { index: false, follow: false } };
const number = value => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(value);
const money = value => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
const when = value => value ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(value)) : '—';
function Group({ title, rows, priced, total }) {
  return <section className={styles.block}><h2>{title}</h2>
    {rows.length === 0 ? <p className={styles.empty}>Sin consumo en el período.</p> : <div className={styles.scroll}><table className={styles.table}>
      <thead><tr><th>Nombre</th><th>Usos</th><th>Tokens de entrada</th><th>Tokens de salida</th>{priced && <th>Costo estimado</th>}<th>Último uso</th><th>Participación</th></tr></thead>
      <tbody>{rows.map(row => { const tokens = row.inputTokens + row.outputTokens, share = total > 0 ? Math.round(tokens * 100 / total) : 0; return <tr key={row.key}>
        <th scope="row">{row.label}</th><td>{number(row.calls)}</td><td>{number(row.inputTokens)}</td><td>{number(row.outputTokens)}</td>{priced && <td>{row.unpricedTokens > 0 && row.costUsd === 0 ? 'Sin precio' : money(row.costUsd)}</td>}<td>{when(row.lastAt)}</td>
        <td><span className={styles.bar} aria-hidden="true"><span style={{ width: share + '%' }} /></span><span className={styles.share}>{share}%</span></td></tr>; })}</tbody></table></div>}
  </section>;
}
const PLAN = { TRIAL: 'Prueba gratuita', PRO: 'Plan Pro', ENTERPRISE: 'Plan Empresa' }, STATUS = { TRIALING: 'En prueba', ACTIVE: 'Activa', PAST_DUE: 'Pago vencido', CANCELED: 'Cancelada', SUSPENDED: 'Suspendida' };
const TRIAL_MESSAGE = { ok: 'Prueba extendida. Quedó registrado en el historial de la empresa.', 'no-prueba': 'Esa empresa no está en prueba gratuita, así que no hay prueba para extender.', error: 'No se pudo extender la prueba. Volvé a intentarlo.' };
export default async function PlatformPage({ searchParams }) {
  if (!sessionIdentityConfig().configured) notFound();
  const session = await verifyProductionSession(await headers());
  // Quien no es administrador de plataforma no debe saber que esta página existe.
  if (!isPlatformAdmin(session)) notFound();
  const [usage, setup, list] = [await readPlatformUsage({ connect: connectWorkspace }), platformProviders(), await readPlatformCompanies({ connect: connectWorkspace })];
  const trialMessage = TRIAL_MESSAGE[(await searchParams)?.prueba];
  const totalTokens = usage.totals.inputTokens + usage.totals.outputTokens;
  return <section className={styles.page} data-platform-usage>
    <header className={styles.top}><div><p className={styles.eyebrow}>Sólo administración de plataforma</p><h1>Consumo de inteligencia artificial</h1><p className={styles.lead}>Últimos {usage.days} días, todas las empresas. Las empresas clientes no ven proveedores, modelos ni costos.</p></div><Link href="/cuenta" className={styles.back}>Volver a mi cuenta</Link></header>
    {!usage.available && <p className={styles.warning} role="status">No se pudo leer el consumo en este momento. Volvé a cargar la página.</p>}
    <div className={styles.cards}>
      <div className={styles.card}><span>Usos de IA</span><strong>{number(usage.totals.calls)}</strong><small>{number(usage.totals.observed)} medidos · {number(usage.totals.pending)} pendientes · {number(usage.totals.unmeasured)} sin medición</small></div>
      <div className={styles.card}><span>Tokens</span><strong>{number(totalTokens)}</strong><small>{number(usage.totals.inputTokens)} de entrada · {number(usage.totals.outputTokens)} de salida</small></div>
      <div className={styles.card}><span>Audio transcripto</span><strong>{number(usage.totals.audioSeconds)} s</strong><small>Segundos informados por el proveedor</small></div>
      <div className={styles.card}><span>Costo estimado</span><strong>{usage.priced ? money(usage.totals.costUsd) : 'Sin tabla de precios'}</strong><small>{usage.priced ? (usage.totals.unpricedTokens > 0 ? number(usage.totals.unpricedTokens) + ' tokens sin precio cargado' : 'Según la tabla de precios cargada') : 'El gasto real está en la consola de cada proveedor'}</small></div>
    </div>
    <section className={styles.block} id="empresas" data-platform-companies><h2>Empresas</h2>
      {trialMessage && <p className={styles.warning} role="status">{trialMessage}</p>}
      {!list.available ? <p className={styles.empty}>No se pudo leer la lista de empresas en este momento.</p> : list.companies.length === 0 ? <p className={styles.empty}>Todavía no hay empresas.</p> : <div className={styles.scroll}><table className={styles.table}>
        <thead><tr><th>Empresa</th><th>Plan</th><th>Estado</th><th>Vence la prueba</th><th>Obras</th><th>Personas</th><th>Extender la prueba</th></tr></thead>
        <tbody>{list.companies.map(company => <tr key={company.id}><th scope="row">{company.name}</th><td>{PLAN[company.plan] || '—'}</td><td>{company.expired && company.trial ? 'Prueba vencida' : STATUS[company.status] || '—'}</td><td>{company.plan === 'TRIAL' ? when(company.trialEndsAt) : '—'}</td><td>{number(company.projects)}</td><td>{number(company.members)}</td>
          <td>{company.trial ? <form action={extendTrialAction} className={styles.extend}><input type="hidden" name="empresa" value={company.id} /><label className={styles.hidden} htmlFor={'dias-' + company.id}>Días a sumar a {company.name}</label><select id={'dias-' + company.id} name="dias" defaultValue="30">{TRIAL_EXTENSION_DAYS.map(days => <option key={days} value={days}>{days} días</option>)}</select><button type="submit">Extender</button></form> : '—'}</td></tr>)}</tbody></table></div>}
      <p className={styles.note}>Extender suma días desde el vencimiento vigente, o desde hoy si ya venció, hasta un año hacia adelante. No activa un plan pago ni registra un cobro.</p>
    </section>
    <Group title="Por proveedor" rows={usage.byProvider} priced={usage.priced} total={totalTokens} />
    <Group title="Por función" rows={usage.byStage} priced={usage.priced} total={totalTokens} />
    <Group title="Por empresa" rows={usage.byOrganization} priced={usage.priced} total={totalTokens} />
    <section className={styles.block}><h2>Detalle</h2>
      {usage.detail.length === 0 ? <p className={styles.empty}>Sin consumo en el período.</p> : <div className={styles.scroll}><table className={styles.table}>
        <thead><tr><th>Empresa</th><th>Función</th><th>Proveedor</th><th>Modelo</th><th>Estado</th><th>Usos</th><th>Entrada</th><th>Salida</th></tr></thead>
        <tbody>{usage.detail.map((row, index) => <tr key={index}><th scope="row">{row.organization}</th><td>{row.stageLabel}</td><td>{row.provider}</td><td><code>{row.model || '—'}</code></td><td>{row.state === 'OBSERVED' ? 'Medido' : row.state === 'UNMEASURED' ? 'Sin medición' : 'Pendiente'}</td><td>{number(row.calls)}</td><td>{number(row.inputTokens)}</td><td>{number(row.outputTokens)}</td></tr>)}</tbody></table></div>}
    </section>
    <section className={styles.block}><h2>Proveedores y claves</h2>
      <ul className={styles.providers}>{setup.providers.map(provider => <li key={provider.id} data-configured={provider.configured ? 'yes' : 'no'}><strong>{provider.label}</strong><span>{provider.configured ? 'Clave cargada' : 'Sin clave'}</span></li>)}</ul>
      <h3>Qué proveedor atiende cada función</h3>
      <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Función</th><th>Orden de uso (el primero disponible responde)</th></tr></thead>
        <tbody>{setup.routes.map(route => <tr key={route.task}><th scope="row">{route.label}</th><td>{route.chain.map((step, index) => <span key={index} className={styles.step} data-configured={step.configured ? 'yes' : 'no'}>{index + 1}. {step.provider} <code>{step.model}</code>{step.configured ? '' : ' (sin clave)'}</span>)}</td></tr>)}</tbody></table></div>
      <p className={styles.note}>Los cronogramas, la lectura del documento de identidad y los medios de obra usan su propio circuito y figuran arriba por modelo.</p>
    </section>
  </section>;
}
