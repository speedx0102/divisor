const PORTAL = "https://aflex-portal.aflex124578.workers.dev", CIUDAD = "HSV", TZ = "America/Chicago", DIAS = 45;
const $ = (id) => document.getElementById(id), show = (id, on) => $(id).classList.toggle("hidden", !on);
const nodo = (tag, p = {}, ...h) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(p)) k === "text" ? (n.textContent = v) : n.setAttribute(k, v); n.append(...h.filter(Boolean)); return n; };
let memoriaLlena = false;
const ls = {
  get(k, d) { try { const v = localStorage.getItem("dock_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("dock_" + k, JSON.stringify(v)); memoriaLlena = false; } catch { memoriaLlena = true; } },
  del(k) { try { localStorage.removeItem("dock_" + k); } catch {} },
};
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const hora = (ms) => new Date(ms).toLocaleTimeString("es-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const larga = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("es-US", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
let sesion = ls.get("sesion", null), cola = ls.get("cola", []), dia = hoy(), filtro = "todos", trabajando = false, aviso = "", ultimaRed = 0;
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

// ---------- red ----------
class Falla extends Error { constructor(m, x) { super(m); Object.assign(this, x); } }
async function api(ruta, cuerpo) {
  let r; const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 90000);
  try { r = await fetch(PORTAL + "/api" + ruta, { method: cuerpo ? "POST" : "GET", signal: corte.signal, headers: { "Content-Type": "application/json", ...(sesion ? { Authorization: "Bearer " + sesion.token } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }); }
  catch { throw new Falla("Sin conexión.", { red: true }); }
  finally { clearTimeout(reloj); }
  const j = await r.json().catch(() => null);
  if (r.status === 401) throw new Falla(j?.error || "Entra otra vez.", { sesion: true });
  if (!j) throw new Falla("El portal no respondió bien.", { red: true });
  if (j.error) throw new Falla(j.error, { red: r.status >= 500 });
  return j;
}

// ---------- entrar ----------
function pantalla() {
  const dentro = !!sesion; show("v-login", !dentro); show("v-app", dentro); show("salir", dentro);
  $("quien").textContent = "Left on dock · Huntsville" + (dentro ? " · " + sesion.nombre : "");
  if (dentro) { pintar(); enfocar(); procesar(); enVivo(true); }
}
$("f-login").onsubmit = async (e) => {
  e.preventDefault(); show("login-err", false); const b = e.submitter || $("f-login").querySelector("button"); b.disabled = true;
  try {
    const j = await api("/entrar", { correo: $("correo").value, clave: $("clave").value }).catch((x) => { throw x.sesion ? new Falla(x.message) : x; });
    if (!j.token) throw new Falla("No se pudo entrar.");
    sesion = { token: j.token, nombre: j.nombre || "" };
    const yo = await api("/yo");
    if (yo.rol === "observador") throw new Falla("Tu cuenta es solo para ver. Pide permiso de manager.");
    if (yo.rol !== "admin" && !(yo.ciudades || []).includes(CIUDAD)) throw new Falla("Tu cuenta no tiene Huntsville.");
    sesion.nombre = yo.nombre || sesion.nombre; ls.set("sesion", sesion); $("clave").value = ""; pantalla();
  } catch (x) { sesion = null; $("login-err").textContent = x.message; show("login-err", true); }
  finally { b.disabled = false; }
};
$("salir").onclick = () => { if (cola.length && !confirm("Hay " + cola.length + " paquetes en espera. Se quedan guardados aquí hasta que alguien entre otra vez. ¿Salir?")) return; api("/salir", {}).catch(() => {}); sesion = null; ls.del("sesion"); pantalla(); };

// ---------- sonidos ----------
let audio;
function sonar(ok) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)(); let t = audio.currentTime;
    for (const [f, d] of ok ? [[1046, .09], [1568, .13]] : [[220, .45]]) { const o = audio.createOscillator(), g = audio.createGain(); o.type = ok ? "sine" : "square"; o.frequency.value = f; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + d); t += d; }
  } catch {}
  try { navigator.vibrate?.(ok ? 60 : [300, 80, 300]); } catch {}
}

// ---------- escanear ----------
const enfocar = () => { if (sesion && !document.querySelector("dialog[open]")) setTimeout(() => $("scan").focus({ preventScroll: true }), 30); };
function teclado(on) { const s = $("scan"); s.setAttribute("inputmode", on ? "text" : "none"); $("teclado").setAttribute("aria-pressed", String(on)); s.blur(); enfocar(); }
$("teclado").onclick = () => teclado($("scan").getAttribute("inputmode") === "none");
let espera;
// Lectores que no mandan Enter: se recibe solo a las 90 milésimas (el lector escribe todo de golpe). Al escribir a mano hay que tocar OK.
$("scan").addEventListener("input", () => { clearTimeout(espera); if ($("scan").getAttribute("inputmode") !== "none") return; const v = $("scan").value; if (v.trim().length >= 12 || Dock.deSpeedx(Dock.limpiar(v))) espera = setTimeout(() => { if ($("scan").value === v) recibir(); }, 90); });
$("f-scan").onsubmit = (e) => { e.preventDefault(); recibir(); };
document.addEventListener("click", (e) => { if (!e.target.closest("input,textarea,button,dialog,a,label")) enfocar(); });
function mostrar(color, grande, trk, det, msg) {
  const r = $("res"); r.className = "res " + color + (grande.length > 60 ? " muy-largo" : grande.length > 26 ? " largo" : ""); void r.offsetWidth; r.classList.add("nuevo");
  r.replaceChildren(...[["grande", grande], ["trk", trk], ["det", det], ["msg", msg]].filter((x) => x[1]).map(([c, t]) => nodo("div", { class: c, text: t })));
}
function recibir() {
  clearTimeout(espera); const t = Dock.limpiar($("scan").value); $("scan").value = ""; enfocar(); if (!t) return;
  if (Dock.cortado(t)) { mostrar("rojo", "No se leyó completo", t, "Vuelve a escanear el código."); sonar(false); return; }
  if (!Dock.deSpeedx(t)) { mostrar("rojo", Dock.AJENO.estado, t, Dock.AJENO.hacer); sonar(false); return; }
  if (cola.some((x) => x.t === t)) return;
  cola.push({ t, h: Date.now() }); guardarCola(); mostrar("", "Enviando…", t); procesar();
}
function guardarCola() { ls.set("cola", cola); pintarCola(); }
function pintarCola() { $("cola").textContent = memoriaLlena ? "La memoria del aparato está llena: exporta el Excel y borra datos." : cola.length ? cola.length + (cola.length === 1 ? " paquete en espera" : " paquetes en espera") + (aviso ? " · " + aviso : "") : ""; }
// Lo que el portal no puede tomar sale de la cola y queda en la lista como error, para que no trabe a los demás
function apartar(x) {
  const i = cola.indexOf(x); if (i < 0) return; cola.splice(i, 1);
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(x.h)), l = ls.get("dia_" + d, []);
  Dock.guardar(l, { t: x.t, h: x.h, por: sesion?.nombre || "", ...Dock.AJENO }); ls.set("dia_" + d, l); ls.set("cola", cola);
}
let vuelta;
async function procesar() {
  if (!trabajando && sesion) { const malos = cola.filter((x) => !Dock.deSpeedx(x.t)); if (malos.length) { malos.forEach(apartar); mostrar("rojo", Dock.AJENO.estado, malos.at(-1).t, Dock.AJENO.hacer); guardarCola(); pintar(); } }
  if (trabajando || !sesion || !cola.length) return; trabajando = true; clearTimeout(vuelta); aviso = ""; let pausa = 15000;
  try {
    while (cola.length && sesion) {
      // Lo escaneado va primero y de a uno, para que el estado salga enseguida; las listas pegadas van de a 10
      const uno = cola.find((x) => !x.lote), tanda = uno ? [uno] : cola.slice(0, 10), inicio = performance.now(), j = await api("/ciudad/" + CIUDAD + "/left-on-dock", { texto: tanda.map((x) => x.t).join("\n") }), seg = ((performance.now() - inicio) / 1000).toFixed(1); ultimaRed = Date.now();
      let avance = 0;
      for (const x of tanda) {
        const f = (j.filas || []).find((y) => y.tracking === x.t); if (!f) continue;
        if (!f.ok && Dock.reintentar(f.detalle) && (x.n = (x.n || 0) + 1) < 4) continue;
        avance++; cola.splice(cola.indexOf(x), 1);
        const e = Dock.estado(f.ok, f.detalle), d = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(x.h)), l = ls.get("dia_" + d, []);
        Dock.guardar(l, { t: x.t, h: x.h, por: sesion.nombre, ...e }); ls.set("dia_" + d, l); ls.set("cola", cola);
        if (!x.lote) { e.ok ? mostrar("verde", e.estado, x.t, e.ruta ? "Ruta " + e.ruta : "Entró bien.", "Respuesta en " + seg + " s") : mostrar("rojo", e.msg || e.estado, x.t, e.estado + ". " + e.hacer, "Error exacto de SpeedX POS · Respuesta en " + seg + " s"); sonar(e.ok); }
      }
      guardarCola(); pintar();
      if (!avance) { aviso = "SpeedX está ocupado, se reintenta solo"; pausa = 1000; break; }
    }
    if (!cola.length && loteTotal) { const n = loteTotal; loteTotal = 0; mostrar("azul", n + " procesados", "", "Abajo está el estado de cada uno."); sonar(true); }
  } catch (x) {
    if (x.sesion) { sesion = null; ls.del("sesion"); pantalla(); $("login-err").textContent = "Tu sesión se cerró. Entra otra vez: los paquetes en espera siguen guardados."; show("login-err", true); }
    else { aviso = x.message + (x.red ? " Se reintenta solo." : ""); mostrar("ambar", "En espera", cola[0]?.t, x.red ? "Todavía no entró. Se vuelve a mandar solo." : "No entró.", x.message); sonar(false); }
  } finally { trabajando = false; pintarCola(); if (cola.length && sesion) vuelta = setTimeout(procesar, pausa); }
}
window.addEventListener("online", procesar);

