const CONEXION = 'https://aflex-escaner.aflex124578.workers.dev', TZ = 'America/Chicago', DIAS = 30;
const $ = (id) => document.getElementById(id);
const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = x; return n; };
let llena = false;
const ls = { get(k, d) { try { const v = localStorage.getItem('esc_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('esc_' + k, JSON.stringify(v)); llena = false; } catch (e) { llena = true; } }, del(k) { try { localStorage.removeItem('esc_' + k); } catch (e) { /* nada */ } } };
const diaDe = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms)), hoy = () => diaDe(Date.now());
const hora = (ms) => new Date(ms).toLocaleTimeString('es-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
// Clave propia: no se mezcla con la cuenta que esté abierta en el Divisor o en Cajas
let token = ls.get('token', ''), usuario = ls.get('usuario', ''), cola = ls.get('cola', []), dia = hoy(), filtro = '', trabajando = false, vuelta, actual = '';

// ---------- SpeedX ----------
class Falla extends Error { constructor(m, x) { super(m); Object.assign(this, x || {}); } }
async function sx(ruta, params, cuerpo) {
  const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 45000); let r, j = null;
  try {
    r = await fetch(CONEXION + ruta + (params ? '?' + new URLSearchParams(params) : ''), { method: 'POST', signal: corte.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) }, body: JSON.stringify(cuerpo) });
    j = await r.json().catch(() => null);
  } catch (e) { throw new Falla('Sin conexión.', { red: true }); } finally { clearTimeout(reloj); }
  const c = String((j && j.code) ?? '');
  if (r.status === 401 || r.status === 403 || c === '401' || c === '403') throw new Falla('Tu sesión de SpeedX venció. Entra otra vez.', { sesion: true });
  if (!j || r.status >= 500 || r.status === 429) throw new Falla('SpeedX está ocupado.', { red: true });
  if (c !== '200') throw new Falla(j.msg || j.message || j.error || 'SpeedX no lo aceptó (HTTP ' + r.status + ').');
  return ('data' in j ? j.data : j.payload) || {};
}
// Igual que AFLEX PDA: Left on dock = devolución al centro de distribución. Si SpeedX choca consigo mismo, se repite.
async function leftOnDock(t) {
  for (let vez = 0; ; vez++) {
    try { return await sx('/pos-exchange-api/web/return/parcel/new/scan', null, { trackingNumber: t, type: 'RETURN_TO_DISTRIBUTION_CENTER' }); }
    catch (e) { if (!e.red && !e.sesion && vez < 4 && Logica.reintentar(e.message)) { await pausa(600 * (vez + 1)); continue; } throw e; }
  }
}
const zipDe = (d) => { const z = String(d.zipCode || d.zip || d.recipientZip5 || '').match(/^\d{5}/); return z ? z[0] : Logica.zip(d.address); };
async function buscarZip(t) {
  const h = hoy(), d = await sx('/dms-api/parcels/search', { page: '1', size: '20' }, { trackingNos: [t], deliverDateStart: h, deliverDateEnd: h });
  for (const f of d.content || []) { const z = zipDe(f); if (z) return z; }
  return '';
}

