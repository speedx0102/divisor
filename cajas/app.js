const $ = (id) => document.getElementById(id);
const el = (tipo, clase, texto) => { const e = document.createElement(tipo); if (clase) e.className = clase; if (texto !== undefined) e.textContent = texto; return e; };
const cortaDe = (f) => `${+f.slice(8)} ${MESES[f.slice(5, 7) - 1]}`;
const mil = (n) => n.toLocaleString('en-US');
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const COLORES = ['#1d4ed8', '#b45309', '#0f766e', '#7e22ce', '#be123c', '#3f6212', '#334155'];
const DIAS_ATRAS = 30, MAX_DIAS = 31, TZ = 'America/Chicago';
const dos = (x) => String(x).padStart(2, '0');
const dia = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const otroDia = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
const enMano = (s) => !/^(OUT_FOR_DELIVERY|DELIVERED)/.test(s || ''); // todavía no ha salido
let ciudad = guardado.get('cajas_ciudad') || 'HSV', rutas = [], cajas = [], paquetes = new Map(), dondeEsta = new Map(), ocupado = false, dia0 = '', dia1 = '', turno = 0;

// CTN-98-FR-M-261221-ATL-HSV-HSV004-7 -> caja HSV004-7 del 21 de diciembre, de Atlanta
function leerCaja(no) {
  const m = String(no).match(/-(\d{2})(\d{2})(\d{2})-([A-Z0-9]+)-([A-Z0-9]+)-([A-Z0-9]+)-(\d+)$/);
  if (!m) return { no, corto: no, fecha: '', dia: '?', mes: '', origen: '', area: '' };
  return { no, corto: `${m[6]}-${m[7]}`, fecha: `20${m[1]}-${m[2]}-${m[3]}`, dia: String(+m[3]), mes: MESES[m[2] - 1], origen: m[4], destino: m[5], area: m[6] };
}

