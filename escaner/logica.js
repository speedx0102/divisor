/* Lógica sin red: leer trackings y traducir la respuesta de SpeedX a un estado claro. */
const Logica = (() => {
  // [estado, qué hacer, regla]. El orden importa: "Delivered more than 3 times" son intentos, no una entrega.
  const REGLAS = [
    ["Cancelado por el cliente", "Apártalo. No lo saques a ruta.", /cancel/i],
    ["Etiqueta anulada", "Apártalo y revísalo en SpeedX.", /void/i],
    ["Más de 3 intentos", "Apártalo: regresa a Atlanta (RTS).", /(failed|more than|over|exceed\w*)\s*(3|three)\s*times|exceed\w*.*attempt|attempt\w*\s*(limit|exceed)|unintended return/i],
    ["Rechazado por el cliente", "Apártalo: no vuelve a salir.", /reject|refus|declin/i],
    ["No existe en SpeedX", "Revisa que el código esté bien leído.", /label not ex|not exist/i],
    ["Dañado", "Apártalo.", /damag/i],
    ["Dirección cambiada", "Imprime la etiqueta nueva.", /address updated|new address label/i],
    ["Falta el apartamento", "Apártalo para corregir la dirección.", /missing\s*(apartment|apt|suite|unit)/i],
    ["Dirección inválida", "Apártalo para corregir la dirección.", /invalid address|not a valid destination/i],
    ["Dirección sin ubicar", "Apártalo para corregir la dirección.", /geocode|nolocation|assignment_not_found/i],
    ["Ya entregado", "Apártalo: SpeedX lo tiene como entregado.", /(event:\s*|already\s+(been\s+)?|status\s+)delivered|\bsigned\b/i],
    ["De otra ciudad", "Apártalo: no es de esta ciudad.", /(not|doesn'?t|does not)\s+belong|wrong sc\b|(wrong|different|other)\s+(station|facility|city|dsp|warehouse)/i],
  ];
  const sinPrefijo = (m) => String(m || "").replace(/^speedx:\s*/i, "").trim();
  function estado(ok, detalle) {
    const d = sinPrefijo(detalle);
    if (ok) { const m = d.match(/([A-Z]{3})-?(\d{3})$/); return { ok: true, estado: "Left on dock", hacer: "", ruta: m ? m[1] + m[2] : "", codigo: d, msg: "" }; }
    const r = REGLAS.find((x) => x[2].test(d));
    return { ok: false, estado: r ? r[0] : "SpeedX no lo aceptó", hacer: r ? r[1] : "Apártalo y revísalo en SpeedX.", ruta: "", codigo: "", msg: d };
  }
  // Fallas que no son del paquete: se vuelve a intentar
  const reintentar = (m) => /scans at the same time|constraintviolation|could not execute statement|_idx\]|duplicate entry|deadlock|lock wait|http\s*5\d\d|timeout|tiempo de espera|sin conexi|network/i.test(String(m || ""));
  // Formatos reales de SpeedX (revisados en 207,803 paquetes): SPXHSV + 12 o 18 números, YWE + 14, GRO + 8, y unos pocos que terminan en letra
  const FORMATO = "SPX[A-Z]{3}(?:\\d{18}|\\d{12}[A-Z]?)|YWE\\d{14}|GRO\\d{8}|[A-Z]{7}\\d{10}[A-Z]";
  const EXACTO = new RegExp("^(?:" + FORMATO + ")$"), DENTRO = new RegExp("(?:^|[^A-Z0-9])(" + FORMATO + ")(?![A-Z0-9])");
  function limpiar(t) {
    const s = String(t || "").toUpperCase().trim(), m = s.match(DENTRO);
    return m ? m[1] : s.replace(/[^A-Z0-9_-]/g, "");
  }
  const completo = (t) => EXACTO.test(t);
  const valido = (t) => t.length >= 8 && /\d{6}/.test(t); // para lo que se escribe a mano
  // Por qué no se acepta una lectura
  const problema = (t) => /^(SPX|SX|PX|YWE|WE\d|GRO)/.test(t) || (/^[A-Z]{0,6}\d+$/.test(t) && /(HSV|TCL|BHM|MEM|BNA)\d/.test(t))
    ? ["No se leyó completo", "Al código le faltan o le sobran números. Escanéalo otra vez."]
    : ["No es un código de SpeedX", "Escanea el código de barras del tracking, el que empieza con SPX, YWE o GRO."];
  // ¿Hay un código de barras en la imagen, aunque no se pueda leer? Las barras cambian mucho en una dirección y casi nada en la otra.
  function hayBarras(d, w, h) {
    const C = 16, F = 8, cw = Math.floor(w / C), ch = Math.floor(h / F); let hor = 0, ver = 0;
    for (let f = 0; f < F; f++) for (let c = 0; c < C; c++) {
      let dx = 0, dy = 0, n = 0;
      for (let y = f * ch; y < (f + 1) * ch - 6; y += 6) for (let x = c * cw; x < (c + 1) * cw - 6; x += 3) {
        const p = (y * w + x) * 4 + 1; dx += Math.abs(d[p] - d[p + 16]); dy += Math.abs(d[p] - d[p + w * 16]); n++;
      }
      if (dx / n > 9 && dx > 2 * dy) hor++; else if (dy / n > 9 && dy > 2 * dx) ver++;
    }
    return Math.max(hor, ver) >= 8;
  }
  // Un paquete por día: si se escanea otra vez se cuenta, y un "Left on dock" que ya entró no se pierde por un error posterior
  function guardar(lista, nueva) {
    const v = lista.find((x) => x.t === nueva.t);
    if (!v) { lista.unshift({ ...nueva, veces: 1 }); return lista[0]; }
    const queda = v.ok && !nueva.ok ? { ...v, msg: "Al escanearlo otra vez: " + nueva.msg, h: nueva.h, veces: v.veces + 1 } : { ...nueva, veces: v.veces + 1 };
    lista.splice(lista.indexOf(v), 1); lista.unshift(queda); return queda;
  }
  // Código postal de una dirección: el último número de 5 cifras (acepta 35405-1234)
  const zipDe = (d) => { const m = String(d || "").match(/\b\d{5}(?=(?:-\d{4})?\b)/g); return m ? m[m.length - 1] : ""; };
  // Dirección con solo la calle («12345 Main St») no tiene código postal: el número va al principio
  const zipSeguro = (d) => { const t = String(d || "").trim(), z = zipDe(t); return z && !(t.startsWith(z) && t.lastIndexOf(z) === 0) ? z : ""; };
  return { zip: zipSeguro, estado, reintentar, limpiar, completo, valido, problema, hayBarras, guardar };
})();
if (typeof module !== "undefined") module.exports = Logica;
