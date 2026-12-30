import { ClerkProvider } from '@clerk/nextjs';
import { esES } from '@clerk/localizations';
import AccessNotice from '../access-notice';
import { sessionIdentityConfig } from '../../lib/production-identity-config.mjs';
import styles from './identity.module.css';
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };
export default function IdentityLayout({ children }) {
  const setup = sessionIdentityConfig();
  if (!setup.configured) return <AccessNotice />;
  return <ClerkProvider publishableKey={setup.publishableKey}
    localization={{ ...esES,
      formFieldLabel__organizationName:'Nombre de la empresa',
      formFieldInputPlaceholder__organizationName:'Ej.: Constructora del Sur',
      formFieldLabel__organizationSlug:'Identificador del espacio',
      formFieldInputPlaceholder__organizationSlug:'Se completa con el nombre',
      createOrganization:{...esES.createOrganization,title:'Crear espacio de empresa',formButtonSubmit:'Crear espacio'},
      organizationSwitcher: {
        ...esES.organizationSwitcher,
        action__openOrganizationSwitcher: 'Elegir empresa',
        action__closeOrganizationSwitcher: 'Cerrar selector de empresa',
        action__manageOrganization: 'Administrar empresa',
        action__createOrganization: 'Crear espacio de empresa',
        notSelected: 'Elegí el espacio de tu empresa',
      },
      formFieldInputPlaceholder__emailAddress:'Tu correo electrónico',
      formFieldInputPlaceholder__password:'Ingresá tu contraseña',
      formFieldInputPlaceholder__signUpPassword:'Creá una contraseña',
      signIn:{...esES.signIn,start:{...esES.signIn.start,title:'Ingresá',actionText:'¿No tenés cuenta?',actionLink:'Crear cuenta'}},
      signUp:{...esES.signUp,start:{...esES.signUp.start,title:'Datos de acceso',titleCombined:'Datos de acceso',actionText:'¿Ya tenés una cuenta?',actionLink:'Ingresar'}} }}
    signInUrl="/sign-in" signUpUrl="/sign-up" afterSignOutUrl="/"
    signInFallbackRedirectUrl="/cuenta" signUpFallbackRedirectUrl="/cuenta"
    allowedRedirectOrigins={[setup.origin]}
    appearance={{ options: { socialButtonsVariant:'blockButton',socialButtonsPlacement:'top' }, variables: { colorPrimary:'#f4b049',colorPrimaryForeground:'#121b2a',
      colorBackground:'#111b2b',colorForeground:'#eef4ff',colorMuted:'#19283d',
      colorMutedForeground:'#bac9de',colorNeutral:'#eef4ff',colorInput:'#09101d',
      colorInputForeground:'#eef4ff',colorBorder:'#6c809c',colorRing:'#acd1ff',
      colorDanger:'#ffb4ab',colorSuccess:'#87dcb5',colorWarning:'#f4b049',
      borderRadius:'0.7rem',fontFamily:'Inter, Arial, sans-serif' } }}>
    <a className={styles.skipLink} href="#contenido-cuenta">Ir al contenido</a>
    <main id="contenido-cuenta" tabIndex={-1} className={`${styles.shell} ${styles.skipTarget}`}>{children}</main>
  </ClerkProvider>;
}
