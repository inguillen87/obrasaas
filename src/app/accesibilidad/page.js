import Link from 'next/link';
import { publicPageMetadata } from '../public-site-metadata.mjs';
import { LegalEmail, LegalNotice, LegalPage, LegalSection } from '../legal/legal-page';
import { AccessibilityPreferences } from './preferences';

export const metadata = publicPageMetadata('/accesibilidad');

const contents = [
  ['preferencias', 'Tus preferencias'],
  ['compromiso', 'Nuestro compromiso'],
  ['como-se-usa', 'Cómo se puede usar'],
  ['pruebas', 'Cómo lo comprobamos'],
  ['limites', 'Lo que todavía falta'],
  ['avisanos', 'Avisanos de una barrera'],
];

export default function AccessibilityPage() {
  return (
    <LegalPage pathname="/accesibilidad" title="Accesibilidad" description="Queremos que cualquier persona pueda usar ObraSaaS en la oficina y en la obra: con teclado, con lector de pantalla, con el texto más grande o con una sola mano en el celular." contents={contents} updated={{ iso: '2026-12-29', label: '29 de diciembre de 2026' }} contactNote="Si algo te impide usar el sitio, escribinos:">
      <LegalSection id="preferencias" title="1. Tus preferencias">
        <p>Elegí cómo querés ver el sitio. Los cambios se aplican en el momento, en todas las páginas, y quedan guardados sólo en este navegador.</p>
        <AccessibilityPreferences />
        <p>También se respetan las preferencias de tu dispositivo: si tenés activada la opción de reducir el movimiento, las animaciones se quitan sin que tengas que cambiar nada acá.</p>
      </LegalSection>
      <LegalSection id="compromiso" title="2. Nuestro compromiso">
        <p>Tomamos como referencia las Pautas de Accesibilidad para el Contenido Web (WCAG) 2.2, nivel AA. Es una meta de trabajo continuo, no una certificación: no contamos con una auditoría externa.</p>
      </LegalSection>
      <LegalSection id="como-se-usa" title="3. Cómo se puede usar">
        <ul>
          <li><strong>Teclado:</strong> los enlaces, botones y formularios se alcanzan con Tab, muestran dónde está el foco y la portada, el manual y las páginas de información ofrecen un enlace para ir directo al contenido.</li>
          <li><strong>Lector de pantalla:</strong> las páginas tienen títulos ordenados, regiones con nombre, textos alternativos y avisos que se anuncian cuando algo cambia.</li>
          <li><strong>Contraste y color:</strong> en las páginas revisadas el texto cumple el contraste mínimo, y los estados se indican también con palabras, no sólo con color.</li>
          <li><strong>Celular y pulso:</strong> los botones principales tienen un tamaño cómodo para tocar y la pantalla se adapta a celulares angostos sin desplazamiento lateral.</li>
          <li><strong>Sin escribir:</strong> en la obra se puede fichar con un código QR y enviar fotos, audios y videos por WhatsApp.</li>
        </ul>
      </LegalSection>
      <LegalSection id="pruebas" title="4. Cómo lo comprobamos">
        <p>El 29 de diciembre de 2026 revisamos con una herramienta automática (axe, reglas WCAG 2.2 A y AA) la portada, la demo, el manual, privacidad, términos, eliminación de datos y el ingreso, en tamaño de escritorio y de celular. No encontró infracciones.</p>
        <LegalNotice title="Qué significa ese resultado">
          <p>Una herramienta automática detecta sólo una parte de las barreras posibles. No reemplaza la prueba con personas que usan lector de pantalla, ampliación o control por voz.</p>
        </LegalNotice>
      </LegalSection>
      <LegalSection id="limites" title="5. Lo que todavía falta">
        <ul>
          <li>No hicimos una prueba completa con lectores de pantalla en el panel de la cuenta.</li>
          <li>Los videos de demostración no tienen audiodescripción.</li>
          <li>El tamaño de texto de esta página usa el aumento del navegador; en navegadores antiguos puede no aplicarse.</li>
          <li>Las pantallas de ingreso y de registro dependen de un proveedor externo de cuentas.</li>
        </ul>
      </LegalSection>
      <LegalSection id="avisanos" title="6. Avisanos de una barrera">
        <p>Si algo te impide usar ObraSaaS, escribinos a <LegalEmail subject="ObraSaaS — Accesibilidad" />. Contanos qué querías hacer, en qué página y con qué dispositivo o ayuda técnica. Respondemos por correo y lo tratamos como una falla del producto.</p>
        <p>Podés consultar además la <Link href="/privacidad">política de privacidad</Link> y el <Link href="/manual">manual de inicio</Link>.</p>
      </LegalSection>
    </LegalPage>
  );
}
