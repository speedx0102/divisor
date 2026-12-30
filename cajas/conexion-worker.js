// aflex-cajas: deja que la app de cajas consulte SpeedX POS. Solo lectura. No guarda claves ni datos.
const SPEEDX = "https://pos.speedx.io", ORIGEN = "https://speedx0102.github.io";
const LM = "/dms-api/admin/dispatch-lm/";
const PERMITIDO = [
  ["POST", /^\/pos-exchange-api\/login\/login$/],
  ["GET", /^\/dms-api\/route\/(list|detail)$/],
  ["GET", new RegExp("^" + LM + "(history-containers|containers)$")],
  ["GET", new RegExp("^" + LM + "containers/[A-Za-z0-9_-]{5,80}/parcels$")],
  ["POST", new RegExp("^" + LM + "history-parcels$")],
];
export default {
  async fetch(req) {
    const cors = { "Access-Control-Allow-Origin": ORIGEN, "Access-Control-Allow-Headers": "authorization,content-type", "Access-Control-Allow-Methods": "GET,POST", "Access-Control-Max-Age": "86400", "Vary": "Origin" };
    const no = (error, status) => new Response(JSON.stringify({ error }), { status, headers: { ...cors, "Content-Type": "application/json" } });
    if (req.headers.get("Origin") !== ORIGEN) return no("No permitido.", 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const u = new URL(req.url);
    if (!PERMITIDO.some(([m, r]) => m === req.method && r.test(u.pathname))) return no("Consulta no permitida.", 400);
    const h = { "Accept": "application/json", "Content-Type": "application/json", "x-client-type": "WEB", "Origin": SPEEDX, "Referer": SPEEDX + "/dms/route/delivery", "accept-language": "en-US" };
    const token = req.headers.get("Authorization");
    if (token) { h.authorization = token; h.Cookie = "JSESSIONID=" + token; }
    else if (!u.pathname.endsWith("/login")) return no("Entra otra vez.", 401);
    try {
      const r = await fetch(SPEEDX + u.pathname + u.search, { method: req.method, headers: h, body: req.method === "POST" ? await req.text() : undefined });
      return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": r.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" } });
    } catch (e) { return no("SpeedX no respondió.", 502); }
  }
};
