// Arma el Excel. Recibe las rutas tal como las da SpeedX.
const limpio = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const nombrePropio = (t) => limpio(t).toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const areaDe = (ruta) => (String(ruta).match(/(?:^|-)([A-Z]{2,4}\d{3}[A-Z]?)-/i) || (/-MIX/i.test(ruta) ? [, 'MIX'] : [, 'Sin área']))[1].toUpperCase();
const ESTADOS = { LOADING: 'Cargando', PRE_LOADING: 'Por cargar', ACCEPTED: 'Aceptada, sin cargar', ASSIGNED_TO_FLEET: 'Sin conductor', DELIVERING: 'En ruta' };
const noHaSalido = (e) => /LOAD|ACCEPT|ASSIGN|CREAT|PEND|NEW/.test(e || '');

function preparar(filas, ciudad) {
  return filas.map((f) => {
    const salio = !noHaSalido(f.estado);
    const asignados = Number(f.asignados ?? f.total) || 0;
    let compania = limpio(f.compania);
    if (ciudad && compania.toUpperCase().startsWith(ciudad.toUpperCase() + ' ')) compania = compania.slice(ciudad.length + 1);
    return { area: areaDe(f.ruta), conductorId: f.conductorId, conductor: nombrePropio(f.conductor), compania: compania.toUpperCase(),
      ruta: limpio(f.ruta), fecha: f.fecha, estado: f.sinFinalizar ? 'Lote sin finalizar' : (ESTADOS[f.estado] || limpio(f.estado)),
      asignados, lleva: salio ? Number(f.total) || 0 : null };
  });
}