// ---------- Entrar ----------
function pedirEntrada(msg) { token = ''; ls.del('token'); cerrarCamara(); $('app').hidden = $('salir').hidden = true; $('login').hidden = false; $('cuenta').textContent = ''; $('usuario').value = usuario; $('login-mal').textContent = msg || ''; }
function abrirApp() { $('login').hidden = true; $('app').hidden = $('salir').hidden = false; $('cuenta').textContent = 'Left on dock · ' + usuario; pintar(); enfocar(); procesar(); }
$('login').onsubmit = async (e) => {
  e.preventDefault(); const b = $('login').querySelector('button'); b.disabled = true; b.textContent = 'Entrando...'; $('login-mal').textContent = '';
  try {
    token = ''; const u = $('usuario').value.trim(), d = await sx('/pos-exchange-api/login/login', null, { loginName: u, passwd: $('clave').value, autoLogin: true, facilityCode: 'LAX', verifyCode: '8888' }).catch((x) => { throw x.sesion ? new Falla('SpeedX no aceptó el usuario o la contraseña.') : x; });
    if (!d.authToken) throw new Falla('SpeedX no aceptó el usuario o la contraseña.');
    if (cola.length && usuario && u !== usuario) throw new Falla(`Hay ${cola.length} paquetes en espera de la cuenta ${usuario}. Entra primero con esa cuenta para que terminen.`);
    token = d.authToken; usuario = u; ls.set('token', token); ls.set('usuario', usuario); $('clave').value = ''; abrirApp();
  } catch (x) { token = ''; $('login-mal').textContent = x.message; }
  b.disabled = false; b.textContent = 'Entrar';
};
$('salir').onclick = () => pedirEntrada(cola.length ? `Quedan ${cola.length} paquetes en espera. Siguen guardados aquí.` : '');

// ---------- Avisos ----------
let audio;
function despertarAudio() { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { /* sin sonido */ } }
function sonar(ok) {
  try { despertarAudio(); let t = audio.currentTime; for (const [f, d] of ok ? [[1046, .09], [1568, .13]] : [[220, .45]]) { const o = audio.createOscillator(), g = audio.createGain(); o.type = ok ? 'sine' : 'square'; o.frequency.value = f; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + d); t += d; } } catch (e) { /* sin sonido */ }
  try { navigator.vibrate && navigator.vibrate(ok ? 60 : [300, 80, 300]); } catch (e) { /* sin vibración */ }
}
function mostrar(color, zip, est, det, trk) {
  const r = $('res'); r.className = color; r.replaceChildren(el('span', 'zip' + (/^\d{5}$/.test(zip) ? '' : ' txt'), zip), el('span', 'est', est));
  if (det) r.append(el('span', 'det', det)); if (trk) r.append(el('span', 'trk', trk));
}
const mostrarFila = (x, antes) => mostrar(x.ok ? 'verde' : 'rojo', x.zip || 'Sin código postal', (antes ? 'Ya lo escaneaste: ' : '') + x.estado, [x.ruta, x.ok ? '' : x.hacer, x.msg && !x.ok ? 'SpeedX: ' + x.msg : ''].filter(Boolean).join(' · '), x.t);

