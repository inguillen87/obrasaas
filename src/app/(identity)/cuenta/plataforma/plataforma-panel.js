'use client';
import { useRef, useState } from 'react';
import { Building2, Clock3, TriangleAlert, CircleCheck, Sparkles, Search, ArrowRight, KeyRound } from 'lucide-react';
import { extendTrialAction } from './actions';
import { TRIAL_SOON_DAYS, platformCompanyCounts, selectPlatformCompanies, usageShares } from './plataforma-view.mjs';
import styles from './plataforma.module.css';
const number = value => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(value);
const money = value => 'US$ ' + new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
const PLAN = { TRIAL: 'Prueba gratuita', PRO: 'Plan Pro', ENTERPRISE: 'Plan Empresa' }, STATUS = { TRIALING: 'En prueba', ACTIVE: 'Activa', PAST_DUE: 'Pago vencido', CANCELED: 'Cancelada', SUSPENDED: 'Suspendida' };
const TABS = [['companies', 'Empresas'], ['usage', 'Consumo de IA'], ['providers', 'Proveedores y claves']];
const FILTERS = [['all', 'Todas'], ['trial', 'En prueba'], ['soon', 'Vencen pronto'], ['expired', 'Vencidas'], ['active', 'Con plan activo']];
const COLORS = ['#f0ab4c', '#4fa8d8', '#45bd90', '#b58be6', '#e67f86', '#8ba0b8'];

function trialText(company) {
  if (company.tone === 'expired') return company.trialEndsText === '—' ? 'Prueba sin vencimiento registrado' : 'Venció el ' + company.trialEndsText;
  if (company.daysLeft === null) return STATUS[company.status] || '—';
  return company.daysLeft === 1 ? 'Queda 1 día' : 'Quedan ' + number(company.daysLeft) + ' días';
}

function Companies({ rows, available, truncated, days, filter, setFilter }) {
  const q = useState(''), query = q[0], setQuery = q[1];
  const counts = platformCompanyCounts(rows), visible = selectPlatformCompanies(rows, { query, filter });
  if (!available) return <p className={styles.empty}>No se pudo leer la lista de empresas en este momento.</p>;
  return <>
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={17} aria-hidden="true" /><span className={styles.hidden}>Buscar empresa</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar empresa" maxLength={80} autoComplete="off" /></label>
      <div className={styles.chips} role="group" aria-label="Filtrar empresas">{FILTERS.map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}<b>{counts[key]}</b></button>)}</div>
    </div>
    <p className={styles.hidden} role="status">{visible.length === 1 ? '1 empresa' : visible.length + ' empresas'}</p>
    {visible.length === 0 ? <p className={styles.empty}>{rows.length ? 'Ninguna empresa coincide con esta búsqueda.' : 'Todavía no hay empresas.'}</p> : <ul className={styles.companies}>{visible.map(company => <li key={company.id} data-tone={company.tone} data-platform-company={company.id}>
      <span className={styles.initial} aria-hidden="true">{company.name.slice(0, 1).toUpperCase()}</span>
      <div className={styles.companyName}><strong>{company.name}</strong><small>{PLAN[company.plan] || 'Sin plan'} · {number(company.projects)} {company.projects === 1 ? 'obra' : 'obras'} · {number(company.members)} {company.members === 1 ? 'persona' : 'personas'}</small></div>
      <div className={styles.trial}><strong>{trialText(company)}</strong>{company.tone !== 'expired' && company.daysLeft !== null && <><span className={styles.meter} aria-hidden="true"><span style={{ width: Math.min(100, Math.max(3, company.daysLeft / 90 * 100)) + '%' }} /></span><small>Hasta el {company.trialEndsText}</small></>}</div>
      {company.trial ? <form action={extendTrialAction} className={styles.extend}><input type="hidden" name="empresa" value={company.id} /><label className={styles.hidden} htmlFor={'dias-' + company.id}>Días a sumar a {company.name}</label><select id={'dias-' + company.id} name="dias" defaultValue="30">{days.map(value => <option key={value} value={value}>{value} días</option>)}</select><button type="submit" aria-label={'Extender la prueba de ' + company.name}>Extender</button></form> : <span />}
    </li>)}</ul>}
    {truncated && <p className={styles.note}>Se muestran las 200 empresas más nuevas.</p>}
    <p className={styles.note}>Extender suma días desde el vencimiento vigente, o desde hoy si ya venció, hasta un año hacia adelante. No activa un plan pago ni registra un cobro.</p>
  </>;
}