// ---- Memoria de cajas ya leídas: el contenido de un lote cerrado no cambia ----
const base = new Promise((ok, mal) => { const r = indexedDB.open('aflex-cajas', 1); r.onupgradeneeded = () => r.result.createObjectStore('cajas'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
const tienda = async (modo, f) => { const t = (await base).transaction('cajas', modo), r = f(t.objectStore('cajas')); return new Promise((ok, mal) => { t.oncomplete = () => ok(r && r.result); t.onerror = () => mal(t.error); }); };
const recordar = (k) => tienda('readonly', (s) => s.get(k)).catch(() => null);
const guardar = (k, v) => tienda('readwrite', (s) => s.put(v, k)).catch(() => {});
const olvidar = async (vigentes) => { const ks = await tienda('readonly', (s) => s.getAllKeys()).catch(() => []); const viejas = ks.filter((k) => k.startsWith(ciudad + '|') && !vigentes.has(k)); if (viejas.length) await tienda('readwrite', (s) => { viejas.forEach((k) => s.delete(k)); }).catch(() => {}); };

function decir(texto, mal) { $('estado').textContent = texto; $('estado').className = mal ? 'mal' : ''; }
function avance(texto, i, n) { decir(texto); $('barra').hidden = false; if (n) { $('barra').max = n; $('barra').value = i; } else $('barra').removeAttribute('value'); }
async function enGrupo(lista, cuantos, f) { let i = 0; await Promise.all(Array.from({ length: cuantos }, async () => { while (i < lista.length) { const k = i++; await f(lista[k]); } })); }

// ---- Rutas ----
async function cargarRutas() {
  const desde = $('desde').value, hasta = $('hasta').value; if (!desde || !hasta) return;
  const mio = ++turno;
  dia0 = desde; dia1 = hasta; rutas = []; pintarRutas(); limpiar();
  if (hasta > otroDia(desde, MAX_DIAS - 1)) { $('barra').hidden = true; return decir(`Elige ${MAX_DIAS} días o menos.`, true); }
  avance('Cargando las rutas de SpeedX...');
  try {
    const r = await SX.rutas(ciudad, desde, hasta);
    if (mio !== turno) return;
    rutas = r.filter((f) => (f.asignados > 0 || f.total > 0) && f.fecha >= desde && f.fecha <= hasta)
      .map((f) => ({ ...f, area: areaDe(f.ruta), quien: nombrePropio(f.conductor) || (f.sinFinalizar ? 'Lote sin finalizar' : 'Sin conductor'), marcada: false }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.area.localeCompare(b.area) || !a.conductor - !b.conductor || a.quien.localeCompare(b.quien));
    decir(rutas.length ? 'Marca las rutas que van a cargar y toca «Buscar cajas».' : 'No hay rutas en esas fechas.');
  } catch (e) { if (mio === turno) fallo(e); }
  if (mio === turno) { $('barra').hidden = true; pintarRutas(); }
}
function pintarRutas() {
  const cont = $('rutas'), alto = cont.scrollTop; cont.replaceChildren();
  let puesto = '', revisarDia;
  for (const grupoDia of [...new Set(rutas.map((r) => r.fecha + '|' + r.area))]) {
    const [fecha, area] = grupoDia.split('|');
    if (fecha !== puesto) { puesto = fecha; const n = rutas.filter((r) => r.fecha === fecha).length; const delDia = rutas.filter((r) => r.fecha === fecha), con = delDia.filter((r) => r.conductor), g = con.length ? con : delDia;
      const cd = el('label', 'dia-ruta'), td = el('input'); td.type = 'checkbox'; cd.append(td, el('span', '', `${cortaDe(fecha)} (${n} ${n === 1 ? 'ruta' : 'rutas'})`)); cont.append(cd);
      td.onchange = () => { delDia.forEach((r) => { r.marcada = td.checked && g.includes(r); }); pintarRutas(); };
      revisarDia = () => { td.checked = g.every((r) => r.marcada); td.indeterminate = !td.checked && delDia.some((r) => r.marcada); }; }
    const alDia = revisarDia;
    const l = rutas.filter((r) => r.fecha === fecha && r.area === area), cab = el('label', 'area'), todo = el('input'); todo.type = 'checkbox';
    const asignadas = l.filter((r) => r.conductor), grupo = asignadas.length ? asignadas : l;
    const revisar = () => { todo.checked = grupo.every((r) => r.marcada); todo.indeterminate = !todo.checked && l.some((r) => r.marcada); alDia(); };
    cab.append(todo, el('span', '', area)); cont.append(cab);
    const hijos = l.map((r) => {
      const f = el('label', 'ruta'), c = el('input'), t = el('span', '', r.quien); c.type = 'checkbox'; c.checked = r.marcada;
      t.append(el('small', '', r.ruta.replace(/-batch\d+/, ''))); f.title = r.ruta;
      f.append(c, t, el('b', 'num', mil(r.total ?? r.asignados))); cont.append(f);
      c.onchange = () => { r.marcada = c.checked; revisar(); boton(); };
      return [r, c];
    });
    // Marcar el área toma las rutas con conductor; las demás se marcan a mano
    todo.onchange = () => { hijos.forEach(([r, c]) => { r.marcada = todo.checked && grupo.includes(r); c.checked = r.marcada; }); revisar(); boton(); };
    revisar();
  }
  cont.scrollTop = alto; boton();
}
function boton() {
  const m = rutas.filter((r) => r.marcada).length;
  $('buscar').disabled = ocupado || !m; $('buscar').textContent = ocupado ? 'Buscando...' : m ? `Buscar cajas (${m} ${m === 1 ? 'ruta' : 'rutas'})` : 'Elige una ruta';
  $('desde').disabled = $('hasta').disabled = $('ciudad').disabled = ocupado; $('rutas').inert = ocupado;
}
// Con rutas viejas se miran también las cajas de los 14 días anteriores a la primera
const desdeCajas = (hoy) => [otroDia(hoy, -DIAS_ATRAS), otroDia(dia0, -14)].sort()[0];
function vistaDe(v) { document.body.className = v; }
function fallo(e) { if (e.sesion) return pedirEntrada(e.message); decir(e.message, true); vistaDe('solo-rutas'); }
function limpiar() { vistaDe('solo-rutas'); cajas = []; paquetes = new Map(); $('resumen').hidden = $('escaner').hidden = $('aviso').hidden = true; $('lista').replaceChildren(); }

// ---- Buscar la caja física de cada paquete ----
async function buscar() {
  const elegidas = rutas.filter((r) => r.marcada); if (!elegidas.length || ocupado) return;
  ocupado = true; boton(); limpiar();
  vistaDe('solo-cajas');
  try {
    let i = 0; const nuevos = new Map();
    avance('Leyendo los paquetes de las rutas...', 0, elegidas.length);
    await enGrupo(elegidas, 4, async (r) => {
      for (const [t, estado] of await SX.paquetesDeRuta(r.id)) {
        const k = t.toUpperCase(), a = nuevos.get(k);
        // Un paquete puede salir en rutas de varios días: cuenta una vez, en la más nueva
        if (!a || r.fecha > a.fecha || (r.fecha === a.fecha && r.id > a.rutaId)) nuevos.set(k, { tracking: t, estado, quien: r.quien, ruta: r.ruta, area: r.area, fecha: r.fecha, rutaId: r.id });
      }
      avance('Leyendo los paquetes de las rutas...', ++i, elegidas.length);
    });
    const hoy = dia(new Date()), todas = await SX.cajas(ciudad, desdeCajas(hoy), otroDia(hoy, 1));
    const cerradas = todas.cerradas.filter((c) => c.cuantos !== 0), abiertas = todas.abiertas.filter((c) => c.cuantos !== 0);
    // La caja de cada paquete es la última a la que se escaneó: de Atlanta o MIX del almacén
    const lugar = new Map(), anotar = (no, l) => l.forEach(([t, h]) => { const k = t.toUpperCase(), a = lugar.get(k); if (!a || h > a[1]) lugar.set(k, [no, h]); });
    const vigentes = new Set(), total = cerradas.length + abiertas.length; let n = 0;
    await enGrupo([...cerradas, ...abiertas.map((c) => ({ ...c, lote: null }))], 5, async (c) => {
      const k = `${ciudad}|${c.lote}|${c.no}`; let l = null;
      if (c.lote) { vigentes.add(k); l = await recordar(k); }
      if (!l) { l = (await SX.paquetesDeCaja(c.no, c.lote)).map(([t, h]) => [t, h]); if (c.lote) await guardar(k, l); }
      anotar(c.no, l);
      avance('Revisando qué hay en cada caja. La primera vez tarda unos minutos.', ++n, total);
    });
    olvidar(vigentes);
    const porCaja = new Map();
    for (const p of nuevos.values()) { p.caja = (lugar.get(p.tracking.toUpperCase()) || [''])[0]; (porCaja.get(p.caja) || porCaja.set(p.caja, []).get(p.caja)).push(p); }
    const lista = [...porCaja].map(([no, l]) => ({ ...leerCaja(no), no, paquetes: l, otros: null })); let c = 0;
    // Cuántos hay en la caja que NO van en estas rutas y siguen sin salir
    await enGrupo(lista.filter((x) => x.no), 5, async (x) => {
      try { x.otros = (await SX.paquetesDeCaja(x.no)).filter(([t, , s]) => enMano(s) && !nuevos.has(t.toUpperCase()) && (lugar.get(t.toUpperCase()) || [x.no])[0] === x.no).length; }
      catch (e) { if (e.sesion) throw e; x.otros = null; }
      avance('Contando lo que se queda en cada caja...', ++c, lista.length);
    });
    cajas = lista.sort((a, b) => !a.no - !b.no || a.fecha.localeCompare(b.fecha) || a.corto.localeCompare(b.corto, 'es', { numeric: true }));
    paquetes = nuevos; dondeEsta = lugar;
    decir(''); $('resumen').hidden = $('escaner').hidden = false; pintarCajas(); $('leer').focus();
  } catch (e) { limpiar(); fallo(e); }
  $('barra').hidden = true; ocupado = false; boton();
}

// ---- Lo que ya se apartó, guardado en esta computadora: paquetes por fecha de su ruta, cajas por rango ----
const leerJson = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const leerSet = (k) => new Set(leerJson(k) || []);
const llavePaq = (f) => `hecho|${ciudad}|${f}`, llaveCajas = () => `listas|${ciudad}|${dia0}|${dia1}`;
const viejo = (f) => leerJson(`apartado|${ciudad}|${f}`) || { p: [], c: [] }; // formato anterior: un día junto con el siguiente
function leerHecho() {
  const dias = new Map(), del = (f) => dias.get(f) || dias.set(f, new Set([...leerSet(llavePaq(f)), ...viejo(f).p, ...viejo(otroDia(f, -1)).p])).get(f);
  return { ya: (p) => del(p.fecha).has(p.tracking), c: leerJson(llaveCajas()) || dia1 !== otroDia(dia0, 1) ? leerSet(llaveCajas()) : new Set(viejo(dia0).c) };
}
function anotarHecho(k, s) {
  const limite = [dia(new Date(Date.now() - 7 * 864e5)), dia0].sort()[0]; // nunca borra lo del rango abierto
  for (const x of Object.keys(localStorage)) if (/^(apartado|hecho|listas)\|/.test(x) && x.split('|')[2] < limite) localStorage.removeItem(x);
  localStorage.setItem(k, JSON.stringify([...s]));
}

const visibles = (c) => $('faltan').checked ? c.paquetes.filter((p) => enMano(p.estado)) : c.paquetes;
const reparto = (l) => { const m = {}; l.forEach((p) => { m[p.quien] = (m[p.quien] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
function pintarCajas() {
  const abiertas = new Set([...document.querySelectorAll('.caja details[open]')].map((d) => d.dataset.no));
  const h = leerHecho(), cont = $('lista'), dias = [...new Set(cajas.map((c) => c.fecha))]; cont.replaceChildren();
  const ver = cajas.map((c) => [c, visibles(c)]).filter(([, l]) => l.length), total = ver.reduce((t, [, l]) => t + l.length, 0);
  const cif = $('cifras'); cif.replaceChildren(el('b', '', mil(ver.filter(([c]) => c.no).length)), ' cajas, ', el('b', '', mil(total)), ' paquetes para apartar');
  const ap = ver.reduce((t, [, l]) => t + l.filter((p) => h.ya(p)).length, 0); if (ap) cif.append(`, ${mil(ap)} ya apartados`);
  for (const [c, l] of ver) {
    const f = el('article', 'caja' + (h.c.has(c.no) ? ' hecha' : '')), fe = el('div', 'fecha'); fe.style.background = c.no ? COLORES[dias.indexOf(c.fecha) % COLORES.length] : '#6b7280';
    fe.append(el('b', '', c.no ? c.dia : '?'), el('i', '', c.mes || ''));
    const nom = el('div', 'nombre'); nom.append(el('b', '', c.no ? c.corto : 'Sin caja'), el('small', '', c.no || `No aparece en ninguna caja desde el ${cortaDe(desdeCajas(dia(new Date())))}`));
    const hechos = l.filter((p) => h.ya(p)).length, cu = el('div', 'cuenta'); cu.append(el('b', '', mil(l.length)), ' para apartar');
    if (hechos) cu.append(el('small', '', `${mil(hechos)} apartados`));
    if (c.no && c.otros !== null) cu.append(el('small', '', c.otros ? `${mil(c.otros)} se quedan en la caja` : 'Según SpeedX, va todo lo que queda'));
    const q = el('div', 'quien'); reparto(l).forEach(([n, k]) => { const s = el('span', '', n + ' '); s.append(el('b', '', k)); q.append(s); });
    const lb = el('label'), ck = el('input'); ck.type = 'checkbox'; ck.checked = h.c.has(c.no); lb.append(ck, 'Lista');
    ck.onchange = () => { const x = leerHecho().c; ck.checked ? x.add(c.no) : x.delete(c.no); anotarHecho(llaveCajas(), x); f.classList.toggle('hecha', ck.checked); };
    const d = el('details'), dt = el('div', 'trk'); d.dataset.no = c.no; d.append(el('summary', '', 'Ver trackings'), dt);
    const llenar = () => { if (d.open && !dt.childElementCount) [...l].sort((a, b) => a.quien.localeCompare(b.quien)).forEach((p) => dt.append(el('div', h.ya(p) ? 'ok' : '', `${h.ya(p) ? '✓ ' : ''}${p.tracking} ${p.quien.split(' ')[0]}`))); };
    d.ontoggle = llenar; if (abiertas.has(c.no)) { d.open = true; llenar(); }
    f.append(fe, nom, cu, q, lb, d); cont.append(f);
  }
}

// ---- Escáner ----
let audio;
function sonar(bien) { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = bien ? 880 : 200; g.gain.value = 0.15; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (bien ? 0.12 : 0.45)); } catch (e) { /* sin sonido */ } try { navigator.vibrate && navigator.vibrate(bien ? 60 : [300, 80, 300]); } catch (e) { /* sin vibración */ } }
// Lee el código aunque el lector traiga otros signos
// Tracking completo, también los que terminan en letra (SPXBOS126915403848R, USPDPPS0000079124N). Si no calza, como antes.
const COMPLETO = /(?:^|[^A-Z0-9])(SPX[A-Z]{3}(?:\d{18}|\d{12})[A-Z]?|YWE\d{14}|GRO\d{8}|[A-Z]{7}\d{10}[A-Z])(?![A-Z0-9])/;
const limpiarCodigo = (v) => { const s = v.toUpperCase().trim(), c = s.match(COMPLETO); if (c) return c[1]; const m = s.match(/SPX[A-Z]{3}\d{6,}/) || s.match(/[A-Z]{2,6}\d{8,}/); return m && !paquetes.has(s) ? m[0] : s; };
let espera; // lectores que no mandan Enter
$('leer').oninput = () => { clearTimeout(espera); if ($('leer').getAttribute('inputmode') !== 'none') return; const v = $('leer').value; if (v.trim().length >= 12) espera = setTimeout(() => { if ($('leer').value === v) $('escaner').requestSubmit(); }, 120); };
$('teclado').onclick = () => { const on = $('leer').getAttribute('inputmode') === 'none'; $('leer').setAttribute('inputmode', on ? 'text' : 'none'); $('teclado').setAttribute('aria-pressed', String(on)); $('leer').blur(); $('leer').focus(); };
$('escaner').onsubmit = (e) => {
  e.preventDefault(); clearTimeout(espera); const t = limpiarCodigo($('leer').value); $('leer').value = ''; $('leer').focus(); if (!t) return;
  const a = $('aviso'), p = paquetes.get(t); a.hidden = false;
  const caja = (no) => { const c = leerCaja(no); return `Caja ${c.corto} del ${c.dia} ${c.mes}`; };
  if (!p) { const d = dondeEsta.get(t); a.className = 'no'; a.textContent = 'NO va en estas rutas'; a.append(el('small', '', t + (d ? ` · ${caja(d[0])}` : ''))); return sonar(false); }
  const h = leerHecho(), ya = h.ya(p); if (!ya) anotarHecho(llavePaq(p.fecha), leerSet(llavePaq(p.fecha)).add(p.tracking));
  a.className = ya ? 'ya' : 'si'; a.textContent = `${ya ? 'Ya lo apartaste: ' : ''}${p.quien}`;
  a.append(el('small', '', `${p.tracking} · ${p.ruta.replace(/-batch\d+/, '')}${p.caja ? ' · ' + caja(p.caja) : ''}`)); sonar(true); pintarCajas();
};

// ---- Excel ----
let lib;
const excelJs = () => window.ExcelJS ? Promise.resolve() : (lib ||= new Promise((ok, mal) => { const g = document.createElement('script'); g.src = '../pda/vendor/exceljs.min.js'; g.onload = ok; g.onerror = () => { lib = null; mal(new Error('No se pudo preparar el Excel. Revisa el internet.')); }; document.head.append(g); }));
function bajar(datos, nombre) { const a = document.createElement('a'), h = new Date().toLocaleTimeString('en-GB', { timeZone: TZ }).slice(0, 5).replace(':', ''); a.href = URL.createObjectURL(new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = `${nombre}_${ciudad}_${dia0}${dia1 === dia0 ? '' : '_a_' + dia1}_${h}.xlsx`; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000); }
const conBoton = (b, f) => async () => { const t = b.textContent; b.disabled = true; b.textContent = 'Preparando...'; try { await excelJs(); await f(); } catch (e) { fallo(e); } b.disabled = false; b.textContent = t; };
$('excel-c').onclick = conBoton($('excel-c'), async () => {
  const filas = (await SX.rutas(ciudad, dia0, dia1)).filter((r) => r.fecha >= dia0 && r.fecha <= dia1), ahora = new Date();
  const momento = dia(ahora).split('-').reverse().join('/') + ' ' + ahora.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).toLowerCase();
  bajar((await armarExcel(ExcelJS, { ciudad, filas, hoy: dia0, manana: dia1, rango: dia1 !== otroDia(dia0, 1), momento })).datos, 'Conductores');
});
$('excel').onclick = conBoton($('excel'), async () => {
  const libro = new ExcelJS.Workbook(), cab = { font: { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A2A78' } } };
  const hoja = (n, cols, filas) => { const s = libro.addWorksheet(n, { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    s.columns = cols.map(([header, width]) => ({ header, width })); s.addRows(filas); s.eachRow((r) => { r.font = { name: 'Arial', size: 11 }; r.alignment = { vertical: 'top', wrapText: true }; }); s.getRow(1).eachCell((c) => Object.assign(c, cab)); s.autoFilter = { from: { row: 1, column: 1 }, to: { row: filas.length + 1, column: cols.length } }; return s; };
  const ver = cajas.map((c) => [c, visibles(c)]).filter(([, l]) => l.length), f = (c) => c.fecha ? new Date(c.fecha + 'T00:00:00Z') : '';
  const a = hoja('Cajas', [['Fecha de la caja', 18], ['Caja', 14], ['Nombre completo', 42], ['Para apartar', 14], ['Se quedan', 12], ['Conductores', 70]], ver.map(([c, l]) => [f(c), c.no ? c.corto : 'Sin caja', c.no, l.length, c.otros, reparto(l).map((x) => x.join(' ')).join(', ')]));
  const b = hoja('Paquetes', [['Tracking', 28], ['Conductor', 32], ['Fecha de la ruta', 18], ['Ruta', 44], ['Fecha de la caja', 18], ['Caja', 14], ['Nombre completo', 42], ['Ya escaneado', 14]], ver.flatMap(([c, l]) => l.map((p) => [p.tracking, p.quien, f(p), p.ruta, f(c), c.no ? c.corto : 'Sin caja', c.no, enMano(p.estado) ? 'No' : 'Sí'])));
  a.getColumn(1).numFmt = b.getColumn(3).numFmt = b.getColumn(5).numFmt = 'dd/mm/yyyy'; a.getColumn(1).alignment = b.getColumn(3).alignment = b.getColumn(5).alignment = { horizontal: 'left', vertical: 'top' };
  bajar(await libro.xlsx.writeBuffer(), 'Cajas');
});
$('imprimir').onclick = () => window.print();
$('faltan').onchange = pintarCajas; $('buscar').onclick = buscar; 
// Las dos fechas se mantienen en orden: si una cruza a la otra, la arrastra
$('desde').onchange = () => { if ($('desde').value > $('hasta').value) $('hasta').value = $('desde').value; cargarRutas(); };
$('hasta').onchange = () => { if ($('hasta').value && $('hasta').value < $('desde').value) $('desde').value = $('hasta').value; cargarRutas(); };

// ---- Entrar ----
function pedirEntrada(msg) { guardado.del('token'); turno++; $('app').hidden = $('ciudad').hidden = $('salir').hidden = true; $('login').hidden = false; $('usuario').value = guardado.get('usuario') || ''; $('login-mal').textContent = msg || ''; }
function abrir() { $('login').hidden = true; $('app').hidden = $('ciudad').hidden = $('salir').hidden = false; $('ciudad').value = ciudad; if (!$('desde').value || !$('hasta').value) { $('desde').value = dia(new Date()); $('hasta').value = otroDia(dia(new Date()), 1); } // también mañana: muchas se cargan hoy
  cargarRutas(); }
$('login').onsubmit = async (e) => { e.preventDefault(); const b = $('login').querySelector('button'); b.disabled = true; b.textContent = 'Entrando...'; $('login-mal').textContent = ''; try { await SX.entrar($('usuario').value, $('clave').value); $('clave').value = ''; abrir(); } catch (x) { $('login-mal').textContent = x.message; } b.disabled = false; b.textContent = 'Entrar'; };
$('salir').onclick = () => pedirEntrada();
$('ciudad').onchange = () => { ciudad = $('ciudad').value; guardado.set('cajas_ciudad', ciudad); cargarRutas(); };
$('volver').onclick = () => vistaDe('solo-rutas');
window.addEventListener('storage', (e) => { if (e.key === 'token' && e.newValue && !$('login').hidden) abrir(); });
guardado.get('token') ? abrir() : pedirEntrada();