// ---------- Recibir y mandar ----------
function recibir(crudo) {
  const t = Logica.limpiar(crudo); if (!t) return;
  if (!Logica.valido(t)) { mostrar('rojo', 'No se leyó bien', 'Vuelve a escanearlo', '', t); return sonar(false); }
  actual = t;
  const ya = ls.get('dia_' + hoy(), []).find((x) => x.t === t);
  if (ya && ya.ok && ya.cta === usuario) { if (ya.zip) { mostrarFila(ya, true); return sonar(true); } }
  if (!cola.some((x) => x.t === t)) { cola.push({ t, h: Date.now(), ...(ya && ya.ok && ya.cta === usuario ? { r: { ok: true, estado: ya.estado, hacer: '', ruta: ya.ruta, codigo: ya.codigo, msg: '', zip: '' } } : {}) }); ls.set('cola', cola); } // si ya entró, solo falta su código postal
  mostrar('', 'Enviando...', 'Metiendo a Left on dock', '', t); pintarCola(); procesar();
}
function pintarCola(txt) { $('cola').textContent = llena ? 'La memoria del celular está llena: baja el Excel y borra datos del navegador.' : cola.length > 1 || txt ? `${cola.length} ${cola.length === 1 ? 'paquete' : 'paquetes'} en espera${txt ? '. ' + txt : ''}` : ''; }
async function procesar() {
  if (trabajando || !token || !cola.length) return; trabajando = true; clearTimeout(vuelta); let otra = 0;
  try {
    while (cola.length && token) {
      const x = cola[0]; let r;
      if (!x.r) { // primero el Left on dock; su respuesta se guarda por si se corta al buscar el código postal
        try { const d = await leftOnDock(x.t); x.r = { ...Logica.estado(true, d.sortCode || ''), zip: zipDe(d) }; }
        catch (e) { if (e.red || e.sesion || Logica.reintentar(e.message)) throw e; x.r = { ...Logica.estado(false, e.message), zip: '' }; }
        ls.set('cola', cola);
      }
      r = x.r;
      if (!r.zip) try { r.zip = await buscarZip(x.t); } catch (e) { if (e.sesion) throw e; }
      const l = ls.get('dia_' + diaDe(x.h), []), f = Logica.guardar(l, { t: x.t, h: x.h, cta: usuario, ...r }); if (!f.zip) f.zip = r.zip;
      ls.set('dia_' + diaDe(x.h), l); cola.shift(); ls.set('cola', cola);
      if (actual === x.t) mostrarFila({ ...f, ok: r.ok, estado: r.estado, msg: r.msg, hacer: r.hacer });
      sonar(r.ok); pintarCola(); pintar();
    }
  } catch (e) {
    if (e.sesion) pedirEntrada(e.message + (cola.length ? ` Hay ${cola.length} en espera, no se pierden.` : ''));
    else { otra = 8000; pintarCola('Se reintenta solo.'); mostrar('ambar', 'En espera', 'Todavía no entró', e.message + ' Se vuelve a mandar solo.', cola[0].t); sonar(false); }
  }
  trabajando = false; if (otra) vuelta = setTimeout(procesar, otra); else if (cola.length && token) procesar();
}
window.addEventListener('online', procesar);

// ---------- Lector o teclado ----------
const enfocar = () => { if (!$('app').hidden && $('camara').hidden) $('leer').focus({ preventScroll: true }); };
let espera;
$('leer').oninput = () => { clearTimeout(espera); if ($('leer').getAttribute('inputmode') !== 'none') return; const v = $('leer').value; if (Logica.limpiar(v).length >= 12) espera = setTimeout(() => { if ($('leer').value === v) $('f-leer').requestSubmit(); }, 120); };
$('f-leer').onsubmit = (e) => { e.preventDefault(); clearTimeout(espera); const v = $('leer').value; $('leer').value = ''; recibir(v); enfocar(); };
$('teclado').onclick = () => { const on = $('leer').getAttribute('inputmode') === 'none'; $('leer').setAttribute('inputmode', on ? 'text' : 'none'); $('teclado').setAttribute('aria-pressed', String(on)); $('leer').blur(); $('leer').focus(); };