function Usage({ usage }) {
  const g = useState('byProvider'), group = g[0], setGroup = g[1], h = useState(null), hot = h[0], setHot = h[1];
  const rows = usage[group], slices = usageShares(rows), current = slices.find(slice => slice.key === hot) || null, R = 52, C = 2 * Math.PI * R;
  const total = usage.totals.inputTokens + usage.totals.outputTokens;
  return <>
    <dl className={styles.facts}>
      <div><dt>Usos</dt><dd>{number(usage.totals.calls)}</dd><dd>{number(usage.totals.observed)} medidos · {number(usage.totals.pending)} pendientes · {number(usage.totals.unmeasured)} sin medición</dd></div>
      <div><dt>Tokens</dt><dd>{number(total)}</dd><dd>{number(usage.totals.inputTokens)} de entrada · {number(usage.totals.outputTokens)} de salida</dd></div>
      <div><dt>Audio transcripto</dt><dd>{number(usage.totals.audioSeconds)} s</dd><dd>Segundos informados por el proveedor</dd></div>
      <div><dt>Costo estimado</dt><dd>{usage.priced ? money(usage.totals.costUsd) : 'Sin precios'}</dd><dd>{usage.priced ? usage.totals.unpricedTokens > 0 ? number(usage.totals.unpricedTokens) + ' tokens sin precio cargado' : 'Según la tabla de precios cargada' : 'El gasto real está en la consola de cada proveedor'}</dd></div>
    </dl>
    <div className={styles.chips} role="group" aria-label="Agrupar el consumo">{[['byProvider', 'Por proveedor'], ['byStage', 'Por función'], ['byOrganization', 'Por empresa']].map(([key, label]) => <button type="button" key={key} aria-pressed={group === key} onClick={() => { setGroup(key); setHot(null); }}>{label}</button>)}</div>
    {rows.length === 0 ? <p className={styles.empty}>Sin consumo en el período.</p> : <div className={styles.share}>
      <svg viewBox="0 0 140 140" className={styles.donut} aria-hidden="true" onPointerLeave={() => setHot(null)}>
        <circle cx="70" cy="70" r={R} className={styles.donutTrack} />
        {slices.map((slice, index) => slice.size > 0 && <circle key={slice.key} cx="70" cy="70" r={R} className={styles.slice} data-hot={hot === slice.key ? 'true' : hot ? 'false' : undefined} stroke={COLORS[Math.min(index, COLORS.length - 1)]} strokeDasharray={Math.max(1, slice.size * C - (slices.length > 1 ? 2 : 0)) + ' ' + C} strokeDashoffset={-slice.start * C} onPointerEnter={() => setHot(slice.key)} />)}
        <text x="70" y="68" textAnchor="middle" className={styles.donutValue}>{current ? current.percent + '%' : number(total)}</text>
        <text x="70" y="86" textAnchor="middle" className={styles.donutLabel}>{current ? number(current.tokens) + ' tokens' : 'tokens'}</text>
      </svg>
      <ul className={styles.ranking}>{rows.map((row, index) => { const slice = slices[index]; return <li key={row.key} data-hot={hot === row.key ? 'true' : undefined} onPointerEnter={() => setHot(row.key)} onPointerLeave={() => setHot(null)}>
        <i style={{ background: COLORS[Math.min(index, COLORS.length - 1)] }} aria-hidden="true" /><strong>{row.label}</strong><b>{slice.percent}%</b>
        <span className={styles.meter} aria-hidden="true"><span style={{ width: slice.percent + '%', background: COLORS[Math.min(index, COLORS.length - 1)] }} /></span>
        <small>{number(row.calls)} {row.calls === 1 ? 'uso' : 'usos'} · {number(slice.tokens)} tokens{usage.priced ? ' · ' + (row.unpricedTokens > 0 && row.costUsd === 0 ? 'sin precio' : money(row.costUsd)) : ''} · último {row.lastText}</small></li>; })}</ul>
    </div>}
    {usage.detail.length > 0 && <details className={styles.detail}><summary>Ver el detalle por modelo ({usage.detail.length})</summary><div className={styles.scroll} tabIndex={0} role="region" aria-label="Detalle por modelo"><table className={styles.table}>
      <thead><tr><th>Empresa</th><th>Función</th><th>Proveedor</th><th>Modelo</th><th>Estado</th><th>Usos</th><th>Entrada</th><th>Salida</th></tr></thead>
      <tbody>{usage.detail.map((row, index) => <tr key={index}><th scope="row">{row.organization}</th><td>{row.stageLabel}</td><td>{row.provider}</td><td><code>{row.model || '—'}</code></td><td>{row.state === 'OBSERVED' ? 'Medido' : row.state === 'UNMEASURED' ? 'Sin medición' : 'Pendiente'}</td><td>{number(row.calls)}</td><td>{number(row.inputTokens)}</td><td>{number(row.outputTokens)}</td></tr>)}</tbody></table></div></details>}
  </>;
}

