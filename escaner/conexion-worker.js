// aflex-escaner: deja que la app AFLEX Escáner meta paquetes a Left on dock en SpeedX POS y consulte su dirección. No guarda claves ni datos.
const SPEEDX = "https://pos.speedx.io", ORIGEN = "https://speedx0102.github.io";
const PERMITIDO = { "/pos-exchange-api/login/login": "/user/login?redirect=%2Fhome", "/pos-exchange-api/web/return/parcel/new/scan": "/return/distr-center", "/dms-api/parcels/search": "/dms/track/list" };
export default {
  async fetch(req) {
    const cors = { "Access-Control-Allow-Origin": ORIGEN, "Access-Control-Allow-Headers": "authorization,content-type", "Access-Control-Allow-Methods": "POST", "Access-Control-Max-Age": "86400", "Vary": "Origin" };
    const no = (error, status) => new Response(JSON.stringify({ error }), { status, headers: { ...cors, "Content-Type": "application/json" } });
    if (req.headers.get("Origin") !== ORIGEN) return no("No permitido.", 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const u = new URL(req.url);
    const desde = Object.hasOwn(PERMITIDO, u.pathname) ? PERMITIDO[u.pathname] : "";
    if (req.method !== "POST" || !desde) return no("Consulta no permitida.", 400);
    const texto = await req.text();
    if (u.pathname.endsWith("/new/scan") && !/"type":"RETURN_TO_DISTRIBUTION_CENTER"/.test(texto)) return no("Consulta no permitida.", 400);
    const h = { "Accept": "application/json", "Content-Type": "application/json", "x-client-type": "WEB", "Origin": SPEEDX, "Referer": SPEEDX + desde, "accept-language": "en-US" };
    const token = req.headers.get("Authorization");
    if (token) { h.authorization = token; h.Cookie = "JSESSIONID=" + token; }
    else if (!u.pathname.endsWith("/login")) return no("Entra otra vez.", 401);
    try {
      const r = await fetch(SPEEDX + u.pathname + u.search, { method: "POST", headers: h, body: texto });
      return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": r.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" } });
    } catch (e) { return no("SpeedX no respondió.", 502); }
  }
};