// ---------- Cámara ----------
let flujo = null, previo = '', ultimo = { t: '', h: 0 }, despierta = null;
const lienzo = document.createElement('canvas'), ctx = lienzo.getContext('2d', { willReadFrequently: true });
ZXingWASM.prepareZXingModule({ overrides: { locateFile: (f, p) => f.endsWith('.wasm') ? 'vendor/' + f : p + f } });
async function abrirCamara() {
  despertarAudio(); $('abrir').disabled = true;
  try {
    if (!navigator.mediaDevices) throw new Error('Este navegador no deja usar la cámara.');
    flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    $('video').srcObject = flujo; $('camara').hidden = false; $('abrir').hidden = true; $('leer').blur(); await $('video').play();
    const pista = flujo.getVideoTracks()[0], puede = pista.getCapabilities ? pista.getCapabilities() : {};
    $('luz').hidden = !puede.torch; $('luz').setAttribute('aria-pressed', 'false');
    if (puede.focusMode && puede.focusMode.includes('continuous')) pista.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    try { despierta = navigator.wakeLock && await navigator.wakeLock.request('screen'); } catch (e) { /* la pantalla puede apagarse */ }
    mirar(flujo);
  } catch (e) {
    cerrarCamara(); mostrar('rojo', 'No abrió la cámara', e.name === 'NotAllowedError' ? 'Dale permiso de cámara a esta página en los ajustes del celular y vuelve a tocar el botón.' : e.message);
  }
  $('abrir').disabled = false;
}
function cerrarCamara() { if (flujo) flujo.getTracks().forEach((p) => p.stop()); flujo = null; $('video').srcObject = null; $('camara').hidden = true; $('abrir').hidden = false; if (despierta) despierta.release().catch(() => {}); despierta = null; }
async function mirar(mio) {
  const v = $('video');
  while (flujo === mio) {
    const ini = performance.now();
    if (v.videoWidth && !document.hidden) {
      // Solo se lee lo que está dentro del marco blanco (el video se recorta para llenar la pantalla)
      const c = $('camara').getBoundingClientRect(), m = $('marco').getBoundingClientRect(), esc = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
      const x0 = (v.videoWidth - c.width / esc) / 2 + (m.left - c.left) / esc, y0 = (v.videoHeight - c.height / esc) / 2 + (m.top - c.top) / esc, w = m.width / esc, h = m.height / esc, k = Math.min(1, 1280 / w);
      lienzo.width = Math.round(w * k); lienzo.height = Math.round(h * k); ctx.drawImage(v, x0, y0, w, h, 0, 0, lienzo.width, lienzo.height);
      let leidos = [];
      try { leidos = await ZXingWASM.readBarcodes(ctx.getImageData(0, 0, lienzo.width, lienzo.height), { formats: ['Code128', 'Code39', 'QRCode', 'DataMatrix'], tryHarder: true, maxNumberOfSymbols: 4 }); }
      catch (e) { if (flujo === mio) { cerrarCamara(); mostrar('rojo', 'No abrió el lector', 'Revisa el internet y vuelve a tocar el botón.'); } return; }
      if (flujo !== mio) return;
      const ts = [...new Set(leidos.filter((b) => b.isValid).map((b) => Logica.limpiar(b.text)).filter((t) => /^(SPX[A-Z]{3}\d{6,}|[A-Z]{2,6}\d{8,})$/.test(t)))];
      if (ts.length > 1) { previo = ''; if (actual !== 'varios') { actual = 'varios'; mostrar('ambar', 'Hay dos etiquetas', 'Acerca la cámara a una sola'); } }
      else if (ts.length) {
        const t = ts[0], ahora = Date.now();
        if (t === ultimo.t && ahora - ultimo.h < 4000) ultimo.h = ahora;          // sigue delante de la cámara: no se repite
        else if (t === previo) { ultimo = { t, h: ahora }; previo = ''; $('marco').classList.add('leido'); setTimeout(() => $('marco').classList.remove('leido'), 500); recibir(t); }
        else previo = t;                                                            // se confirma con una segunda lectura igual
      }
    }
    await pausa(Math.max(30, 110 - (performance.now() - ini)));
  }
}
$('abrir').onclick = abrirCamara; $('cerrar').onclick = () => { cerrarCamara(); };
$('luz').onclick = () => { const on = $('luz').getAttribute('aria-pressed') !== 'true'; flujo && flujo.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).then(() => $('luz').setAttribute('aria-pressed', String(on))).catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (flujo) cerrarCamara(); } else procesar(); });

