// Carga de arranque de una empresa acopiadora de cacao desde los archivos exportados de su sistema anterior
// (Xass / «Agrosoft»). Lee los .tsv DESDE FUERA DEL REPO (--datos): ningún dato real vive aquí.
//
// Qué carga (todo idempotente: correrlo dos veces no duplica nada):
//   a) calidades «Cacao seco» y «Cacao semiseco»
//   b) los proveedores de cacao registrados desde --desde (por defecto 2026-11-01) + los extra pedidos
//   c) un anticipo inicial por proveedor con el saldo pendiente (referencia SALDO-INICIAL-AGROSOFT)
//   d) los tickets abiertos (sin liquidar) como recepciones con su lote y kárdex; sin proveedor → «Sin proveedor»
//   e) los clientes con su RUC: del exterior o con facturas de venta (a los ya existentes solo se les completa el RUC si lo tienen vacío)
//
// Modos:
//   --vista-previa           no toca ninguna base: escribe la vista previa (md + csv) en --salida
//   (sin --aplicar)          ensayo: lee la base, hace todo dentro de una transacción y la DESHACE
//   --aplicar                hace los cambios de verdad (una sola transacción: o entra todo o nada)
//
// Uso:
//   node scripts/cargar-mikacao-agrosoft.mjs --datos <exportaciones> --salida <carpeta> --vista-previa
//   DATABASE_URL=postgresql://... node scripts/cargar-mikacao-agrosoft.mjs --datos <exportaciones> \
//        --empresa <id> --usuario <id de un admin de esa empresa> [--aplicar]
// Opciones: --desde AAAA-MM-DD  --extra id1,id2  --correos-empresa a@x,b@x  --con-servicios  --todos-los-clientes  --corte AAAA-MM-DD
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

