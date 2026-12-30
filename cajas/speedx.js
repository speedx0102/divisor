// Consultas a SpeedX POS por medio de la conexión de solo lectura (Cloudflare: aflex-cajas).
const CONEXION = 'https://aflex-cajas.aflex124578.workers.dev', LM = '/dms-api/admin/dispatch-lm/';
class Falla extends Error { constructor(m, sesion) { super(m); this.sesion = !!sesion; } }
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const guardado = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* memoria llena */ } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } } };

async function sx(ruta, params, cuerpo) {
  const token = guardado.get('token'), url = CONEXION + ruta + (params ? '?' + new URLSearchParams(params) : '');
  for (let vez = 0; ; vez++) {
    const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 60000);
    let r = null, j = null;
    try {
      r = await fetch(url, { method: cuerpo ? 'POST' : 'GET', signal: corte.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
      j = await r.json();
    } catch (e) { j = null; } finally { clearTimeout(reloj); }
    const codigo = String((j && j.code) ?? '');
    if (r && (r.status === 401 || r.status === 403 || codigo === '401' || codigo === '403')) throw new Falla('Tu sesión de SpeedX venció. Entra otra vez.', true);
    if (r && r.ok && codigo === '200') return 'data' in j ? j.data : j.payload;
    if (r && j && r.status < 500 && r.status !== 429) throw new Falla('SpeedX: ' + (j.msg || j.message || j.error || 'error ' + r.status));
    if (vez >= 2) throw new Falla(r ? 'SpeedX está ocupado (error ' + r.status + '). Intenta otra vez.' : 'Sin conexión. Revisa el internet y vuelve a intentar.');
    await pausa(1500 * (vez + 1));
  }
}
const cajasDe = (l) => ((l && l.shipmentGroups) || []).flatMap((g) => (g.containers || []).map((c) => ({ lote: l.batchId, no: c.no, cuantos: c.parcelCount })));

const SX = {
  async entrar(usuario, clave) {
    guardado.del('token');
    let d; try { d = await sx('/pos-exchange-api/login/login', null, { loginName: usuario.trim(), passwd: clave, autoLogin: true, facilityCode: 'LAX', verifyCode: '8888' }); }
    catch (e) { throw new Falla(e.sesion ? 'SpeedX no aceptó el usuario o la contraseña.' : e.message); }
    if (!d || !d.authToken) throw new Falla('SpeedX no aceptó el usuario o la contraseña.');
    guardado.set('token', d.authToken); guardado.set('usuario', usuario.trim());
  },
  async rutas(ciudad, desde, hasta) {
    const rutas = new Map(); let total = 0;
    for (let pagina = 1; pagina <= 50; pagina++) {
      const d = await sx('/dms-api/route/list', { startTime: desde, endTime: hasta, sidx: 'id', order: 'desc', facilityCode: ciudad, size: '200', page: String(pagina) });
      total = d.totalElements; d.content.forEach((x) => rutas.set(x.id, x));
      if (d.last !== false || !d.content.length) break;
    }
    if (rutas.size < total) throw new Falla(`Lista incompleta: llegaron ${rutas.size} de ${total} rutas. Intenta otra vez.`);
    return [...rutas.values()].map((x) => ({ id: x.id, ruta: x.name, conductorId: x.driverId, conductor: x.driver, compania: x.fleet, fecha: x.deliverDate, estado: x.status, total: x.total, asignados: x.parcelCount, sinFinalizar: !!x.preview }));
  },
  // De cada paquete solo se usa el tracking y su estado, nada del cliente
  async paquetesDeRuta(id) { return ((await sx('/dms-api/route/detail', { routeId: String(id), plaintext: 'false' })).items || []).map((i) => [i.trackingNo, i.status]); },
  async cajas(ciudad, desde, hasta) {
    const cerradas = [];
    for (let pagina = 1; pagina <= 20; pagina++) {
      const d = await sx(LM + 'history-containers', { facility: ciudad, cutoffDateStart: desde, cutoffDateEnd: hasta, page: String(pagina), size: '100' });
      d.content.forEach((l) => cerradas.push(...cajasDe(l)));
      if (pagina >= d.totalPages) break;
    }
    return { cerradas, abiertas: cajasDe(await sx(LM + 'containers', { facility: ciudad, batch: 'current' })) };
  },
  async paquetesDeCaja(no, lote) {
    const l = lote ? await sx(LM + 'history-parcels', null, { batchId: lote, containerNo: no }) : await sx(LM + 'containers/' + encodeURIComponent(no) + '/parcels');
    return (l || []).map((p) => [p.trackingNo, Date.parse(p.scanDate) || 0, p.status]);
  }
};
