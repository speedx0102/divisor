const CONEXION = 'https://aflex-escaner.aflex124578.workers.dev', TZ = 'America/Chicago', DIAS = 2; // en el celular solo hoy y los 2 días anteriores; la lista del equipo guarda 60
const $ = (id) => document.getElementById(id);
const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = x; return n; };
let llena = false;
const ls = { get(k, d) { try { const v = localStorage.getItem('esc_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('esc_' + k, JSON.stringify(v)); llena = false; } catch (e) { llena = true; } }, del(k) { try { localStorage.removeItem('esc_' + k); } catch (e) { /* nada */ } } };
const diaDe = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms)), hoy = () => diaDe(Date.now());
const hora = (ms) => new Date(ms).toLocaleTimeString('es-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
// Clave propia: no se mezcla con la cuenta que esté abierta en el Divisor o en Cajas
const memoria = new Map(); // día -> lista, para no releerla en cada escaneo
// Los que entraron bien se guardan resumidos, para que quepan miles en la memoria del celular
const encoger = (x) => x.ok && !x.msg ? [x.t, x.h, x.zip || '', x.codigo || '', x.por || '', x.cta || '', x.veces || 1].join('|') : x;
const estirar = (x) => { if (typeof x !== 'string') return x; const [t, h, zip, codigo, por, cta, veces] = x.split('|'); return { ...Logica.estado(true, codigo), t, h: +h, zip, por, cta, veces: +veces }; };
const delDia = (d) => { if (!memoria.has(d)) memoria.set(d, ls.get('dia_' + d, []).map(estirar)); return memoria.get(d); };
const sucios = new Set(); let relojG = 0;
function guardarYa() { clearTimeout(relojG); relojG = 0; for (const d of sucios) ls.set('dia_' + d, delDia(d).map(encoger)); sucios.clear(); }
function guardarDia(d) { sucios.add(d); relojG ||= setTimeout(guardarYa, 1500); }
window.addEventListener('pagehide', guardarYa); document.addEventListener('visibilitychange', () => { if (document.hidden) guardarYa(); });
let token = ls.get('token', ''), usuario = ls.get('usuario', ''), nombre = ls.get('nombre', ''), deEquipo = false, equipo = null, cola = ls.get('cola', []).map(({ t, h, r, por }) => ({ t, h, por, ...(r ? { r } : {}) })), dia = hoy(), filtro = '', actual = '';

// ---------- SpeedX ----------
class Falla extends Error { constructor(m, x) { super(m); Object.assign(this, x || {}); } }
async function sx(ruta, params, cuerpo, por) {
  const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 20000); let r, j = null;
  try {
    r = await fetch(CONEXION + ruta + (params ? '?' + new URLSearchParams(params) : ''), { method: 'POST', signal: corte.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}), ...(por ? { 'x-nombre': encodeURIComponent(por) } : {}) }, body: JSON.stringify(cuerpo) });
    j = await r.json().catch(() => null);
  } catch (e) { throw new Falla('Sin conexión.', { red: true }); } finally { clearTimeout(reloj); }
  const c = String((j && j.code) ?? '');
  if (r.status === 401 || r.status === 403 || c === '401' || c === '403') throw new Falla('Tu sesión de SpeedX venció. Entra otra vez.', { sesion: true });
  if (!j || r.status >= 500 || r.status === 429) throw new Falla('SpeedX está ocupado.', { red: true });
  if (c !== '200') throw new Falla(j.msg || j.message || j.error || 'SpeedX no lo aceptó (HTTP ' + r.status + ').');
  return ('data' in j ? j.data : j.payload) || {};
}
// Igual que AFLEX PDA: Left on dock = devolución al centro de distribución
const leftOnDock = (t, por) => sx('/pos-exchange-api/web/return/parcel/new/scan', null, { trackingNumber: t, type: 'RETURN_TO_DISTRIBUTION_CENTER' }, por);
const zipDe = (d) => { const z = String(d.zipCode || d.zip || d.recipientZip5 || '').match(/^\d{5}/); return z ? z[0] : Logica.zip(d.address); };
async function buscarZip(t) {
  const h = hoy(), d = await sx('/dms-api/parcels/search', { page: '1', size: '20' }, { trackingNos: [t], deliverDateStart: h, deliverDateEnd: h });
  for (const f of d.content || []) { const z = zipDe(f); if (z) return z; }
  return '';
}

