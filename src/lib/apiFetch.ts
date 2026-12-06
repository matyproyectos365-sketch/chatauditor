/**
 * fetch() para las rutas /api del servidor. La sesión viaja en una cookie HttpOnly
 * (el navegador la manda sola); acá se agrega el encabezado x-auditia que el
 * servidor exige en los pedidos que modifican algo (protección CSRF).
 */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('x-auditia', '1');
  return fetch(url, { ...init, headers, credentials: 'same-origin' });
}
