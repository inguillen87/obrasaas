import { NextResponse } from 'next/server';
import { authorizeLegacyService, legacyBoundaryKind, privateLegacyHeaders, unauthorizedLegacyResponse } from './lib/legacy-access-boundary.js';
import { identityRoute, selfieHandoffRoute, IDENTITY_ORIGIN } from './lib/production-identity-config.mjs';
import {companySubscriptionRoute} from './lib/company-subscription-routing.mjs';
const companyBillingRoute=(path,method)=>path==='/api/identity/company-billing'&&['GET','POST'].includes(method);
const companyUsageRoute=(path,method)=>path==='/api/identity/company-usage'&&method==='GET';
const consumptionEvidenceRoute=(path,method)=>path==='/api/identity/consumption-evidence'&&method==='GET';
const planBaselineRoute=(path,method)=>path==='/api/identity/plan-baseline'&&['GET','POST'].includes(method);
const planMeasurementRoute=(path,method)=>path==='/api/identity/plan-measurement'&&['GET','POST'].includes(method);
const officeReviewRoute=(path,method)=>['/api/identity/office-review','/api/identity/office-join','/api/identity/project-creation'].includes(path)&&['GET','POST'].includes(method);
const officeChatRoute=(path,method)=>path==='/api/identity/office-chat'&&['GET','POST'].includes(method);
const companyNumberTransferRoute=(path,method)=>path==='/api/identity/company-number-transfer'&&['GET','POST'].includes(method);
const verifiedWorkspaceRoutes=new Set(['/api/identity/workspace','/api/identity/whatsapp-setup','/api/identity/site-register','/api/identity/site-photo','/api/identity/company-onboarding','/api/identity/company-channel','/api/identity/task-creation','/api/identity/site-purchases','/api/identity/participants','/api/identity/participant-join','/api/identity/worker-channel','/api/identity/field-operations','/api/identity/field-media','/api/identity/field-qr','/api/identity/material-stock-photo','/api/identity/delivery-note-photo','/api/identity/daily-alerts','/api/identity/meta-onboarding','/api/identity/operations-status','/api/identity/template-send','/api/identity/constructor-crm','/api/identity/demo-pilot','/api/identity/plan-import','/api/identity/project-preparation']);

export async function proxy(request) {
  const path = request.nextUrl.pathname;
  if (selfieHandoffRoute(path, request.method)) {
    const headers = {
      ...privateLegacyHeaders(),
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
      'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    };
    // Aliases must not forward a handoff body or carry a QR fragment into a redirect.
    if (process.env.VERCEL_ENV === 'production' && request.nextUrl.origin !== IDENTITY_ORIGIN) {
      return new Response(null, {status: 404, headers});
    }
    const response = NextResponse.next();
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
    return response;
  }
  const workspaceRoute=companyNumberTransferRoute(path,request.method)||companySubscriptionRoute(path,request.method)||companyBillingRoute(path,request.method)||companyUsageRoute(path,request.method)||consumptionEvidenceRoute(path,request.method)||planBaselineRoute(path,request.method)||planMeasurementRoute(path,request.method)||officeReviewRoute(path,request.method)||officeChatRoute(path,request.method)||(verifiedWorkspaceRoutes.has(path)&&(!['/api/identity/plan-import','/api/identity/project-preparation'].includes(path)||['GET','POST'].includes(request.method)));
  if (identityRoute(path) || workspaceRoute) {
    if (process.env.VERCEL_ENV === 'production' && request.nextUrl.origin !== IDENTITY_ORIGIN) {
      const destination = new URL(path, IDENTITY_ORIGIN);
      destination.search = request.nextUrl.search;
      return NextResponse.redirect(destination, 307);
    }
    // Each exact route verifies the signed session at its server boundary.
    // The workspace additionally checks canonical membership, project, and origin.
    const response = NextResponse.next();
    for (const [key,value] of Object.entries(privateLegacyHeaders())) response.headers.set(key,value);
    return response;
  }
  const kind = legacyBoundaryKind(path, request.method);
  if (kind === 'public') return NextResponse.next();
  if ((kind === 'private-api' || kind === 'private-page') && !authorizeLegacyService(request)) {
    if (kind === 'private-api') return unauthorizedLegacyResponse();
    const response = NextResponse.redirect(new URL('/sign-in', request.url), 307);
    for (const [key,value] of Object.entries(privateLegacyHeaders())) response.headers.set(key,value);
    return response;
  }
  const response = NextResponse.next();
  for (const [key,value] of Object.entries(privateLegacyHeaders())) response.headers.set(key,value);
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon-192.svg|icon-512.svg).*)'] };