// ───────────── argumentos ─────────────
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const val = (n, def) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const DATOS = val('datos');
const SALIDA = val('salida');
const DESDE = val('desde', '2026-11-01');
const CORTE = val('corte', '2026-12-21');
// Identificaciones de proveedores que se cargan aunque no sean de cacao recientes (p. ej. uno mal clasificado como «bienes»).
const EXTRA_PROVEEDORES = (val('extra', '') || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const TELEFONOS_RELLENO = new Set(['0999999999', '099999999']);
// Correos de la propia empresa que el sistema anterior pone de relleno en los proveedores: no se copian.
const CORREOS_EMPRESA = new Set((val('correos-empresa', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
if (!DATOS) {
  console.error('Falta --datos <carpeta con los .tsv exportados>');
  process.exit(1);
}

// ───────────── lectura de .tsv ─────────────
const leer = (f) =>
  fs
    .readFileSync(path.join(DATOS, f), 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.length)
    .map((l) => l.split('\t').map((c) => c.trim()));
/** Filas como objetos usando la PRIMERA columna de cada título (el export repite títulos). */
const comoObjetos = (filas, filaTitulos) => {
  const h = filas[filaTitulos];
  return filas.slice(filaTitulos + 1).map((r) => {
    const o = {};
    h.forEach((k, i) => {
      if (!(k in o)) o[k] = r[i] ?? '';
    });
    return o;
  });
};
const mayus = (s) => (s ?? '').trim().toUpperCase();
const norm = (s) =>
  mayus(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
const fechaISO = (s) => {
  // dd/mm/aaaa  ·  aaaa-mm-dd [hh:mm:ss]
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : '';
};
const num = (s) => {
  const n = Number(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const KG_POR_LIBRA = 0.45359237;

// ───────────── armar el plan (puro: sin base de datos) ─────────────
function armarPlan() {
  const aviso = [];
  const prov = comoObjetos(leer('proveedores-Proveedores.tsv'), 2);
  const porNombre = new Map(prov.map((p) => [norm(p['Razón social']), p]));
  const porId = new Map(prov.filter((p) => p['Nro. de identificación']).map((p) => [mayus(p['Nro. de identificación']), p]));

  // a) calidades
  const calidades = ['Cacao seco', 'Cacao semiseco'];

  // b) proveedores
  const tipoId = (t) => (/^ruc/i.test(t) ? 'RUC' : /^c[eé]dula/i.test(t) ? 'CEDULA' : /pasaporte/i.test(t) ? 'PASAPORTE' : null);
  const quiereServicios = flag('con-servicios');
  const anticiposCrudos = comoObjetos(leer('anticipos-saldo-por-proveedor.tsv'), 0);
  const idsAnticipoServicios = new Set(
    anticiposCrudos
      .map((a) => porNombre.get(norm(a['Proveedor'])))
      .filter((p) => p && p['Tipo de proveedor'] !== 'PROVEEDORES DE CACAO')
      .map((p) => mayus(p['Nro. de identificación'])),
  );
  const proveedores = [];
  for (const p of prov) {
    const id = mayus(p['Nro. de identificación']);
    const esCacao = p['Tipo de proveedor'] === 'PROVEEDORES DE CACAO';
    const reciente = esCacao && fechaISO(p['Fecha de registro']) >= DESDE;
    const extra = EXTRA_PROVEEDORES.includes(id);
    const servicio = quiereServicios && idsAnticipoServicios.has(id);
    if (!reciente && !extra && !servicio) continue;
    const tel = (p['Teléfono Principal'] || '').replace(/\s/g, '');
    const mail = (p['Mail del proveedor'] || '').toLowerCase();
    const notas = [];
    if (/^mikacao s\.?a\.?$/i.test(p['Razón social'])) notas.push('REVISAR: parece la propia empresa, no un proveedor');
    if (!id) notas.push('Sin identificación en el sistema anterior: se compara por nombre');
    if (extra) notas.push('Incluido con --extra (no es proveedor de cacao reciente en el sistema anterior)');
    if (servicio) notas.push('Proveedor de SERVICIOS con anticipo (solo con --con-servicios)');
    proveedores.push({
      idType: tipoId(p['Tipo de identificación']),
      idNumber: id || null,
      name: (p['Razón social'] || p['Nombre comercial']).replace(/\s+/g, ' ').trim(),
      comercial: p['Nombre comercial'],
      phone: tel && !TELEFONOS_RELLENO.has(tel) ? tel : null,
      email: mail && !CORREOS_EMPRESA.has(mail) ? mail : null,
      address: p['Dirección'] && p['Dirección'] !== 'S/N' ? p['Dirección'] : null,
      activo: p['Activo'],
      registro: fechaISO(p['Fecha de registro']),
      notas,
    });
  }

  // c) anticipos: saldo pendiente = valor absoluto del saldo (negativo = anticipo por aplicar)
  const anticipos = anticiposCrudos.map((a) => {
    const p = porNombre.get(norm(a['Proveedor']));
    const saldo = num(a['Saldo (negativo = anticipo pendiente de aplicar)']);
    const id = p ? mayus(p['Nro. de identificación']) : '';
    const esCacao = p && p['Tipo de proveedor'] === 'PROVEEDORES DE CACAO';
    let estado = 'ENTRA';
    let nota = '';
    if (!p) { estado = 'OMITIDO'; nota = 'No se encontró el proveedor por nombre'; }
    else if (!id) { estado = 'OMITIDO'; nota = 'El proveedor no tiene identificación'; }
    else if (!esCacao && !quiereServicios) { estado = 'OMITIDO'; nota = 'Proveedor de servicios: no existe en Cacao (usar --con-servicios para incluirlo)'; }
    else if (!(saldo < 0)) { estado = 'OMITIDO'; nota = 'Saldo sin anticipo pendiente'; }
    return {
      nombre: a['Proveedor'], idNumber: id, tipo: p ? p['Tipo de proveedor'] : '',
      monto: round2(Math.abs(saldo)), estado, nota,
    };
  });

  // d) tickets abiertos
  const tickets = comoObjetos(leer('tickets-abiertos.tsv'), 0).map((t) => {
    const sec = t['Secuencia'];
    const ticketReal = t['Nro. Ticket'];
    const bultos = /bultos/i.test(t['Tipo Perfil Pesadata']);
    const bruto = num(t['Peso bruto']);
    const tara = num(t['Peso tara']) || 0;
    const idProv = mayus(t['ID. Proveedor']);
    const sinProveedor = !idProv || TELEFONOS_RELLENO.has(idProv);
    const limpio = (s) => (!s || /^x+$/i.test(s) ? null : s.trim());
    const origen = /escaneado/i.test(t['Tipo de Registro']) ? 'SCANNED' : /manual/i.test(t['Tipo de Registro']) ? 'MANUAL' : 'IMPORTED';
    return {
      secuencia: sec,
      ticketNumber: ticketReal || `AGROSOFT-${sec}`,
      fecha: fechaISO(t['Fecha-Hora pesaje']),
      idProveedor: sinProveedor ? null : idProv,
      proveedorNombre: sinProveedor ? 'Sin proveedor' : t['Proveedor'],
      calidad: /semi/i.test(t['Tipo de Acopio']) ? 'Cacao semiseco' : 'Cacao seco',
      perfil: bultos ? 'BULTOS' : 'BASCULA',
      unidad: bultos ? 'LB' : 'KG',
      bruto, tara,
      calificacionPct: num(t['% Calificación']) || 0,
      placa: limpio(t['Placa']) ? limpio(t['Placa']).toUpperCase() : null,
      chofer: limpio(t['Chofer']),
      origen,
      punto: (t['Sucursal de Acopio'] || '').replace(/^\d+-/, ''),
      nota: t['Observación'],
    };
  });
  for (const t of tickets) {
    if (!(t.bruto > 0) || !t.fecha) aviso.push(`Ticket ${t.ticketNumber}: peso o fecha no válidos`);
    t.netoKg = round4((t.bruto - t.tara) * (t.unidad === 'LB' ? KG_POR_LIBRA : 1));
  }

  // e) clientes
  const clientesCrudos = comoObjetos(leer('clientes.tsv'), 1);
  const idsProveedores = new Set(porId.keys());
  const idsConVenta = new Set(
    ['ventas-locales.tsv', 'ventas-exportacion.tsv'].flatMap((f) => leer(f).slice(2).map((r) => mayus(r[1])).filter(Boolean)),
  );
  const todos = flag('todos-los-clientes');
  const clientes = clientesCrudos.map((c) => {
    const id = mayus(c['Nro. de identificación']);
    const tambienProveedor = idsProveedores.has(id);
    const conVenta = idsConVenta.has(id);
    const exterior = /exterior/i.test(c['Tipo de cliente']);
    // Cliente real = del exterior o con al menos una factura de venta. Los demás (agricultores que también son
    // proveedores, personal de la empresa...) no compran: se omiten salvo con --todos-los-clientes.
    const entra = todos || exterior || conVenta;
    return {
      idNumber: id,
      idType: exterior ? 'OTRO' : id.length === 13 ? 'RUC' : id.length === 10 ? 'CEDULA' : 'OTRO',
      name: (c['Razón social'] || c['Nombre comercial']).replace(/\s+/g, ' ').trim(),
      country: exterior ? 'Exterior' : 'Ecuador',
      email: c['Email'] && !CORREOS_EMPRESA.has(c['Email'].toLowerCase()) ? c['Email'].toLowerCase() : null,
      exterior, tambienProveedor, conVenta,
      estado: entra ? 'ENTRA' : 'OMITIDO',
      nota: entra ? (exterior ? 'Cliente del exterior' : conVenta ? 'Tiene facturas de venta' : 'Incluido por --todos-los-clientes') : tambienProveedor ? 'También es proveedor y no tiene ventas' : 'Sin facturas de venta',
    };
  });

  return { calidades, proveedores, anticipos, tickets, clientes, aviso };
}

// ───────────── vista previa (md + csv) ─────────────
const csv = (filas, cols) =>
  '\uFEFF' + [cols.join(';'), ...filas.map((f) => cols.map((c) => `"${String(f[c] ?? '').replace(/"/g, '""')}"`).join(';'))].join('\r\n') + '\r\n';
const usd = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function escribirVistaPrevia(plan) {
  fs.mkdirSync(SALIDA, { recursive: true });
  const ant = plan.anticipos;
  const antEntra = ant.filter((a) => a.estado === 'ENTRA');
  const cliEntra = plan.clientes.filter((c) => c.estado === 'ENTRA');
  const netoTotal = plan.tickets.reduce((s, t) => s + t.netoKg, 0);
  const sinProv = plan.tickets.filter((t) => !t.idProveedor);
  fs.writeFileSync(path.join(SALIDA, '1-calidades.csv'), csv(plan.calidades.map((n) => ({ nombre: n, humedad: 0, impurezas: 0 })), ['nombre', 'humedad', 'impurezas']));
  fs.writeFileSync(path.join(SALIDA, '2-proveedores.csv'), csv(plan.proveedores.map((p) => ({ ...p, notas: p.notas.join(' · ') })), ['idType', 'idNumber', 'name', 'comercial', 'phone', 'email', 'address', 'activo', 'registro', 'notas']));
  fs.writeFileSync(path.join(SALIDA, '3-anticipos.csv'), csv(ant, ['nombre', 'idNumber', 'tipo', 'monto', 'estado', 'nota']));
  fs.writeFileSync(path.join(SALIDA, '4-tickets-abiertos.csv'), csv(plan.tickets, ['secuencia', 'ticketNumber', 'fecha', 'proveedorNombre', 'idProveedor', 'calidad', 'perfil', 'unidad', 'bruto', 'tara', 'netoKg', 'calificacionPct', 'placa', 'chofer', 'origen', 'punto', 'nota']));
  fs.writeFileSync(path.join(SALIDA, '5-clientes.csv'), csv(plan.clientes, ['idType', 'idNumber', 'name', 'country', 'email', 'estado', 'nota']));

  const tabla = (filas, cols, titulos) =>
    [`| ${titulos.join(' | ')} |`, `|${titulos.map(() => '---').join('|')}|`, ...filas.map((f) => `| ${cols.map((c) => String(f[c] ?? '—').replace(/\|/g, '/')).join(' | ')} |`)].join('\n');
  const md = `# Carga de arranque de Mikacao: vista previa

Generada con ${path.basename(process.argv[1])} a partir de los archivos exportados del sistema anterior. **No se ha cargado nada a ninguna base.** Es exactamente lo que entraría; si algo ya existe en producción (por su identificación o número de ticket), el script lo salta y no lo duplica.

## Resumen

| Qué | Entra |
|---|---|
| Calidades | ${plan.calidades.length} |
| Proveedores nuevos | ${plan.proveedores.length} |
| Anticipos iniciales (saldos) | ${antEntra.length} de ${ant.length} · $${usd(antEntra.reduce((s, a) => s + a.monto, 0))} |
| Tickets abiertos | ${plan.tickets.length} (${sinProv.length} sin proveedor) · ${usd(netoTotal)} kg netos (${usd(netoTotal / 45.359237)} qq) |
| Clientes con RUC | ${cliEntra.length} de ${plan.clientes.length} |

Los archivos .csv de esta carpeta traen el detalle completo (ábrelos con Excel).

## a) Calidades
${plan.calidades.map((n) => `- ${n} (humedad 0 %, impurezas 0 %, sin precio mínimo/máximo: el precio se pone en cada ticket)`).join('\n')}

## b) Proveedores que faltan (${plan.proveedores.length})
Teléfono solo si no es 0999999999; correo solo si no es de la empresa.

${tabla(plan.proveedores, ['idType', 'idNumber', 'name', 'phone', 'activo', 'notas'], ['Tipo', 'Identificación', 'Nombre', 'Teléfono', 'Activo (sist. anterior)', 'Notas'])}

## c) Anticipos iniciales (${antEntra.length} entran, ${ant.length - antEntra.length} omitidos)
Un anticipo por proveedor con su saldo pendiente, referencia SALDO-INICIAL-AGROSOFT, fecha de corte ${CORTE}.

${tabla(ant.map((a) => ({ ...a, montoTxt: '$' + usd(a.monto) })), ['nombre', 'idNumber', 'montoTxt', 'estado', 'nota'], ['Proveedor', 'Identificación', 'Saldo', 'Estado', 'Nota'])}

## d) Tickets abiertos (${plan.tickets.length})
Entran como recepciones con su lote y kárdex, **sin precio** (costo $0): el precio se pone con «Poner precio» antes de liquidar. Los de «Consumidor final» quedan «Sin proveedor» hasta asignarlos. Camión en kg; bultos en libras. La calificación % se aplicará al liquidar.

${tabla(plan.tickets.map((t) => ({ ...t, ticketCorto: t.ticketNumber.length > 14 ? '…' + t.ticketNumber.slice(-12) : t.ticketNumber, netoTxt: `${usd(t.netoKg)} kg` })), ['fecha', 'ticketCorto', 'proveedorNombre', 'calidad', 'perfil', 'netoTxt', 'calificacionPct', 'origen'], ['Fecha', 'Ticket', 'Proveedor', 'Calidad', 'Perfil', 'Neto', 'Calif. %', 'Origen'])}

## e) Clientes (${cliEntra.length} entran de ${plan.clientes.length})
Los que ya existan por nombre solo reciben su RUC (si lo tenían vacío). Entran los del exterior y los que tienen facturas de venta; se omiten los que no compran (agricultores que también son proveedores, personal de la empresa...).

${tabla(plan.clientes.filter((c) => c.estado === 'ENTRA'), ['idType', 'idNumber', 'name', 'country', 'nota'], ['Tipo', 'RUC / ID', 'Nombre', 'País', 'Nota'])}

### Clientes omitidos (${plan.clientes.length - cliEntra.length})
${plan.clientes.filter((c) => c.estado !== 'ENTRA').map((c) => `- ${c.idNumber} · ${c.name}`).join('\n') || '(ninguno)'}

${plan.aviso.length ? `## Avisos\n${plan.aviso.map((a) => '- ' + a).join('\n')}\n` : ''}`;
  fs.writeFileSync(path.join(SALIDA, 'vista-previa.md'), md);
  console.log(`Vista previa escrita en ${SALIDA}`);
}

// ───────────── aplicar a la base ─────────────
async function aplicar(plan) {
  const empresa = Number(val('empresa'));
  const usuario = Number(val('usuario'));
  if (!empresa || !usuario) throw new Error('Faltan --empresa y --usuario (un administrador de esa empresa)');
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL');
  const real = flag('aplicar');
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL.replace(/\?schema=\w+/, '') });
  await c.connect();
  const q = (sql, p) => c.query(sql, p);
  const r = { calidades: [0, 0], proveedores: [0, 0], anticipos: [0, 0, 0], tickets: [0, 0], clientes: [0, 0, 0], errores: [] };
  try {
    await q('BEGIN');
    await q('SELECT pg_advisory_xact_lock(7199, $1)', [empresa]);
    const emp = (await q('SELECT id, name FROM "Company" WHERE id = $1', [empresa])).rows[0];
    if (!emp) throw new Error(`No existe la empresa ${empresa}`);
    const us = (await q('SELECT id FROM "User" WHERE id = $1 AND "companyId" = $2', [usuario, empresa])).rows[0];
    if (!us) throw new Error(`El usuario ${usuario} no es de la empresa ${empresa}`);
    console.log(`Empresa ${emp.id} «${emp.name}» · modo: ${real ? 'APLICAR' : 'ensayo (se deshace)'}`);

    // a) calidades
    const calId = new Map();
    for (const nombre of plan.calidades) {
      const ex = (await q('SELECT id FROM "CacaoQuality" WHERE "companyId" = $1 AND lower(name) = lower($2)', [empresa, nombre])).rows[0];
      if (ex) { calId.set(nombre, ex.id); r.calidades[1]++; continue; }
      const n = await q('INSERT INTO "CacaoQuality" (name, "humidityDiscount", "impurityDiscount", "isFixedPrice", "companyId") VALUES ($1, 0, 0, false, $2) RETURNING id', [nombre, empresa]);
      calId.set(nombre, n.rows[0].id); r.calidades[0]++;
    }

    // b) proveedores
    const supId = new Map(); // idNumber → id
    const existentes = (await q('SELECT id, name, "idNumber" FROM "CacaoSupplier" WHERE "companyId" = $1', [empresa])).rows;
    for (const e of existentes) if (e.idNumber) supId.set(mayus(e.idNumber), e.id);
    const porNombre = new Map(existentes.filter((e) => !e.idNumber).map((e) => [norm(e.name), e.id]));
    for (const p of plan.proveedores) {
      const ya = p.idNumber ? supId.get(p.idNumber) : porNombre.get(norm(p.name));
      if (ya) { r.proveedores[1]++; continue; }
      const n = await q(
        `INSERT INTO "CacaoSupplier" (name, phone, email, address, "idType", "idNumber", "companyId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, now()) RETURNING id`,
        [p.name.slice(0, 150), p.phone, p.email, p.address ? p.address.slice(0, 200) : null, p.idType, p.idNumber, empresa],
      );
      if (p.idNumber) supId.set(p.idNumber, n.rows[0].id);
      else porNombre.set(norm(p.name), n.rows[0].id);
      r.proveedores[0]++;
    }

    // c) anticipos
    for (const a of plan.anticipos) {
      if (a.estado !== 'ENTRA') { r.anticipos[2]++; continue; }
      const sid = supId.get(a.idNumber);
      if (!sid) { r.errores.push(`Anticipo de ${a.nombre}: el proveedor ${a.idNumber} no existe en la empresa`); continue; }
      const ya = (await q('SELECT 1 FROM "CacaoSupplierAdvance" WHERE "companyId" = $1 AND "supplierId" = $2 AND reference = $3', [empresa, sid, 'SALDO-INICIAL-AGROSOFT'])).rows[0];
      if (ya) { r.anticipos[1]++; continue; }
      await q(
        `INSERT INTO "CacaoSupplierAdvance" ("companyId", "supplierId", date, amount, method, reference, note, "createdBy")
         VALUES ($1, $2, $3, $4, 'TRANSFER', 'SALDO-INICIAL-AGROSOFT', $5, $6)`,
        [empresa, sid, `${CORTE}T00:00:00Z`, a.monto, `Saldo inicial de anticipos al migrar desde el sistema anterior (corte ${CORTE})`, usuario],
      );
      r.anticipos[0]++;
    }

    // d) tickets
    let sinProveedorId = null;
    const puntos = new Map((await q('SELECT id, nombre FROM "CacaoPunto" WHERE "companyId" = $1 AND activo', [empresa])).rows.map((p) => [norm(p.nombre), p.id]));
    for (const t of plan.tickets) {
      const ya = (await q('SELECT 1 FROM "CacaoReception" WHERE "companyId" = $1 AND upper("ticketNumber") = upper($2)', [empresa, t.ticketNumber])).rows[0];
      if (ya) { r.tickets[1]++; continue; }
      let sid;
      if (t.idProveedor) {
        sid = supId.get(t.idProveedor);
        if (!sid) { r.errores.push(`Ticket ${t.ticketNumber}: el proveedor ${t.idProveedor} (${t.proveedorNombre}) no existe en la empresa`); continue; }
      } else {
        if (!sinProveedorId) {
          const g = (await q('SELECT id FROM "CacaoSupplier" WHERE "companyId" = $1 AND "esGenerico" = true ORDER BY id LIMIT 1', [empresa])).rows[0];
          sinProveedorId = g ? g.id : (await q(`INSERT INTO "CacaoSupplier" (name, "esGenerico", "companyId", "updatedAt") VALUES ('Sin proveedor', true, $1, now()) RETURNING id`, [empresa])).rows[0].id;
        }
        sid = sinProveedorId;
      }
      const qid = calId.get(t.calidad);
      const factor = t.unidad === 'LB' ? KG_POR_LIBRA : 1;
      const brutoKg = round4(t.bruto * factor);
      const taraKg = round4(t.tara * factor);
      const netoKg = round4(brutoKg - taraKg);
      if (!(netoKg > 0)) { r.errores.push(`Ticket ${t.ticketNumber}: el neto no es mayor a cero`); continue; }
      const anioActual = new Date().getFullYear();
      const ult = (await q(`SELECT code FROM "CacaoLot" WHERE "companyId" = $1 AND code LIKE $2 ORDER BY id DESC LIMIT 1`, [empresa, `LOTE-${anioActual}-%`])).rows[0];
      const seq = ult ? parseInt(ult.code.split('-')[2], 10) + 1 : 1;
      const code = `LOTE-${anioActual}-${String(seq).padStart(5, '0')}`;
      const fecha = `${t.fecha}T00:00:00Z`;
      const lot = (await q(`INSERT INTO "CacaoLot" (code, "qualityId", "netWeight", "averageCost", status, "companyId", "updatedAt") VALUES ($1, $2, $3, 0, 'OPEN', $4, now()) RETURNING id`, [code, qid, netoKg, empresa])).rows[0];
      const puntoId = puntos.get(norm(t.punto)) ?? null;
      await q(
        `INSERT INTO "CacaoReception" (date, "supplierId", "guideNumber", "grossWeight", tare, "netWeight", humidity, impurities, "provisionalPrice",
            "qualityId", "lotId", "companyId", "createdBy", "updatedAt", "unitOfMeasure", "ticketNumber", "weighingProfile", "driverName", "vehiclePlate",
            "puntoId", consigned, origin, "calificacionPct")
         VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8, $9, $10, now(), $11, $12, $13, $14, $15, $16, false, $17, $18)`,
        [fecha, sid, t.ticketNumber.slice(0, 60), brutoKg, taraKg, netoKg, qid, lot.id, empresa, usuario, t.unidad, t.ticketNumber.slice(0, 40), t.perfil, t.chofer ? t.chofer.slice(0, 80) : null, t.placa ? t.placa.slice(0, 15) : null, puntoId, t.origen, t.calificacionPct > 0 ? t.calificacionPct : null],
      );
      await q(
        `INSERT INTO "CacaoKardex" ("lotId", type, quantity, "unitCost", "totalCost", "balanceQty", "balanceCost", date, reference, "referenceUnit", "companyId")
         VALUES ($1, 'ENTRY', $2, 0, 0, $2, 0, $3, $4, $5, $6)`,
        [lot.id, netoKg, fecha, `Recepción ${t.ticketNumber.slice(0, 60)}`, t.unidad, empresa],
      );
      r.tickets[0]++;
    }

    // e) clientes
    const clientes = (await q('SELECT id, name, "idNumber" FROM "CacaoClient" WHERE "companyId" = $1', [empresa])).rows;
    const cliPorId = new Map(clientes.filter((x) => x.idNumber).map((x) => [mayus(x.idNumber), x]));
    const cliPorNombre = new Map(clientes.map((x) => [norm(x.name), x]));
    for (const cl of plan.clientes) {
      if (cl.estado !== 'ENTRA') continue;
      if (cliPorId.has(cl.idNumber)) { r.clientes[1]++; continue; }
      const porNom = cliPorNombre.get(norm(cl.name));
      if (porNom) {
        if (!porNom.idNumber) {
          await q('UPDATE "CacaoClient" SET "idType" = $1, "idNumber" = $2, "updatedAt" = now() WHERE id = $3 AND "idNumber" IS NULL', [cl.idType, cl.idNumber, porNom.id]);
          r.clientes[2]++;
        } else r.clientes[1]++;
        continue;
      }
      await q(`INSERT INTO "CacaoClient" (name, country, email, "idType", "idNumber", "companyId", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, now())`, [cl.name.slice(0, 150), cl.country, cl.email, cl.idType, cl.idNumber, empresa]);
      r.clientes[0]++;
    }

    if (r.errores.length) {
      await q('ROLLBACK');
      console.log('\nSE DESHIZO TODO por estos problemas (arréglalos y vuelve a correr):');
      r.errores.forEach((e) => console.log(' - ' + e));
    } else if (real) {
      await q('COMMIT');
    } else {
      await q('ROLLBACK');
    }
  } catch (e) {
    await q('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
  const f = (a, extra) => `${a[0]} nuevos · ${a[1]} ya existían${extra ? ` · ${a[2]} ${extra}` : ''}`;
  console.log(`\nResultado${flag('aplicar') && !r.errores.length ? ' (GUARDADO)' : ' (nada guardado)'}:`);
  console.log(`  calidades   ${f(r.calidades)}`);
  console.log(`  proveedores ${f(r.proveedores)}`);
  console.log(`  anticipos   ${f(r.anticipos, 'omitidos')}`);
  console.log(`  tickets     ${f(r.tickets)}`);
  console.log(`  clientes    ${f(r.clientes, 'completados con su RUC')}`);
  if (r.errores.length) process.exitCode = 2;
}

// ───────────── principal ─────────────
const plan = armarPlan();
if (flag('vista-previa')) {
  if (!SALIDA) { console.error('Falta --salida <carpeta>'); process.exit(1); }
  escribirVistaPrevia(plan);
  console.log(`Calidades ${plan.calidades.length} · proveedores ${plan.proveedores.length} · anticipos ${plan.anticipos.filter((a) => a.estado === 'ENTRA').length}/${plan.anticipos.length} · tickets ${plan.tickets.length} · clientes ${plan.clientes.filter((c) => c.estado === 'ENTRA').length}/${plan.clientes.length}`);
} else {
  await aplicar(plan);
}