function Providers({ setup }) {
  return <>
    <ul className={styles.providers}>{setup.providers.map(provider => <li key={provider.id} data-configured={provider.configured ? 'yes' : 'no'}><KeyRound size={16} aria-hidden="true" /><strong>{provider.label}</strong><span>{provider.configured ? 'Clave cargada' : 'Sin clave'}</span></li>)}</ul>
    <h3>Qué proveedor atiende cada función</h3>
    <p className={styles.note}>De izquierda a derecha: responde el primero disponible; si falla, sigue el próximo.</p>
    <ul className={styles.routes}>{setup.routes.map(route => <li key={route.task}><strong>{route.label}</strong><ol>{route.chain.map((step, index) => <li key={index} data-configured={step.configured ? 'yes' : 'no'}>{index > 0 && <ArrowRight size={14} aria-hidden="true" />}<span>{step.provider}<code>{step.model}</code>{!step.configured && <small>sin clave</small>}</span></li>)}</ol></li>)}</ul>
    <p className={styles.note}>Los cronogramas, la lectura del documento de identidad y los medios de obra usan su propio circuito y figuran en el consumo por modelo.</p>
  </>;
}

export function PlatformPanel({ usage, setup, companies, companiesAvailable, truncated, days }) {
  const t = useState('companies'), tab = t[0], setTab = t[1], f = useState('all'), filter = f[0], setFilter = f[1], tabs = useRef(null);
  const counts = platformCompanyCounts(companies);
  const show = next => { setTab('companies'); setFilter(next); };
  const keys = event => {
    const index = TABS.findIndex(([key]) => key === tab), next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault(); const target = (next + TABS.length) % TABS.length; setTab(TABS[target][0]); tabs.current?.querySelectorAll('[role=tab]')[target]?.focus();
  };
  const cards = [['all', 'Empresas', counts.all, Building2, 'en la plataforma'], ['soon', 'Vencen pronto', counts.soon, Clock3, 'en ' + TRIAL_SOON_DAYS + ' días o menos'], ['expired', 'Pruebas vencidas', counts.expired, TriangleAlert, 'podés extenderlas'], ['active', 'Con plan activo', counts.active, CircleCheck, 'sin contar pruebas']];
  return <>
    <div className={styles.cards} role="group" aria-label="Estado de la plataforma">
      {cards.map(([key, label, value, Icon, text]) => <button type="button" key={key} className={styles.card} data-tone={key} data-attention={value > 0 && key === 'soon' ? 'true' : undefined} aria-pressed={tab === 'companies' && filter === key} disabled={!companiesAvailable} onClick={() => show(key)}><Icon size={20} aria-hidden="true" /><span>{label}</span><strong>{companiesAvailable ? number(value) : '—'}</strong><small>{text}</small></button>)}
      <button type="button" className={styles.card} data-tone="usage" aria-pressed={tab === 'usage'} onClick={() => setTab('usage')}><Sparkles size={20} aria-hidden="true" /><span>Usos de IA</span><strong>{usage.available ? number(usage.totals.calls) : '—'}</strong><small>{usage.priced ? money(usage.totals.costUsd) + ' estimados' : 'últimos ' + usage.days + ' días'}</small></button>
    </div>
    <div className={styles.tabs} role="tablist" aria-label="Secciones de la plataforma" ref={tabs} onKeyDown={keys}>{TABS.map(([key, label]) => <button type="button" key={key} role="tab" id={'plataforma-' + key} aria-selected={tab === key} aria-controls="plataforma-contenido" tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)}>{label}</button>)}</div>
    <section className={styles.block} id="plataforma-contenido" role="tabpanel" aria-labelledby={'plataforma-' + tab} tabIndex={-1} key={tab}>
      {tab === 'companies' ? <Companies rows={companies} available={companiesAvailable} truncated={truncated} days={days} filter={filter} setFilter={setFilter} /> : tab === 'usage' ? <Usage usage={usage} /> : <Providers setup={setup} />}
    </section>
  </>;
}