// ---------- Entrar ----------
function pedirEntrada(msg) { token = ''; ls.del('token'); cerrarCamara(); $('app').hidden = $('salir').hidden = true; $('login').hidden = false; $('cuenta').textContent = ''; $('nombre').value = nombre; $('usuario').value = usuario; $('login-mal').textContent = msg || ''; }
// Mantiene abierta la conexión para que el primer paquete no espere (no toca ningún paquete: la conexión lo rechaza sin llegar a SpeedX)
const calentar = () => { if (token && !document.hidden && navigator.onLine) fetch(CONEXION + '/pos-exchange-api/web/return/parcel/new/scan', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'x' }, body: '{}' }).catch(() => {}); };
setInterval(calentar, 45000);
function abrirApp() {
  // Quien no ha escaneado nada hoy (el que supervisa) entra viendo al equipo
  const v = ls.get('vista', ''); deEquipo = v ? v === 'equipo' : !delDia(hoy()).length; if (deEquipo) setTimeout(verEquipo, 0);
  red = 0; calentar(); setTimeout(caliente, 300); $('login').hidden = true; $('app').hidden = $('salir').hidden = false; $('cuenta').textContent = nombre + ' · ' + usuario; pintar(); enfocar(); procesar(); }
$('login').onsubmit = async (e) => {
  e.preventDefault(); const b = $('login').querySelector('button'); b.disabled = true; b.textContent = 'Entrando...'; $('login-mal').textContent = '';
  try {
    token = ''; const yo = $('nombre').value.replace(/\s+/g, ' ').trim(); if (yo.length < 2) throw new Falla('Escribe tu nombre.');
    const u = $('usuario').value.trim(), d = await sx('/pos-exchange-api/login/login', null, { loginName: u, passwd: $('clave').value, autoLogin: true, facilityCode: 'LAX', verifyCode: '8888' }).catch((x) => { throw x.sesion ? new Falla('SpeedX no aceptó el usuario o la contraseña.') : x; });
    if (!d.authToken) throw new Falla('SpeedX no aceptó el usuario o la contraseña.');
    if (cola.length && usuario && u !== usuario) throw new Falla(`Hay ${cola.length} paquetes en espera de la cuenta ${usuario}. Entra primero con esa cuenta para que terminen.`);
    token = d.authToken; usuario = u; ls.set('token', token); ls.set('usuario', usuario); nombre = yo; ls.set('nombre', nombre); equipo = null; $('clave').value = ''; abrirApp();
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
  const r = $('res'); r.className = color; delete r.dataset.zip; r.replaceChildren(el('span', 'zip' + (/^\d{5}$/.test(zip) ? '' : ' txt'), zip), el('span', 'est', est));
  if (det) r.append(el('span', 'det', det)); if (trk) r.append(el('span', 'trk', trk));
}
let enRojo = null;
const mostrarFila = (x, antes) => { enRojo = x.ok ? null : x; mostrar(x.ok ? 'verde' : 'rojo', x.zip || 'Sin código postal', (antes ? 'Ya lo escaneaste: ' : '') + x.estado, [x.ruta, x.ok && x.seg ? x.seg + ' s' : '', x.ok ? '' : x.hacer, x.msg && !x.ok ? 'SpeedX: ' + x.msg : ''].filter(Boolean).join(' · '), x.t); };

// ---------- Recibir y mandar ----------
function malLeido(titulo, que, t) { actual = ''; mostrar('rojo', titulo, 'NO entró a Left on dock', que, t); sonar(false); }
function recibir(crudo, aMano) {
  const t = Logica.limpiar(crudo); if (!t) return;
  if (!Logica.completo(t) && !(aMano && Logica.valido(t))) { const [a, b] = Logica.problema(t); return malLeido(a, b + (aMano ? '' : ' Si está bien, escríbelo con el botón del teclado.'), t); }
  if (enRojo && enRojo.t !== t) alertar(enRojo); enRojo = null; // un error no se pierde al escanear el siguiente
  actual = t;
  const ya = delDia(hoy()).find((x) => x.t === t);
  if (ya && ya.ok && ya.cta === usuario) { if (ya.zip) { mostrarFila(ya, true); return sonar(true); } }
  if (!cola.some((x) => x.t === t)) { cola.push({ t, h: Date.now(), por: nombre, ...(ya && ya.ok && ya.cta === usuario ? { r: { ok: true, estado: ya.estado, hacer: '', ruta: ya.ruta, codigo: ya.codigo, msg: '', zip: '' } } : {}) }); ls.set('cola', cola); } // si ya entró, solo falta su código postal
  mostrar('', 'Leído', 'Metiendo a Left on dock...', '', t); try { navigator.vibrate && navigator.vibrate(25); } catch (e) { /* sin vibración */ }
  if (deEquipo && !ls.get('vista', '')) { deEquipo = false; pintarPronto(); } // quien escanea ve lo suyo, salvo que haya elegido Equipo
  setTimeout(() => adelantarZip(t), 900);
  setTimeout(() => { if (actual === t && $('res').className === '' && !$('res').dataset.zip && cola.some((x) => x.t === t)) mostrar('ambar', 'Espera', 'SpeedX está tardando', 'Todavía no confirma que entró.', t); }, 5000);
  pintarCola(); procesar();
}
function pintarCola(txt) { $('cola').textContent = llena ? 'La memoria del celular está llena: baja el Excel y borra datos del navegador.' : cola.length > 3 || txt ? `${cola.length} ${cola.length === 1 ? 'paquete' : 'paquetes'} en espera${txt ? '. ' + txt : ''}` : ''; }
// Si Left on dock se demora, el código postal se muestra antes para que se pueda ir acomodando
async function adelantarZip(t) {
  const x = cola.find((y) => y.t === t); if (!x || x.r || actual !== t || red > Date.now()) return;
  let z = ''; try { z = await buscarZip(t); } catch (e) { return; }
  if (z && actual === t && $('res').className !== 'verde' && $('res').className !== 'rojo' && cola.includes(x)) { mostrar('', z, 'Entrando a Left on dock...', '', t); $('res').dataset.zip = z; }
}
async function ponerZip(t, d, r) {
  let z = ''; try { z = await buscarZip(t); } catch (e) { /* sale como «Sin código postal» */ }
  const f = delDia(d).find((x) => x.t === t); if (f && z) { f.zip = z; guardarDia(d); }
  if (actual === t && $('res').className !== '') mostrarFila({ ...(f || { t }), ...r, zip: z }); if (z) alertaZip(t, z); pintarPronto();
}
// Error de un paquete que ya no es el último: se avisa aparte, para no tapar el código postal del que tiene en la mano
function alertar(x) {
  const a = el('div', 'alerta'), d = el('div'), b = el('button', 'mini', 'Ya lo aparté'); a.dataset.t = x.t;
  d.append(el('b', '', `Aparta ${x.t}`), el('span', '', `${x.estado}. ${x.hacer || ''}`), el('span', 'z', x.zip || '')); b.onclick = () => a.remove(); a.append(d, b); while ($('alertas').childElementCount >= 30) $('alertas').lastElementChild.remove();
  document.querySelectorAll('.alerta').forEach((n) => { if (n.dataset.t === x.t) n.remove(); }); $('alertas').prepend(a);
}
function alertaZip(t, z) { document.querySelectorAll('.alerta').forEach((n) => { if (n.dataset.t === t) n.querySelector('.z').textContent = z; }); }
// Varios paquetes a la vez. Si SpeedX choca porque otra persona escanea al mismo tiempo, ese paquete espera un momento (al azar,
// para que los celulares no vuelvan a coincidir) y los demás siguen.
const MAX = 4, volando = new Set(); let carriles = MAX, calma = 0, red = 0, avisadoRed = false, reloj;
const azar = (a, b) => a + Math.random() * (b - a);
function procesar() {
  clearTimeout(reloj); if (!token || !cola.length) return;
  const ahora = Date.now(); if (red > ahora) { reloj = setTimeout(procesar, red - ahora + 20); return; }
  if (carriles < MAX && ahora > calma) { carriles++; calma = ahora + 2000; }
  // Primero lo último que se escaneó: es lo que la persona tiene en la mano
  for (const x of [...cola].reverse()) { if (volando.size >= carriles) break; if (!volando.has(x.t) && (x.no || 0) <= ahora) uno(x); }
  const libres = cola.filter((x) => !volando.has(x.t)); if (libres.length && volando.size < carriles) reloj = setTimeout(procesar, Math.max(30, Math.min(...libres.map((x) => x.no || 0)) - ahora + 5));
}
async function uno(x) {
  volando.add(x.t); const ini = x.ini ||= Date.now(), con = token;
  try {
    let r = x.r;
    if (!r) {
      try { const d = await leftOnDock(x.t, x.por || nombre); r = { ...Logica.estado(true, d.sortCode || ''), zip: zipDe(d) }; }
      catch (e) { if (e.red || e.sesion || Logica.reintentar(e.message)) throw e; r = { ...Logica.estado(false, e.message), zip: '' }; }
      r.seg = Math.round((Date.now() - ini) / 100) / 10;
    }
    red = 0; if (avisadoRed) { avisadoRed = false; }
    const d = diaDe(x.h), l = delDia(d), f = Logica.guardar(l, { t: x.t, h: x.h, cta: usuario, por: x.por || nombre, ...r }); if (!f.zip) f.zip = r.zip;
    guardarDia(d); const k = cola.indexOf(x); if (k >= 0) cola.splice(k, 1); ls.set('cola', cola);
    if (actual === x.t) mostrarFila({ ...f, ...r, zip: f.zip || 'Buscando...' }); else if (!r.ok) alertar({ ...f, ...r, zip: f.zip });
    if (!f.zip) ponerZip(x.t, d, r);
    sonar(r.ok); pintarPronto();
  } catch (e) {
    if (e.sesion) { if (con === token) pedirEntrada(e.message + ` Hay ${cola.length} en espera, no se pierden.`); }
    else if (e.red) {
      red = Date.now() + azar(3000, 6000); delete x.ini;
      if (!avisadoRed) { avisadoRed = true; const c = cola.find((y) => y.t === actual); if (c) mostrar('ambar', 'En espera', 'Todavía no entró', e.message + ' Se manda solo. Puedes seguir escaneando.', c.t); sonar(false); }
    } else {
      x.n = (x.n || 0) + 1; x.no = Date.now() + azar(100, 350) * Math.min(12, 2 ** (x.n - 1)); carriles = Math.max(2, carriles - 1); calma = Date.now() + 2000;
    }
  } finally { volando.delete(x.t); pintarCola(red > Date.now() ? 'Sin conexión, se mandan solos.' : ''); procesar(); }
}
window.addEventListener('online', () => { red = 0; procesar(); });

// ---------- Lector o teclado ----------
const enfocar = () => { if (!$('app').hidden && $('camara').hidden) $('leer').focus({ preventScroll: true }); };
let espera;
$('leer').oninput = () => { clearTimeout(espera); if ($('leer').getAttribute('inputmode') !== 'none') return; const v = $('leer').value; if (v.trim().length >= 6) espera = setTimeout(() => { if ($('leer').value === v) $('f-leer').requestSubmit(); }, 120); };
$('f-leer').onsubmit = (e) => { e.preventDefault(); clearTimeout(espera); const v = $('leer').value; $('leer').value = ''; recibir(v, $('leer').getAttribute('inputmode') !== 'none'); enfocar(); };
$('teclado').onclick = () => { const on = $('leer').getAttribute('inputmode') === 'none'; $('leer').setAttribute('inputmode', on ? 'text' : 'none'); $('teclado').setAttribute('aria-pressed', String(on)); $('leer').blur(); $('leer').focus(); };

// ---------- Cámara ----------
let flujo = null, ultimo = { t: '', h: 0 }, despierta = null, vuelo = null;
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
function cerrarCamara() { $('pista').textContent = ''; if (flujo) flujo.getTracks().forEach((p) => p.stop()); flujo = null; $('video').srcObject = null; $('camara').hidden = true; $('abrir').hidden = false; if (despierta) despierta.release().catch(() => {}); despierta = null; }
const lector = (img, o) => ZXingWASM.readBarcodes(img, o);
const RAPIDO = { formats: ['Code128'], tryHarder: false, tryRotate: false, tryInvert: false, tryDownscale: false, maxNumberOfSymbols: 3 };
const COMPLETO = { formats: ['Code128', 'QRCode', 'DataMatrix'], tryHarder: true, maxNumberOfSymbols: 4 };
const GIROS = [0, 14, -14, 0, 28, -28];
// Calienta el lector para que la primera lectura no espere
const caliente = () => { vuelo ||= lector(new ImageData(64, 64), COMPLETO).catch(() => { vuelo = null; }); return vuelo; };
async function mirar(mio) {
  const v = $('video'); let vuelta = 0, desde = 0, raro = { t: '', h: 0 }, avisado = true, vacio = 0;
  const pista = (x) => { if ($('pista').textContent !== x) $('pista').textContent = x; };
  while (flujo === mio) {
    if (v.videoWidth && !document.hidden) {
      // Solo se lee lo que está dentro del marco blanco (el video se recorta para llenar la pantalla)
      const c = $('camara').getBoundingClientRect(), m = $('marco').getBoundingClientRect(), esc = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
      const x0 = (v.videoWidth - c.width / esc) / 2 + (m.left - c.left) / esc, y0 = (v.videoHeight - c.height / esc) / 2 + (m.top - c.top) / esc, w = m.width / esc, h = m.height / esc, k = Math.min(1, 1280 / w);
      const W = Math.round(w * k), H = Math.round(h * k); lienzo.width = W; lienzo.height = H;
      const foto = (g) => { ctx.setTransform(1, 0, 0, 1, 0, 0); if (g) { ctx.translate(W / 2, H / 2); ctx.rotate(g * Math.PI / 180); ctx.translate(-W / 2, -H / 2); } ctx.drawImage(v, x0, y0, w, h, 0, 0, W, H); return ctx.getImageData(0, 0, W, H); };
      let leidos = [], img;
      try {
        img = foto(0); leidos = await lector(img, RAPIDO);
        if (!leidos.length) { const g = GIROS[vuelta++ % GIROS.length]; leidos = await lector(g ? foto(g) : img, COMPLETO); }
      } catch (e) { if (flujo === mio) { cerrarCamara(); mostrar('rojo', 'No abrió el lector', 'Revisa el internet y vuelve a tocar el botón.'); } return; }
      if (flujo !== mio) return;
      const ahora = Date.now(), textos = [...new Set(leidos.filter((b) => b.isValid).map((b) => Logica.limpiar(b.text)))], ts = textos.filter(Logica.completo);
      if (ts.length > 1) { pista('Hay dos etiquetas: deja solo una en el marco'); desde = 0; }
      else if (ts.length) {
        const t = ts[0]; pista(''); desde = 0; raro.t = ''; avisado = true; vacio = 0;
        if (t === ultimo.t && ahora - ultimo.h < 3000) ultimo.h = ahora;   // sigue delante de la cámara: no se repite
        else { ultimo = { t, h: ahora }; $('marco').classList.add('leido'); setTimeout(() => $('marco').classList.remove('leido'), 400); recibir(t); }
      } else {
        const barras = textos.length > 0 || Logica.hayBarras(img.data, W, H);
        if (!barras) { vacio ||= ahora; desde = 0; raro.t = ''; if (ahora - vacio > 400) { avisado = false; pista(''); } }
        else {
          vacio = 0; desde ||= ahora; if (ahora - ultimo.h > 4000) avisado = false;
          if (!avisado && ahora - desde > 700) pista('Acércate, enfoca y endereza el código');
          if (textos.length) raro = raro.t === textos[0] ? raro : { t: textos[0], h: ahora };
          if (!avisado && ahora - desde > 1800) {
            avisado = true; $('marco').classList.add('fallo'); setTimeout(() => $('marco').classList.remove('fallo'), 700);
            if (raro.t && ahora - raro.h > 500) { const [a, b] = Logica.problema(raro.t); malLeido(a, b, raro.t); }
            else malLeido('No se leyó bien', 'El código está borroso, tapado, roto, de lado o muy lejos. Acércate, límpialo o prende la luz.', '');
            desde = 0;
          }
        }
      }
    }
    await pausa(15);
  }
}
$('abrir').onclick = abrirCamara; $('cerrar').onclick = () => { cerrarCamara(); };
$('luz').onclick = () => { const on = $('luz').getAttribute('aria-pressed') !== 'true'; flujo && flujo.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).then(() => $('luz').setAttribute('aria-pressed', String(on))).catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (flujo) cerrarCamara(); } else procesar(); });

