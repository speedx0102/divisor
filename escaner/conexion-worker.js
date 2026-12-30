// aflex-escaner: deja que la app AFLEX Escáner meta paquetes a Left on dock en SpeedX POS y consulte su dirección, y anota quién escaneó cada paquete.
// No guarda contraseñas ni sesiones (solo una huella de la sesión para saber de qué cuenta es). Base D1: DB.
const SPEEDX = "https://pos.speedx.io", ORIGEN = "https://speedx0102.github.io";
const PERMITIDO = { "/pos-exchange-api/login/login": "/user/login?redirect=%2Fhome", "/pos-exchange-api/web/return/parcel/new/scan": "/return/distr-center", "/dms-api/parcels/search": "/dms/track/list" };
const CHOQUE = /same time|constraint|could not execute|_idx\]|duplicate entry|deadlock|lock wait|timeout|network/i;
const huella = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const cuentaDe = async (env, t) => (await env.DB.prepare("SELECT cuenta FROM sesiones WHERE huella = ?").bind(await huella(t)).first())?.cuenta || "";
const zipDe = (d) => { const s = String(d || "").trim(), m = s.match(/\b\d{5}(?=(?:-\d{4})?\b)/g), z = m ? m[m.length - 1] : ""; return z && s.lastIndexOf(z) > 0 ? z : ""; };
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
async function anotar(env, ruta, token, nombre, pedido, status, texto) {
  try {
    const p = JSON.parse(pedido), j = JSON.parse(texto), d = j.data ?? j.payload ?? {}, bien = String(j.code) === "200";
    if (ruta.endsWith("/login")) { if (bien && d.authToken) await env.DB.prepare("INSERT OR REPLACE INTO sesiones (huella, cuenta, creado) VALUES (?, ?, ?)").bind(await huella(d.authToken), String(p.loginName || "").trim().toLowerCase(), Date.now()).run(); return; }
    if (ruta.endsWith("/search")) { const z = bien && p.trackingNos?.length === 1 ? (d.content || []).map((f) => zipDe(f.address)).find(Boolean) : ""; if (z && await cuentaDe(env, token)) await env.DB.prepare("UPDATE escaneos SET zip = ? WHERE dia = ? AND tracking = ? AND zip = ''").bind(z, hoy(), p.trackingNos[0]).run(); return; }
    const msg = String(j.msg || j.message || ""); if (status >= 429 || ["401", "403"].includes(String(j.code)) || (!bien && (!msg || CHOQUE.test(msg)))) return;
    const cuenta = await cuentaDe(env, token); if (!cuenta) return;
    const orden = String(d.sortCode || ""), m = orden.match(/([A-Z]{3})-?\d{3}[A-Z]?$/), lote = [env.DB.prepare("INSERT INTO escaneos (dia, tracking, hora, cuenta, nombre, ok, msg, ruta, zip, veces) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT (dia, tracking) DO UPDATE SET veces = veces + 1, zip = CASE WHEN zip = '' THEN excluded.zip ELSE zip END, nombre = CASE WHEN ok < excluded.ok THEN excluded.nombre ELSE nombre END, cuenta = CASE WHEN ok < excluded.ok THEN excluded.cuenta ELSE cuenta END, hora = CASE WHEN ok < excluded.ok THEN excluded.hora ELSE hora END, msg = CASE WHEN ok < excluded.ok THEN '' ELSE msg END, ruta = CASE WHEN ruta = '' THEN excluded.ruta ELSE ruta END, ok = MAX(ok, excluded.ok)").bind(hoy(), String(p.trackingNumber).slice(0, 40), Date.now(), cuenta, nombre || "Sin nombre", bien ? 1 : 0, bien ? "" : msg.slice(0, 200), orden, zipDe(d.address))];
    if (bien && m) lote.push(env.DB.prepare("INSERT INTO cuentas (cuenta, ciudad) VALUES (?, ?) ON CONFLICT (cuenta) DO UPDATE SET ciudad = excluded.ciudad WHERE ciudad <> excluded.ciudad").bind(cuenta, m[1]));
    if (Math.random() < 0.002) lote.push(env.DB.prepare("DELETE FROM escaneos WHERE dia < date('now', '-60 day')"), env.DB.prepare("DELETE FROM sesiones WHERE creado < ?").bind(Date.now() - 60 * 864e5));
    for (let v = 0; ; v++) try { await env.DB.batch(lote); break; } catch (e) { if (v === 3) throw e; await new Promise((k) => setTimeout(k, 200 * 2 ** v)); }
  } catch (e) { console.log("no se anotó", e.message); }
}
// Solo se ve lo de las cuentas que ya metieron paquetes en la misma ciudad (lo confirma SpeedX en cada Left on dock)
async function equipo(env, token, pedido) {
  const cuenta = await cuentaDe(env, token); if (!cuenta) return [{ error: "Entra otra vez para ver al equipo." }, 401];
  const p = JSON.parse(pedido || "{}"), dia = /^\d{4}-\d\d-\d\d$/.test(p.dia || "") ? p.dia : hoy(), de = "dia = ? AND (cuenta = ? OR cuenta IN (SELECT b.cuenta FROM cuentas a JOIN cuentas b ON b.ciudad = a.ciudad WHERE a.cuenta = ?))";
  const q = (s) => env.DB.prepare(s).bind(dia, cuenta, cuenta);
  if (p.filas) return [{ dia, filas: (await q("SELECT hora, nombre, tracking, zip, ok, msg, ruta, veces, cuenta FROM escaneos WHERE " + de + " ORDER BY hora LIMIT 50000").all()).results }, 200];
  return [{ dia, personas: (await q("SELECT MAX(nombre) nombre, SUM(ok) ok, COUNT(*) - SUM(ok) mal, MIN(hora) desde, MAX(hora) hasta FROM escaneos WHERE " + de + " GROUP BY lower(nombre) ORDER BY 2 DESC").all()).results }, 200];
}
export default {
  async fetch(req, env, ctx) {
    const cors = { "Access-Control-Allow-Origin": ORIGEN, "Access-Control-Allow-Headers": "authorization,content-type,x-nombre", "Access-Control-Allow-Methods": "POST", "Access-Control-Max-Age": "86400", "Vary": "Origin" };
    const dar = (x, status) => new Response(JSON.stringify(x), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (req.headers.get("Origin") !== ORIGEN) return dar({ error: "No permitido." }, 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const u = new URL(req.url), ruta = u.pathname, token = req.headers.get("Authorization") || "", desde = Object.hasOwn(PERMITIDO, ruta) ? PERMITIDO[ruta] : "";
    if (req.method !== "POST" || !(desde || ruta === "/equipo")) return dar({ error: "Consulta no permitida." }, 400);
    const pedido = await req.text();
    if (ruta.endsWith("/new/scan") && !/"type":"RETURN_TO_DISTRIBUTION_CENTER"/.test(pedido)) return dar({ error: "Consulta no permitida." }, 400);
    if (!token && !ruta.endsWith("/login")) return dar({ error: "Entra otra vez." }, 401);
    if (ruta === "/equipo") try { return dar(...await equipo(env, token, pedido)); } catch (e) { return dar({ error: "No se pudo leer la lista del equipo." }, 500); }
    const h = { "Accept": "application/json", "Content-Type": "application/json", "x-client-type": "WEB", "Origin": SPEEDX, "Referer": SPEEDX + desde, "accept-language": "en-US" };
    if (token) { h.authorization = token; h.Cookie = "JSESSIONID=" + token; }
    try {
      const r = await fetch(SPEEDX + ruta + u.search, { method: "POST", headers: h, body: pedido }), texto = await r.text();
      let nombre = ""; try { nombre = decodeURIComponent(req.headers.get("x-nombre") || "").replace(/\s+/g, " ").trim().slice(0, 40); } catch (e) { nombre = ""; }
      const nota = anotar(env, ruta, token, nombre, pedido, r.status, texto); if (ruta.endsWith("/login")) await nota; else ctx.waitUntil(nota);
      return new Response(texto, { status: r.status, headers: { ...cors, "Content-Type": r.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" } });
    } catch (e) { return dar({ error: "SpeedX no respondió." }, 502); }
  }
};
