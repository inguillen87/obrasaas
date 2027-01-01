'use client';
import { useEffect, useRef } from 'react';
import { useAuth } from '@clerk/nextjs';
// Con la sesión dormida el servidor no reconoce a nadie y responde esta misma página.
// Se renueva la sesión y se vuelve a pedir una sola vez; quien no es administrador sigue viendo el 404 común.
export default function PlatformNotFound() {
  const { isLoaded, isSignedIn, getToken } = useAuth(), retried = useRef(false);
  useEffect(() => {
    if (!isLoaded || !isSignedIn || retried.current) return;
    retried.current = true;
    // La marca evita un bucle: una sola recarga por minuto en esta pestaña; sin almacenamiento no se recarga.
    try {
      const key = 'obrasaas:session-retry', now = Date.now();
      if (now - Number(window.sessionStorage.getItem(key) || 0) < 60000) return;
      window.sessionStorage.setItem(key, String(now));
    } catch { return; }
    getToken({ skipCache: true }).then(token => { if (token) window.location.reload(); }).catch(() => {});
  }, [isLoaded, isSignedIn, getToken]);
  return <section style={{ display: 'grid', placeItems: 'center', minHeight: '60vh', textAlign: 'center' }}><div><h1 style={{ margin: 0, fontSize: 24 }}>404</h1><p style={{ margin: '8px 0 0', fontSize: 14 }}>This page could not be found.</p></div></section>;
}
