import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/modules/core/auth/cookies";
import { buildContentSecurityPolicy, createNonce, PRIVATE_FILE_ROUTES } from "@/modules/core/security/csp";

/**
 * 1. Content-Security-Policy con nonce nuevo en cada petición.
 * 2. Chequeo optimista: sin cookie de sesión, las rutas del Campus redirigen a
 *    `/login?next=…`. La verificación real (sesión vigente, rol y vínculo con el
 *    estudiante) ocurre en el servidor junto a los datos.
 */
const PROTECTED_PREFIXES = ["/dashboard", "/aula", "/siga", "/admin"];

/**
 * Páginas con datos de pago o de acceso: el navegador no debe guardarlas en
 * caché (computador compartido, botón «atrás» después de salir) ni enviar la
 * URL completa como referente a terceros (p. ej. el id de la transacción de
 * Wompi en `/pagos/resultado`).
 */
const SENSITIVE_PREFIXES = ["/matriculas", "/pagos", "/login", "/seguridad", "/cambiar-clave", "/recuperar-clave"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (isProtected && !request.cookies.has(SESSION_COOKIE)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  const nonce = createNonce();
  const csp = buildContentSecurityPolicy(nonce, process.env.NODE_ENV === "development");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  // Los archivos privados traen su propia CSP más estricta: no se reemplaza.
  if (!PRIVATE_FILE_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    response.headers.set("Content-Security-Policy", csp);
  }
  if (SENSITIVE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("Referrer-Policy", "no-referrer");
  }
  return response;
}

export const config = {
  matcher: [
    {
      // Todo excepto recursos estáticos que no necesitan CSP.
      source: "/((?!_next/static|_next/image|fonts/|brand/|icon.svg|robots.txt|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