async function armarExcel(ExcelJS, { ciudad, filas, hoy, manana, rango: porRango, momento }) {
  const todas = preparar(filas, ciudad);
  const con = todas.filter((r) => r.conductor), sin = todas.filter((r) => !r.conductor && r.asignados > 0);
  // Dos personas distintas con el mismo nombre no se deben sumar juntas
  const ids = {};
  con.forEach((r) => { (ids[r.conductor] ||= new Set()).add(r.conductorId); });
  con.forEach((r) => { if (ids[r.conductor].size > 1) r.conductor += ` (${r.conductorId})`; });
  con.sort((a, b) => a.area.localeCompare(b.area) || a.conductor.localeCompare(b.conductor) || a.fecha.localeCompare(b.fecha));
  sin.sort((a, b) => (a.estado === 'Lote sin finalizar') - (b.estado === 'Lote sin finalizar') || a.area.localeCompare(b.area) || b.asignados - a.asignados);

  const libro = new ExcelJS.Workbook();
  const AZUL = 'FF0A2A78', CLARO = 'FFDCE6F7';
  const NUM = '#,##0;-#,##0;"-"';
  const corta = (f) => f.split('-').reverse().slice(0, 2).join('/');
  const nota = `Fuente: SpeedX POS, Ruta de Entrega, ${momento}.`;
  const hoja = (nombre, titulo, sub, anchos, paisaje) => {
    const h = libro.addWorksheet(nombre, { views: [{ showGridLines: false }], pageSetup: { orientation: paisaje ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    anchos.forEach((w, i) => { h.getColumn(i + 1).width = w; });
    h.getCell('A1').value = titulo; h.getCell('A1').font = { name: 'Arial', size: 16, bold: true, color: { argb: AZUL } };
    h.getCell('A2').value = sub; h.getCell('A2').font = { name: 'Arial', size: 10, color: { argb: 'FF555555' } };
    return h;
  };
  const fila = (h, n, vals, tipo, nums) => vals.forEach((v, i) => {
    const c = h.getCell(n, i + 1); c.value = v;
    c.font = { name: 'Arial', size: 11, bold: !!tipo, color: { argb: tipo === 'cab' ? 'FFFFFFFF' : 'FF000000' } };
    c.border = { bottom: { style: 'thin', color: { argb: 'FFD0D5DD' } } };
    if (tipo) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tipo === 'cab' ? AZUL : CLARO } };
    const num = nums.includes(i + 1);
    if (num) c.numFmt = NUM;
    c.alignment = { vertical: 'middle', horizontal: num ? 'right' : 'left', indent: !num && nums.includes(i) ? 2 : 0 };
  });
  const suma = (l, k) => l.reduce((t, r) => t + (r[k] || 0), 0);

  const H = hoja('Conductores', `Conductores y paquetes por área - ${ciudad}${porRango ? ` - ${corta(hoy)}${manana === hoy ? '' : ` al ${corta(manana)}`}` : ''}`, nota + ' "Se lleva" aparece cuando el conductor ya salió a ruta.', [24, 34, 24, 17, 16, 14, 18, 26], true);
  const R = hoja('Rutas', 'Rutas con conductor', nota, [11, 34, 24, 46, 17, 22, 13, 13], true);
  const S = hoja('Sin conductor', 'Rutas sin conductor asignado', nota + ' No están sumadas en la hoja Conductores.', [11, 40, 22, 13], false);

  fila(R, 4, ['Área', 'Conductor', 'Compañía', 'Ruta en SpeedX', 'Fecha de entrega', 'Estado', 'Asignados', 'Se lleva'], 'cab', [7, 8]);
  con.forEach((r, i) => {
    fila(R, 5 + i, [r.area, r.conductor, r.compania, r.ruta, new Date(r.fecha + 'T00:00:00Z'), r.estado, r.asignados, r.lleva], null, [7, 8]);
    R.getCell(5 + i, 5).numFmt = 'dd/mm/yyyy';
  });
  const fin = 4 + Math.max(con.length, 1);
  R.autoFilter = `A4:H${fin}`; R.views = [{ state: 'frozen', ySplit: 4, showGridLines: false }];

  const cab = ['Área', 'Conductor', 'Compañía', `Asignados ${corta(hoy)}`, `Se lleva ${corta(hoy)}`, 'Diferencia', `Asignados ${corta(manana)}`, 'Estado hoy'], N = [4, 5, 6, 7];
  if (porRango) cab.splice(3, 5, 'Asignados', 'Se lleva', 'Diferencia', 'Rutas', 'Estado');
  const rango = (c) => `Rutas!$${c}$5:$${c}$${fin}`;
  const fechaF = (f) => `DATE(${f.split('-').map(Number).join(',')})`;
  // Con un rango se suma todo el periodo; con hoy y mañana, cada día va en su columna
  const enFecha = (f) => porRango ? `${rango('E')},">="&${fechaF(hoy)},${rango('E')},"<="&${fechaF(manana)}` : `${rango('E')},${fechaF(f)}`;
  const del = (l, f) => porRango ? l : l.filter((r) => r.fecha === f);
  const septima = (l) => porRango ? l.length : suma(l, 'asignados');
  let n = 4; const totales = [], bloques = [];
  for (const area of [...new Set(con.map((r) => r.area))]) {
    const deArea = con.filter((r) => r.area === area);
    fila(H, n++, cab, 'cab', N);
    const ini = n, grupos = {};
    deArea.forEach((r) => { (grupos[r.conductor + '|' + r.compania] ||= []).push(r); });
    Object.values(grupos).sort((a, b) => suma(b, 'asignados') - suma(a, 'asignados')).forEach((g) => {
      const h = del(g, hoy), m = del(g, manana);
      const s = (c, f) => `SUMIFS(${rango(c)},${rango('A')},$A${n},${rango('B')},$B${n},${rango('C')},$C${n},${enFecha(f)})`;
      const salidas = h.filter((r) => r.lleva !== null);
      // La diferencia solo cuenta las rutas que ya salieron
      const dif = salidas.length ? { formula: `SUMIFS(${rango('G')},${rango('A')},$A${n},${rango('B')},$B${n},${rango('C')},$C${n},${enFecha(hoy)},${rango('H')},">=0")-E${n}`, result: suma(salidas, 'asignados') - suma(salidas, 'lleva') } : null;
      fila(H, n, [area, g[0].conductor, g[0].compania, { formula: s('G', hoy), result: suma(h, 'asignados') },
        salidas.length ? { formula: s('H', hoy), result: suma(h, 'lleva') } : null, dif,
        { formula: porRango ? s('G', hoy).replace(/^SUMIFS\([^,]+,/, 'COUNTIFS(') : s('G', manana), result: septima(m) }, [...new Set(h.map((r) => r.estado))].join(' / ') || 'Solo mañana'], null, N);
      n++;
    });
    const cuantos = n - ini;
    const h = del(deArea, hoy), sal = h.filter((r) => r.lleva !== null), m = del(deArea, manana);
    const v = [suma(h, 'asignados'), suma(h, 'lleva'), suma(sal, 'asignados') - suma(sal, 'lleva'), septima(m)];
    fila(H, n, [`Total ${area}`, cuantos === 1 ? "1 conductor" : `${cuantos} conductores`, '', ...['D', 'E', 'F', 'G'].map((c, i) => ({ formula: `SUM(${c}${ini}:${c}${n - 1})`, result: v[i] })), ''], 'tot', N);
    totales.push(n); bloques.push(v); n += 2;
  }
  const personas = new Set(con.map((r) => r.conductor)).size;
  if (totales.length) {
    fila(H, n, [`TOTAL ${ciudad}`, `${personas} conductores`, '', ...['D', 'E', 'F', 'G'].map((c, i) => ({ formula: totales.map((t) => c + t).join('+'), result: bloques.reduce((t, b) => t + b[i], 0) })), ''], 'cab', N);
    n += 2;
    fila(H, n++, ['Por compañía', '', '', ...cab.slice(3, 5), '', cab[6], ''], 'cab', N);
    for (const co of [...new Set(con.map((r) => r.compania))].sort()) {
      const l = con.filter((r) => r.compania === co);
      const s = (c, f) => ({ formula: `SUMIFS(${rango(c)},${rango('C')},$A${n},${enFecha(f)})`, result: suma(del(l, f), c === 'G' ? 'asignados' : 'lleva') });
      fila(H, n, [co, `${new Set(l.map((r) => r.conductor)).size} conductores`, '', s('G', hoy), s('H', hoy), '', porRango ? { formula: `COUNTIFS(${rango('C')},$A${n},${enFecha(hoy)})`, result: l.length } : s('G', manana), ''], null, N);
      n++;
    }
  } else H.getCell('A4').value = 'No hay rutas con conductor asignado en esas fechas.';

  fila(S, 4, ['Área', 'Ruta en SpeedX', 'Situación', 'Paquetes'], 'cab', [4]);
  sin.forEach((r, i) => fila(S, 5 + i, [r.area, r.ruta, r.estado === 'Lote sin finalizar' ? r.estado : 'Sin conductor', r.asignados], null, [4]));
  if (sin.length) fila(S, 5 + sin.length, ['Total', '', '', { formula: `SUM(D5:D${4 + sin.length})`, result: suma(sin, 'asignados') }], 'tot', [4]);
  S.views = [{ state: 'frozen', ySplit: 4, showGridLines: false }];

  const deHoy = con.filter((r) => r.fecha === hoy);
  return { datos: await libro.xlsx.writeBuffer(),
    resumen: { ciudad, conductores: personas, asignados: suma(deHoy, 'asignados'), lleva: suma(deHoy, 'lleva'), cargando: deHoy.filter((r) => r.lleva === null).length } };
}
if (typeof module !== 'undefined') module.exports = { armarExcel };