// Conexión caliente: el primer escaneo después de una pausa no espera a que se abra de nuevo
const calentar = () => { if (sesion && !document.hidden && navigator.onLine && !trabajando && Date.now() - ultimaRed > 50000) { ultimaRed = Date.now(); api("/yo").catch(() => {}); } };
setInterval(calentar, 15000); document.addEventListener("visibilitychange", calentar);

// ---------- lista ----------
let loteTotal = 0;
$("lista").onclick = () => { $("lista-txt").value = ""; $("lista-txt").oninput(); $("d-lista").showModal(); };
$("lista-txt").oninput = () => { const todos = Dock.deLista($("lista-txt").value), n = todos.filter(Dock.deSpeedx).length, no = todos.length - n; $("lista-n").textContent = n + (n === 1 ? " tracking" : " trackings") + (no ? " · " + no + " no se toman: no son de SpeedX o están incompletos" : ""); $("lista-si").disabled = !n; };
$("lista-no").onclick = () => $("d-lista").close();
$("d-lista").addEventListener("close", enfocar);
$("lista-si").onclick = () => {
  const ts = Dock.deLista($("lista-txt").value).filter((t) => Dock.deSpeedx(t) && !cola.some((x) => x.t === t)); $("d-lista").close(); if (!ts.length) return;
  const h = Date.now(); cola.push(...ts.map((t) => ({ t, h, lote: 1 }))); loteTotal += ts.length; guardarCola(); mostrar("azul", ts.length + " en proceso", "", "Puedes ver el avance abajo."); procesar();
};

