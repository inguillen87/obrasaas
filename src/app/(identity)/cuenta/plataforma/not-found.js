'use client';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
// Con la sesión dormida el servidor no reconoce a nadie y responde esta misma página.
// Se renueva la sesión y se vuelve a pedir una sola vez; quien no es administrador sigue viendo el 404 común.
export default function PlatformNotFound() {
  const { isLoaded, isSignedIn, getToken } = useAuth(), router = useRouter(), retried = useRef(false);
  useEffect(() => {
    if (!isLoaded || !isSignedIn || retried.current) return;
    retried.current = true;
    getToken({ skipCache: true }).then(token => { if (token) router.refresh(); }).catch(() => {});
  }, [isLoaded, isSignedIn, getToken, router]);
  return <section style={{ display: 'grid', placeItems: 'center', minHeight: '60vh', textAlign: 'center' }}><div><h1 style={{ margin: 0, fontSize: 24 }}>404</h1><p style={{ margin: '8px 0 0', fontSize: 14 }}>This page could not be found.</p></div></section>;
}