// ---------- El día ----------
function pintar() {
  const l = ls.get('dia_' + dia, []), ok = l.filter((x) => x.ok).length, z = {}; l.forEach((x) => { const k = x.zip || 'Sin código'; z[k] = (z[k] || 0) + 1; });
  $('titulo').textContent = dia === hoy() ? 'Hoy' : 'Otro día'; $('fecha').value = dia; $('fecha').max = hoy(); $('excel').disabled = !l.length;
  $('cifras').replaceChildren(el('b', '', ok), ' en Left on dock, ', el('b', '', l.length - ok), ' con error');
  if (filtro && !z[filtro]) filtro = '';
  $('zips').replaceChildren(...Object.entries(z).sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => { const b = el('button'); b.append(el('b', '', k), ' · ' + n); b.setAttribute('aria-pressed', String(filtro === k)); b.onclick = () => { filtro = filtro === k ? '' : k; pintar(); }; return b; }));
  const ver = l.filter((x) => !filtro || (x.zip || 'Sin código') === filtro);
  $('filas').replaceChildren(...ver.slice(0, 150).map((x) => { const f = el('div', 'fila'), d = el('div'); d.append(el('b', '', x.t), el('small', x.ok ? '' : 'x', x.estado + (x.ruta ? ' · ' + x.ruta : ''))); if (x.msg) d.append(el('small', '', 'SpeedX: ' + x.msg)); f.append(el('span', 'z', x.zip || '—'), d, el('time', '', hora(x.h))); return f; }));
  if (!l.length) $('filas').append(el('p', 'vacio', 'Todavía no hay paquetes este día.')); else if (ver.length > 150) $('filas').append(el('p', 'vacio', `Y ${ver.length - 150} más. Salen todos en el Excel.`));
  pintarCola();
}
$('fecha').onchange = () => { dia = $('fecha').value || hoy(); filtro = ''; pintar(); };
let diaVisto = hoy(); setInterval(() => { const h = hoy(); if (h !== diaVisto) { if (dia === diaVisto) { dia = h; if (token) pintar(); } diaVisto = h; } }, 30000);
try { const lim = diaDe(Date.now() - DIAS * 864e5); for (const k of Object.keys(localStorage)) { const m = k.match(/^esc_dia_(.+)$/); if (m && m[1] < lim) localStorage.removeItem(k); } } catch (e) { /* nada */ }
let lib;
const excelJs = () => window.ExcelJS ? Promise.resolve() : (lib ||= new Promise((ok, mal) => { const g = document.createElement('script'); g.src = '../pda/vendor/exceljs.min.js'; g.onload = ok; g.onerror = () => { lib = null; mal(new Error('No se pudo preparar el Excel. Revisa el internet.')); }; document.head.append(g); }));
$('excel').onclick = async () => {
  const b = $('excel'); b.disabled = true; b.textContent = 'Preparando...';
  try {
    await excelJs(); const l = [...ls.get('dia_' + dia, [])].sort((p, q) => p.h - q.h), wb = new ExcelJS.Workbook();
    const hoja = (n, cols, filas) => { const s = wb.addWorksheet(n, { views: [{ state: 'frozen', ySplit: 1 }] }); s.columns = cols.map(([header, width]) => ({ header, width })); s.addRows(filas); s.eachRow((r) => { r.font = { name: 'Arial', size: 11 }; r.alignment = { vertical: 'top', wrapText: true }; }); s.getRow(1).eachCell((c) => { c.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A8A' } }; }); s.autoFilter = { from: { row: 1, column: 1 }, to: { row: filas.length + 1, column: cols.length } }; };
    hoja('Paquetes', [['Hora', 11], ['Tracking', 28], ['Código postal', 14], ['Left on dock', 13], ['Estado', 26], ['Ruta', 10], ['Respuesta de SpeedX', 55], ['Cuenta', 18]], l.map((x) => [hora(x.h), x.t, x.zip, x.ok ? 'Sí' : 'No', x.estado, x.ruta, x.msg || x.codigo, x.cta]));
    const z = {}; l.forEach((x) => { const k = x.zip || 'Sin código'; z[k] ||= [0, 0]; z[k][x.ok ? 0 : 1]++; });
    hoja('Por código postal', [['Código postal', 16], ['En Left on dock', 17], ['Con error', 12]], Object.entries(z).sort((a, c) => a[0].localeCompare(c[0])).map(([k, v]) => [k, ...v]));
    const nombre = `escaner_${dia}.xlsx`, datos = new File([await wb.xlsx.writeBuffer()], nombre, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(datos); a.download = nombre; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  } catch (e) { $('cola').textContent = e.message; }
  b.disabled = false; b.textContent = 'Excel del día';
};
token ? abrirApp() : pedirEntrada();