// ---------- el día ----------
// Lo que registró el portal desde todos los aparatos + lo de este aparato que todavía no llegó allá
const portal = new Map(); // día -> { id, h, filas, lista }
function delDia() {
  const mio = ls.get("dia_" + dia, []), p = portal.get(dia); if (!p) return mio;
  const ya = new Set(p.lista.map((x) => x.t)); return [...mio.filter((x) => !ya.has(x.t)), ...p.lista];
}
let leyendo = false;
async function enVivo(obligar) {
  if (!sesion || leyendo || (!obligar && (document.hidden || (dia !== hoy() && portal.has(dia))))) return; leyendo = true; const d = dia;
  try {
    let p = portal.get(d) || { id: 0, h: 0, filas: [], lista: [] }, nuevos = 0, j;
    do { j = await api("/ciudad/" + CIUDAD + "/left-on-dock/dia?fecha=" + d + "&desde=" + p.h + "&id=" + p.id); if (j.filas.length) { nuevos += j.filas.length; p.filas.push(...j.filas); const u = j.filas.at(-1); p.id = u[0]; p.h = u[4]; } } while (j.mas);
    const primera = !portal.has(d); if (nuevos) p.lista = Dock.delPortal(p.filas); portal.set(d, p); ultimaRed = Date.now();
    $("vivo").textContent = "En vivo · " + new Date().toLocaleTimeString("es-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", second: "2-digit" });
    if ((nuevos || primera) && d === dia) pintar();
    return true;
  } catch (x) { $("vivo").textContent = "Sin conexión: puede faltar lo más nuevo"; if (x.sesion && sesion) { sesion = null; ls.del("sesion"); pantalla(); } return false; }
  finally { leyendo = false; }
}
setInterval(enVivo, 5000); document.addEventListener("visibilitychange", () => enVivo());
function pintar() {
  const l = delDia(), ok = l.filter((x) => x.ok).length; $("n-todos").textContent = l.length; $("n-ok").textContent = ok; $("n-mal").textContent = l.length - ok;
  $("titulo").textContent = dia === hoy() ? "Hoy" : larga(dia); $("fecha").value = dia; $("fecha").max = hoy(); $("excel").disabled = !l.length;
  for (const b of $("cont").children) b.setAttribute("aria-pressed", String(b.dataset.f === filtro));
  const ver = l.filter((x) => filtro === "todos" || (filtro === "ok") === x.ok);
  $("filas").replaceChildren(...(ver.length ? ver.slice(0, 200).map((x) => nodo("div", { class: "fila" },
    nodo("div", {}, nodo("b", { text: x.t }), nodo("br"), nodo("span", { class: "pill " + (x.ok ? "pv" : "pr"), text: x.estado + (x.ruta ? " · " + x.ruta : "") }), x.msg ? nodo("small", { class: x.ok ? "" : "sx", text: x.ok ? x.msg : "SpeedX: " + x.msg }) : null, x.hacer ? nodo("small", { text: x.hacer }) : null, x.veces > 1 ? nodo("small", { text: "Escaneado " + x.veces + " veces" }) : null),
    nodo("time", { text: hora(x.h) }))) : [nodo("p", { class: "vacio", text: l.length ? "Ninguno en este grupo." : "Todavía no hay paquetes este día." })]),
    ...(ver.length > 200 ? [nodo("p", { class: "vacio", text: "Y " + (ver.length - 200) + " más. Salen todos en el Excel." })] : []));
  pintarCola();
}
$("cont").onclick = (e) => { const b = e.target.closest("button"); if (b) { filtro = b.dataset.f; pintar(); enfocar(); } };
$("fecha").onchange = () => { dia = $("fecha").value || hoy(); pintar(); enVivo(true); };
// Pasó la medianoche con la app abierta
setInterval(() => { const h = hoy(); if (pintar.ayer && pintar.ayer !== h && dia === pintar.ayer) { dia = h; if (sesion) pintar(); } pintar.ayer = h; }, 30000);
// Borrar los días viejos de este aparato
try { const lim = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() - DIAS * 86400000)); for (const k of Object.keys(localStorage)) { const m = k.match(/^dock_dia_(\d{4}-\d{2}-\d{2})$/); if (m && m[1] < lim) localStorage.removeItem(k); } } catch {}

