/* Lógica sin red: leer trackings y traducir la respuesta de SpeedX a un estado claro. */
const Dock = (() => {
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
    ["De otra ciudad", "Apártalo: no es de Huntsville.", /(not|doesn'?t|does not)\s+belong|(wrong|different|other)\s+(station|facility|city|dsp|warehouse)/i],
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
  // Tracking completo, también los que terminan en letra (SPXBOS126915403848R, USPDPPS0000079124N). Si no calza, como antes.
  const COMPLETO = /(?:^|[^A-Z0-9])(SPX[A-Z]{3}(?:\d{18}|\d{12})[A-Z]?|YWE\d{14}|GRO\d{7,8}|SF\d{13}|USPDPPS\d{10}[A-Z])(?![A-Z0-9])/;
  function limpiar(t) {
    let s = String(t || "").toUpperCase().trim();
    const c = s.match(COMPLETO); if (c) return c[1];
    const m = s.match(/SPX[A-Z]{3}\d{6,}/) || s.match(/[A-Z]{2,6}\d{8,}/);
    if (m) s = m[0];
    return s.replace(/[^A-Z0-9_-]/g, "");
  }
  const valido = (t) => t.length >= 8 && /\d{6}/.test(t);
  // Solo trackings de SpeedX completos: SPX + ciudad + 12 o 18 números, YWE, GRO, SF y USPDPPS. Todo lo demás se descarta.
  const FORMATO = /^(SPX[A-Z]{3}(\d{18}|\d{12})[A-Z]?|YWE\d{14}|GRO\d{7,8}|SF\d{13}|USPDPPS\d{10}[A-Z])$/;
  const deSpeedx = (t) => FORMATO.test(t), cortado = (t) => /^(SPX|YWE|GRO|USPDPPS)/.test(t) && !deSpeedx(t);
  const AJENO = { ok: false, estado: "No es código de SpeedX", hacer: "No se tomó. Escanea el tracking que empieza con SPX, YWE o GRO.", ruta: "", codigo: "", msg: "" };
  const deLista = (txt) => [...new Set(String(txt || "").split(/[\s,;|]+/).map(limpiar).filter(valido))];
  // Un paquete por día: si se escanea otra vez se cuenta, y un "Left on dock" que ya entró no se pierde por un error posterior
  function guardar(lista, nueva) {
    const v = lista.find((x) => x.t === nueva.t);
    if (!v) { lista.unshift({ ...nueva, veces: 1 }); return lista[0]; }
    const queda = v.ok && !nueva.ok ? { ...v, msg: "Al escanearlo otra vez: " + nueva.msg, h: nueva.h, veces: v.veces + 1 } : { ...nueva, veces: v.veces + 1 };
    lista.splice(lista.indexOf(v), 1); lista.unshift(queda); return queda;
  }
  // Arma la lista del día con lo que registró el portal: [id, tracking, ok, mensaje, hora, quién], en orden
  function delPortal(filas) {
    const l = [];
    for (const [, t, ok, m, h, por] of filas) {
      const v = l.find((x) => x.t === t); if (v && !v.ok && reintentar(v.msg)) l.splice(l.indexOf(v), 1); // era un choque: vale el siguiente
      guardar(l, { t, h, por, ...estado(!!ok, m) });
    }
    return l;
  }
  return { deSpeedx, cortado, AJENO, delPortal, estado, reintentar, limpiar, valido, deLista, guardar };
})();
if (typeof module !== "undefined") module.exports = Dock;