// ---------- El día ----------
let porPintar = 0;
const pintarPronto = () => { porPintar ||= setTimeout(() => { porPintar = 0; pintar(); }, 250); };
const horaCorta = (ms) => ms ? hora(ms) : '';
let leyendo = 0;
async function verEquipo() {
  const d = dia; if (leyendo > Date.now()) return; leyendo = Date.now() + 10000;
  try { const j = await pedirEquipo({ dia: d }); if (d === dia) equipo = { ...j, h: Date.now() }; } catch (e) { if (d === dia) equipo = { ...(equipo && equipo.dia === d ? equipo : { dia: d, personas: [] }), mal: e.message }; }
  leyendo = 0; if (d !== dia) return verEquipo();
  if (deEquipo) pintar();
}
async function pedirEquipo(p) {
  let r, j; try { r = await fetch(CONEXION + '/equipo', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token }, body: JSON.stringify(p) }); j = await r.json(); } catch (e) { throw new Falla('Sin conexión.'); }
  if (!r.ok || j.error) throw new Falla(j.error || 'No se pudo leer la lista del equipo.'); return j;
}
const elegir = (v) => { deEquipo = v; ls.set('vista', v ? 'equipo' : 'yo'); pintar(); if (v) verEquipo(); };
$('b-yo').onclick = () => elegir(false); $('b-equipo').onclick = () => elegir(true);
// En vivo: cada 3 segundos si se está viendo el día de hoy
setInterval(() => { if (deEquipo && token && !document.hidden && dia === hoy() && Date.now() - (equipo && equipo.h || 0) > (equipo && equipo.personas.reduce((t, x) => t + x.ok, 0) > 5000 ? 9000 : 2500)) verEquipo(); }, 3000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && deEquipo && token) verEquipo(); });
function pintarEquipo() {
  const e = equipo && equipo.dia === dia ? equipo : null, p = e ? e.personas : [], ok = p.reduce((t, x) => t + x.ok, 0), mal = p.reduce((t, x) => t + x.mal, 0);
  $('cifras').replaceChildren(el('b', '', ok), ' en Left on dock, ', el('b', '', mal), ' con error'); $('zips').replaceChildren(); $('excel').disabled = !p.length;
  $('vivo').textContent = !e ? '' : e.mal ? 'Sin conexión con la lista' : dia === hoy() ? 'En vivo · ' + new Date(e.h).toLocaleTimeString('es-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '';
  $('filas').replaceChildren(...p.map((x) => { const f = el('div', 'fila'), d = el('div'); d.append(el('b', 'nom', x.nombre), el('small', '', `${horaCorta(x.desde)} a ${horaCorta(x.hasta)}`)); if (x.mal) d.append(el('small', 'x', `${x.mal} con error`)); f.append(d, el('span', 'z', String(x.ok))); return f; }));
  $('filas').append(el('p', 'vacio', !e ? 'Cargando...' : e.mal ? e.mal + (p.length ? ' Esto es lo último que se leyó.' : '') : p.length ? 'Cada paquete cuenta una vez, para quien lo metió primero.' : 'Todavía no hay paquetes este día.'));
}
function pintar() {
  $('b-yo').setAttribute('aria-pressed', String(!deEquipo)); $('b-equipo').setAttribute('aria-pressed', String(deEquipo));
  $('excel').textContent = deEquipo ? 'Excel del equipo' : 'Mi Excel'; pintarCola();
  if (deEquipo) { $('titulo').textContent = dia === hoy() ? 'Hoy' : 'Otro día'; $('fecha').value = dia; $('fecha').max = hoy(); return pintarEquipo(); }
  $('vivo').textContent = '';
  const l = delDia(dia).filter((x) => !x.por || x.por === nombre), ok = l.filter((x) => x.ok).length, z = {}; l.forEach((x) => { const k = x.zip || 'Sin código'; z[k] = (z[k] || 0) + 1; });
  $('titulo').textContent = dia === hoy() ? 'Hoy' : 'Otro día'; $('fecha').value = dia; $('fecha').max = hoy(); $('excel').disabled = !l.length;
  $('cifras').replaceChildren(el('b', '', ok), ' en Left on dock, ', el('b', '', l.length - ok), ' con error');
  if (filtro && !z[filtro]) filtro = '';
  $('zips').replaceChildren(...Object.entries(z).sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => { const b = el('button'); b.append(el('b', '', k), ' · ' + n); b.setAttribute('aria-pressed', String(filtro === k)); b.onclick = () => { filtro = filtro === k ? '' : k; pintar(); }; return b; }));
  const ver = l.filter((x) => !filtro || (x.zip || 'Sin código') === filtro);
  $('filas').replaceChildren(...ver.slice(0, 150).map((x) => { const f = el('div', 'fila'), d = el('div'); d.append(el('b', '', x.t), el('small', x.ok ? '' : 'x', x.estado + (x.ruta ? ' · ' + x.ruta : ''))); if (x.msg) d.append(el('small', '', 'SpeedX: ' + x.msg)); f.append(el('span', 'z', x.zip || '—'), d, el('time', '', hora(x.h))); return f; }));
  if (!l.length) $('filas').append(el('p', 'vacio', dia === hoy() ? 'Todavía no hay paquetes este día.' : 'Este celular guarda 3 días. Para ver más atrás toca Equipo.')); else if (ver.length > 150) $('filas').append(el('p', 'vacio', `Y ${ver.length - 150} más. Salen todos en el Excel.`));
  pintarCola();
}
$('fecha').onchange = () => { dia = $('fecha').value || hoy(); filtro = ''; pintar(); if (deEquipo) verEquipo(); };
let diaVisto = hoy(); setInterval(() => { const h = hoy(); if (h !== diaVisto) { if (dia === diaVisto) { dia = h; if (token) pintar(); } diaVisto = h; } }, 30000);
try { const lim = diaDe(Date.now() - DIAS * 864e5); for (const k of Object.keys(localStorage)) { const m = k.match(/^esc_dia_(.+)$/); if (m && m[1] < lim) localStorage.removeItem(k); } } catch (e) { /* nada */ }
let lib;
const excelJs = () => window.ExcelJS ? Promise.resolve() : (lib ||= new Promise((ok, mal) => { const g = document.createElement('script'); g.src = '../pda/vendor/exceljs.min.js'; g.onload = ok; g.onerror = () => { lib = null; mal(new Error('No se pudo preparar el Excel. Revisa el internet.')); }; document.head.append(g); }));
$('excel').onclick = async () => {
  const b = $('excel'), todos = deEquipo, d0 = dia; b.disabled = true; b.textContent = 'Preparando...'; let malo = '';
  try {
    const l = todos ? (await pedirEquipo({ dia: d0, filas: true })).filas.map((x) => { const e = Logica.estado(!!x.ok, x.ok ? x.ruta : x.msg); return { ...e, h: x.hora, t: x.tracking, zip: x.zip, por: x.nombre, veces: x.veces, cta: x.cuenta }; })
      : delDia(d0).filter((x) => !x.por || x.por === nombre).map((x) => ({ ...x, por: x.por || nombre })).sort((p, q) => p.h - q.h);
    if (!l.length) throw new Error('No hay paquetes ese día.');
    await excelJs(); const wb = new ExcelJS.Workbook();
    const hoja = (n, cols, filas, total) => {
      const s = wb.addWorksheet(n, { views: [{ state: 'frozen', ySplit: 1 }] }); s.columns = cols.map(([header, width]) => ({ header, width })); s.addRows(filas);
      s.autoFilter = { from: { row: 1, column: 1 }, to: { row: filas.length + 1, column: cols.length } };
      if (total) s.addRow(cols.map((c, i) => i === 0 ? 'TOTAL' : total.includes(i) ? { formula: `SUM(${s.getColumn(i + 1).letter}2:${s.getColumn(i + 1).letter}${filas.length + 1})`, result: filas.reduce((t, f) => t + (f[i] || 0), 0) } : ''));
      const letra = { name: 'Arial', size: 11 }, lugar = { vertical: 'top', wrapText: true }; s.eachRow((r) => { r.font = letra; if (filas.length < 3000) r.alignment = lugar; }); if (total) s.lastRow.font = { name: 'Arial', size: 11, bold: true };
      s.getRow(1).eachCell((c) => { c.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A8A' } }; });
    };
    const P = new Map(); l.forEach((x) => { const k = x.por.toLowerCase(), p = P.get(k) || { n: x.por, ok: 0, mal: 0, a: x.h, b: x.h, z: {} }; x.ok ? p.ok++ : p.mal++; p.a = Math.min(p.a, x.h); p.b = Math.max(p.b, x.h); if (x.ok) p.z[x.zip || 'Sin código'] = (p.z[x.zip || 'Sin código'] || 0) + 1; P.set(k, p); });
    const gente = [...P.values()].sort((p, q) => q.ok - p.ok), zips = [...new Set(l.filter((x) => x.ok).map((x) => x.zip || 'Sin código'))].sort();
    hoja('Por persona', [['Persona', 28], ['En Left on dock', 17], ['Con error', 12], ['Escaneados', 13], ['Primero', 12], ['Último', 12]], gente.map((p) => [p.n, p.ok, p.mal, p.ok + p.mal, hora(p.a), hora(p.b)]), [1, 2, 3]);
    if (zips.length) hoja('Por código postal', [['Código postal', 16], ...gente.map((p) => [p.n, 16]), ['Total', 11]], zips.map((z) => [z, ...gente.map((p) => p.z[z] || 0), gente.reduce((t, p) => t + (p.z[z] || 0), 0)]), gente.map((p, i) => i + 1).concat(gente.length + 1));
    hoja('Paquetes', [['Hora', 11], ['Persona', 24], ['Tracking', 28], ['Código postal', 14], ['Left on dock', 13], ['Estado', 26], ['Ruta', 10], ['Respuesta de SpeedX', 55], ['Veces', 8], ['Cuenta', 18]], l.map((x) => [hora(x.h), x.por, x.t, x.zip, x.ok ? 'Sí' : 'No', x.estado, x.ruta, x.msg || x.codigo, x.veces || 1, x.cta]));
    const archivo = `escaner_${todos ? 'equipo' : nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_')}_${d0}.xlsx`, datos = new File([await wb.xlsx.writeBuffer()], archivo, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(datos); a.download = archivo; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  } catch (e) { malo = e.message; }
  pintar(); if (malo) $('cola').textContent = malo;
};
// Quien ya estaba adentro sin nombre tiene que ponerlo una vez
token && nombre ? abrirApp() : pedirEntrada();