// ---------- Excel ----------
let lib;
const excelJs = () => window.ExcelJS ? Promise.resolve() : (lib ||= new Promise((ok, mal) => { const s = document.createElement("script"); s.src = "../pda/vendor/exceljs.min.js"; s.onload = ok; s.onerror = () => { lib = null; mal(new Error("No se pudo preparar el Excel. Revisa la conexión.")); }; document.head.append(s); }));
$("excel").onclick = async () => {
  const b = $("excel"); b.disabled = true; b.textContent = "Preparando…";
  try {
    while (leyendo) await new Promise((ok) => setTimeout(ok, 50)); const alDia = await enVivo(true), l = delDia();
    if (!alDia) { if (!sesion) return; if (!confirm("No hay conexión con el portal. El Excel saldrá solo con lo que se ve en este aparato. ¿Descargarlo?")) return; }
    await excelJs(); const wb = new ExcelJS.Workbook();
    const cab = (ws, n) => { const r = ws.getRow(1); r.font = { bold: true, color: { argb: "FFFFFFFF" } }; for (let i = 1; i <= n; i++) r.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3A8A" } }; ws.views = [{ state: "frozen", ySplit: 1 }]; };
    const ws = wb.addWorksheet("Left on dock"), cols = [["Fecha", 12], ["Hora", 11], ["Tracking", 28], ["Left on dock", 13], ["Respuesta exacta de SpeedX", 60], ["Estado", 26], ["Qué hacer", 40], ["Ruta", 10], ["Escaneado por", 22], ["Veces", 8]];
    ws.columns = cols.map(([header, width]) => ({ header, width })); cab(ws, cols.length);
    for (const x of [...l].sort((p, q) => p.h - q.h)) { const r = ws.addRow([dia, hora(x.h), x.t, x.ok ? "Sí" : "No", x.msg || x.codigo, x.estado, x.hacer, x.ruta, x.por, x.veces]); r.getCell(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: x.ok ? "FFE3F1E9" : "FFFBE3E3" } }; r.alignment = { vertical: "top", wrapText: true }; }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    const rs = wb.addWorksheet("Resumen"), n = {}; for (const x of l) n[x.estado] = (n[x.estado] || 0) + 1;
    rs.columns = [{ header: "Estado", width: 30 }, { header: "Paquetes", width: 12 }]; cab(rs, 2);
    for (const [k, v] of Object.entries(n).sort((p, q) => q[1] - p[1])) rs.addRow([k, v]); rs.addRow(["Total", l.length]).font = { bold: true };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); a.download = "left_on_dock_HSV_" + dia + ".xlsx"; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
  } catch (e) { aviso = e.message; $("cola").textContent = e.message; }
  finally { b.disabled = false; b.textContent = "Exportar Excel"; enfocar(); }
};
pantalla();
