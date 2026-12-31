// Datos de EJEMPLO de la Central, solo para la base LOCAL (se niega a tocar cualquier otra).
//
//   node scripts/central-ejemplo.mjs --activar --con-usuarios   crea (o vuelve a crear) los ejemplos
//   node scripts/central-ejemplo.mjs --borrar                   los quita
//
// Opciones: --empresa=<slug> (por defecto gemeseg). --activar enciende la sección CENTRAL en la empresa y da
// Ver/Escribir a sus administradores. --con-usuarios crea cuatro usuarios de prueba que entran con la MISMA
// contraseña local que el administrador de la empresa (se copia su huella; aquí no se escribe ninguna clave).
// Las tablas las crea el servidor al arrancar: arráncalo una vez antes.
import 'dotenv/config';
import pg from 'pg';

const args = process.argv.slice(2);
const borrar = args.includes('--borrar');
const activar = args.includes('--activar');
const conUsuarios = args.includes('--con-usuarios');
const slug = args.find((a) => a.startsWith('--empresa='))?.split('=')[1] ?? 'gemeseg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta DATABASE_URL (backend/.env).');
const host = new URL(url).hostname;
if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
  console.error(`DATABASE_URL apunta a «${host}». Este script solo trabaja contra la base local.`);
  process.exit(1);
}

const USUARIOS = [
  { email: 'ejemplo.central1@gemeseg.com', nombre: 'EJEMPLO Operador Uno', permiso: [true, true] },
  { email: 'ejemplo.central2@gemeseg.com', nombre: 'EJEMPLO Operadora Dos', permiso: [true, true] },
  { email: 'ejemplo.centralver@gemeseg.com', nombre: 'EJEMPLO Solo Lectura', permiso: [true, false] },
  { email: 'ejemplo.sincentral@gemeseg.com', nombre: 'EJEMPLO Sin Central', permiso: [false, false] },
  { email: 'ejemplo.centralsup@gemeseg.com', nombre: 'EJEMPLO Supervisora', permiso: [true, true], supervisor: true },
];

const CODIGOS = [
  // codigo, nombre, funcion, prioridad, suena, requiereAtencion
  ['ROB', 'EJEMPLO Robo', 'NORMAL', 1, true, true],
  ['PAN', 'EJEMPLO Pánico', 'NORMAL', 1, true, true],
  ['INC', 'EJEMPLO Incendio', 'NORMAL', 1, true, true],
  ['SAB', 'EJEMPLO Sabotaje', 'NORMAL', 2, true, true],
  ['ENE', 'EJEMPLO Corte de energía', 'NORMAL', 3, false, true],
  ['BAT', 'EJEMPLO Batería baja', 'NORMAL', 4, false, true],
  ['APE', 'EJEMPLO Apertura', 'APERTURA', 4, false, false],
  ['CIE', 'EJEMPLO Cierre', 'CIERRE', 4, false, false],
  ['PRU', 'EJEMPLO Señal de prueba', 'PRUEBA', 4, false, false],
];

const CATALOGOS = {
  RESOLUCION: ['EJEMPLO Falsa alarma', 'EJEMPLO Resuelto con el cliente', 'EJEMPLO Se envió patrulla'],
  CATEGORIA: ['EJEMPLO Error de usuario', 'EJEMPLO Falla técnica', 'EJEMPLO Evento real'],
  RESULTADO_LLAMADA: ['EJEMPLO Contestó, palabra clave correcta', 'EJEMPLO No contesta', 'EJEMPLO Número equivocado', 'EJEMPLO Contestó, pide patrulla'],
};

const zonas = [
  { numero: '001', nombre: 'Puerta principal' },
  { numero: '002', nombre: 'Sensor de movimiento, sala' },
  { numero: '003', nombre: 'Bodega' },
];
const contactos = (n) => [
  { nombre: `EJEMPLO Contacto A${n}`, telefono: `099000${n}001`, relacion: 'Propietario' },
  { nombre: `EJEMPLO Contacto B${n}`, telefono: `099000${n}002`, relacion: 'Administrador' },
  { nombre: `EJEMPLO Contacto C${n}`, telefono: `099000${n}003`, relacion: 'Vecino' },
];
const eq = (tipo, marca, ubicacion, zona, enlace, estado = 'INSTALADO') => ({ tipo, marca, ubicacion, ...(zona ? { zona } : {}), ...(enlace ? { enlace } : {}), estado });
const EQUIPOS = {
  9001: [
    eq('PANEL', 'EJEMPLO Panel A', 'Oficina'), eq('SENSOR', 'EJEMPLO Sensor magnético', 'Puerta principal', '001'),
    eq('CAMARA', 'EJEMPLO Cámara 1', 'Entrada', '001', 'https://example.com/camara-ejemplo-1'),
    eq('CAMARA', 'EJEMPLO Cámara 2', 'Bodega', '003', 'https://example.com/camara-ejemplo-2'),
    eq('CAMARA', 'EJEMPLO Cámara vieja', 'Pasillo', '002', null, 'RETIRADO'),
  ],
  9002: [eq('PANEL', 'EJEMPLO Panel B', 'Garita'), eq('CAMARA', 'EJEMPLO Cámara sin enlace', 'Bodega', '003'), eq('BOTON', 'EJEMPLO Botón', 'Recepción')],
  9003: [eq('PANEL', 'EJEMPLO Panel A', 'Recepción')],
  9004: [eq('PANEL', 'EJEMPLO Panel C', 'Caja'), eq('GPS', 'EJEMPLO GPS', 'Camión de reparto')],
  9009: [eq('PANEL', 'EJEMPLO Panel A', 'Entrada: falta retirarlo')],
};
const usuariosPanel = [
  { numero: '01', nombre: 'EJEMPLO Titular' },
  { numero: '02', nombre: 'EJEMPLO Encargado' },
];

// La tienda «abre» hace una hora y no mandó su apertura: así se ve «Aún no abrió» a cualquier hora que se pruebe.
const horaEcuador = (minutos) =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Guayaquil' }).format(new Date(Date.now() + minutos * 60_000));

const CUENTAS = [
  { numero: '9001', nombre: 'EJEMPLO Farmacia Parque', direccion: 'Av. de Ejemplo 100 y Calle Uno', lat: -2.17, lng: -79.9, clave: 'girasol', prueba: 168 },
  { numero: '9002', nombre: 'EJEMPLO Bodega Norte', direccion: 'Km 5 vía de Ejemplo', lat: -2.12, lng: -79.91, clave: 'puente', prueba: 168 },
  { numero: '9003', nombre: 'EJEMPLO Oficina Centro', direccion: 'Calle Ejemplo 45, piso 2', lat: -2.19, lng: -79.885, clave: 'faro', prueba: 168 },
  { numero: '9004', nombre: 'EJEMPLO Ferretería Sur', direccion: 'Av. Muestra 820', lat: -2.23, lng: -79.895, clave: 'cometa', prueba: 168 },
  { numero: '9005', nombre: 'EJEMPLO Local en instalación', direccion: 'Cdla. Ejemplo mz. 3', lat: -2.15, lng: -79.905, clave: 'arena', estado: 'PRUEBA', pruebaHoras: 24 },
  { numero: '9006', nombre: 'EJEMPLO Casa sin contactos', direccion: 'Urb. Muestra, villa 12', lat: -2.1, lng: -79.93, clave: 'nube', sinContactos: true },
  { numero: '9007', nombre: 'EJEMPLO Taller sin mapa', direccion: 'Calle sin número, sector Ejemplo', clave: 'torno', prueba: 24 },
  { numero: '9008', nombre: 'EJEMPLO Tienda con horario', direccion: 'Av. Prueba 7', lat: -2.205, lng: -79.9, clave: 'limón', apertura: horaEcuador(-60), cierre: horaEcuador(480), dias: [0, 1, 2, 3, 4, 5, 6] },
  { numero: '9009', nombre: 'EJEMPLO Local dado de baja', direccion: 'Calle Muestra 31', lat: -2.18, lng: -79.89, clave: 'roble', estado: 'BAJA' },
  // En prueba sin fecha de fin, como las que ya estaban antes de que se pidiera.
  { numero: '9010', nombre: 'EJEMPLO Prueba sin fecha de fin', direccion: 'Calle Muestra 40', lat: -2.16, lng: -79.9, clave: 'brisa', estado: 'PRUEBA' },
];

// [cuenta, codigo, zona, minutos atrás, estado, operador(0|1), opciones]
const EVENTOS = [
  ['9001', 'ROB', '001', 1, 'PENDIENTE'],
  ['9002', 'SAB', '003', 34, 'PENDIENTE'],
  ['9002', 'BAT', '003', 190, 'PENDIENTE'],
  ['9003', 'ENE', null, 26, 'EN_ESPERA', 0],
  ['9004', 'PAN', '001', 7, 'EN_ATENCION', 1],
  ['9005', 'ROB', '002', 12, 'PENDIENTE'],
  ['9006', 'INC', '002', 4, 'PENDIENTE'],
  ['9007', 'ENE', null, 55, 'PENDIENTE'],
  ['9999', 'ROB', '001', 3, 'PENDIENTE'],
  ['9001', 'XYZ', '002', 18, 'PENDIENTE'],
  // Un sensor dañado que repite la misma señal: para «Agrupar por» y atender varias a la vez.
  ...[2, 4, 6, 8, 10, 13].map((m) => ['9003', 'SAB', '002', m, 'PENDIENTE']),
  ['9004', 'ROB', '002', 130, 'CERRADO', 0],
  ['9004', 'ENE', null, 240, 'CERRADO', 1],
  ['9001', 'SAB', '001', 300, 'CERRADO', 0],
  ['9002', 'ROB', '003', 420, 'CERRADO', 1],
  ['9003', 'PAN', '001', 600, 'CERRADO', 0],
  ['9001', 'BAT', null, 900, 'CERRADO', 1],
  ['9006', 'ENE', null, 1100, 'CERRADO', 0],
  ['9007', 'ROB', '001', 1300, 'CERRADO', 1],
  ['9008', 'PAN', '001', 1500, 'CERRADO', 0],
  ['9004', 'INC', '003', 2000, 'CERRADO', 1],
  ['9002', 'ENE', null, 2900, 'CERRADO', 0],
  ['9001', 'ROB', '002', 3400, 'CERRADO', 1],
  ['9003', 'SAB', '002', 4300, 'CERRADO', 0],
  ['9005', 'BAT', null, 5000, 'CERRADO', 1],
  ['9008', 'ENE', null, 5800, 'CERRADO', 0],
  // Unos 25 días hacia atrás, repartidos por cuenta y hora: para «Histórico» y «Reportes».
  ...Array.from({ length: 45 }, (_, i) => [
    ['9001', '9002', '9004', '9004', '9003', '9006', '9004', '9007'][i % 8], ['ROB', 'ENE', 'SAB', 'ROB', 'BAT', 'PAN'][i % 6],
    i % 3 ? '001' : null, 6200 + i * 670, 'CERRADO', i % 3 === 0 ? 1 : 0,
  ]),
];

// Señales informativas: quedan en «Señales» y no entran a la bandeja. 9008 NO trae apertura de hoy (para «Aún no
// abrió») ni 9007 señal de prueba reciente (para «Fallo de prueba»).
const INFORMATIVAS = [
  ['9001', 'PRU', 120], ['9002', 'PRU', 200], ['9003', 'PRU', 300], ['9004', 'PRU', 90],
  ['9007', 'PRU', 4300], ['9004', 'APE', 480], ['9004', 'CIE', 40], ['9001', 'APE', 500],
  // Cuenta de baja: hasta un robo queda solo registrado.
  ['9009', 'ROB', 25], ['9009', 'BAT', 95], ['9009', 'BAT', 215], ['9009', 'ENE', 700],
];

const MIN = 60_000;
const hace = (m) => new Date(Date.now() - m * MIN);

const db = new pg.Client({ connectionString: url });
await db.connect();
const q = (sql, params = []) => db.query(sql, params).then((r) => r.rows);

try {
  const [empresa] = await q('SELECT "id", "name" FROM "Company" WHERE "slug" = $1', [slug]);
  if (!empresa) throw new Error(`No existe la empresa «${slug}» en la base local.`);
  const [{ lista }] = await q(`SELECT to_regclass('"CentralCuentaBitacora"') IS NOT NULL AS "lista"`);
  if (!lista) throw new Error('Las tablas de la Central no existen todavía: arranca el backend una vez.');
  const c = empresa.id;

  await db.query('BEGIN');
  await quitar(c);
  if (!borrar) await crear(c);
  await db.query('COMMIT');
  console.log(borrar ? `Ejemplos de la Central quitados de ${empresa.name}.` : `Ejemplos de la Central creados en ${empresa.name}: ${CUENTAS.length} cuentas y ${EVENTOS.length} eventos.`);
  if (!borrar && conUsuarios) console.log(`Usuarios de prueba: ${USUARIOS.map((u) => u.email).join(', ')} (contraseña: la del administrador local de la empresa).`);
} catch (err) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await db.end();
}

/** Quita solo lo de ejemplo: cuentas y listas «EJEMPLO», sus señales y eventos, lo generado con el botón y los usuarios. */
async function quitar(c) {
  await db.query(`SELECT set_config('central.permitir_borrado', 'on', true)`);
  const cuentas = (await q(`SELECT "id", "numero" FROM "CentralCuenta" WHERE "companyId" = $1 AND "nombre" LIKE 'EJEMPLO%'`, [c]));
  const ids = cuentas.map((x) => x.id);
  const eventos = (await q(
    `SELECT e."id" FROM "CentralEvento" e LEFT JOIN "CentralSenal" s ON s."id" = e."senalId"
     WHERE e."companyId" = $1 AND (e."cuentaId" = ANY($2::int[]) OR s."origen" IN ('EJEMPLO', 'EJEMPLO_DATOS'))`,
    [c, ids],
  )).map((x) => x.id);
  await db.query('DELETE FROM "CentralHistorial" WHERE "eventoId" = ANY($1::int[])', [eventos]);
  await db.query('DELETE FROM "CentralEvento" WHERE "id" = ANY($1::int[])', [eventos]);
  await db.query(`DELETE FROM "CentralSenal" WHERE "companyId" = $1 AND ("cuentaId" = ANY($2::int[]) OR "origen" IN ('EJEMPLO', 'EJEMPLO_DATOS'))`, [c, ids]);
  await db.query('DELETE FROM "CentralCuentaBitacora" WHERE "companyId" = $1 AND "cuentaId" = ANY($2::int[])', [c, ids]);
  await db.query('DELETE FROM "CentralCuenta" WHERE "id" = ANY($1::int[])', [ids]);
  await db.query(`DELETE FROM "CentralCodigo" WHERE "companyId" = $1 AND "nombre" LIKE 'EJEMPLO%'`, [c]);
  await db.query(`DELETE FROM "CentralCatalogo" WHERE "companyId" = $1 AND "nombre" LIKE 'EJEMPLO%'`, [c]);
  await db.query(`DELETE FROM "Notification" WHERE "companyId" = $1 AND "link" = '/central/supervision'`, [c]);
  const usuarios = (await q('SELECT "id" FROM "User" WHERE "email" = ANY($1::text[])', [USUARIOS.map((u) => u.email)])).map((x) => x.id);
  if (usuarios.length) {
    await db.query('DELETE FROM "CentralSupervisor" WHERE "userId" = ANY($1::int[])', [usuarios]);
    if (borrar) {
      await db.query('DELETE FROM "UserPermission" WHERE "userId" = ANY($1::int[])', [usuarios]);
      await db.query('DELETE FROM "Notification" WHERE "userId" = ANY($1::int[])', [usuarios]);
      await db.query('DELETE FROM "UserPreference" WHERE "userId" = ANY($1::int[])', [usuarios]);
      // Si dejaron rastro en otra parte de la app, se desactivan en vez de borrarse.
      await db.query('SAVEPOINT usuarios');
      try {
        await db.query('DELETE FROM "User" WHERE "id" = ANY($1::int[])', [usuarios]);
      } catch {
        await db.query('ROLLBACK TO SAVEPOINT usuarios');
        await db.query('UPDATE "User" SET "isActive" = false WHERE "id" = ANY($1::int[])', [usuarios]);
      }
    }
  }
}

async function crear(c) {
  if (activar) {
    await db.query(
      `INSERT INTO "CompanySection" ("companyId", "section") SELECT $1::int, 'CENTRAL'
       WHERE NOT EXISTS (SELECT 1 FROM "CompanySection" WHERE "companyId" = $1 AND "section" = 'CENTRAL')`,
      [c],
    );
    for (const a of await q(`SELECT "id" FROM "User" WHERE "companyId" = $1 AND "role" = 'ADMIN'`, [c])) {
      await permiso(a.id, true, true);
    }
  }

  let operadores = [];
  if (conUsuarios) {
    const [modelo] = await q(`SELECT "password" FROM "User" WHERE "companyId" = $1 AND "role" = 'ADMIN' AND "isActive" ORDER BY "id" LIMIT 1`, [c]);
    if (!modelo) throw new Error('La empresa no tiene un administrador local del que copiar la contraseña.');
    for (const u of USUARIOS) {
      const [fila] = await q(
        `INSERT INTO "User" ("email", "password", "fullName", "role", "companyId", "isActive", "updatedAt")
         VALUES ($1, $2, $3, 'EMPLOYEE', $4, true, now())
         ON CONFLICT ("email") DO UPDATE SET "password" = EXCLUDED."password", "isActive" = true
         RETURNING "id"`,
        [u.email, modelo.password, u.nombre, c],
      );
      await db.query('DELETE FROM "UserPermission" WHERE "userId" = $1', [fila.id]);
      // Fila en todas las secciones (como al crear un usuario desde la app): solo lo de la Central queda encendido.
      for (const s of ['ADMIN', 'CACAO', 'COMPANY_SETTINGS', 'COMPANIES', 'RRHH', 'VENTAS', 'CONTRATACION_PUBLICA', 'OPERACIONES', 'CUSTODIAS', 'SISTEMAS', 'BITACORA', 'CONTABILIDAD', 'MARKETING', 'GERENCIA']) {
        await permiso(fila.id, false, false, s);
      }
      await permiso(fila.id, ...u.permiso);
      operadores.push({ id: fila.id, nombre: u.nombre });
      if (u.supervisor) await db.query('INSERT INTO "CentralSupervisor" ("companyId", "userId") VALUES ($1, $2) ON CONFLICT DO NOTHING', [c, fila.id]);
    }
  }
  if (operadores.length === 0) {
    const admins = await q(`SELECT "id", "fullName" AS "nombre" FROM "User" WHERE "companyId" = $1 AND "isActive" ORDER BY "id" LIMIT 2`, [c]);
    operadores = [admins[0], admins[1] ?? admins[0]];
  }

  for (const [codigo, nombre, funcion, prioridad, suena, requiere] of CODIGOS) {
    await db.query(
      `INSERT INTO "CentralCodigo" ("companyId", "codigo", "nombre", "funcion", "prioridad", "suena", "requiereAtencion")
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
      [c, codigo, nombre, funcion, prioridad, suena, requiere],
    );
  }
  for (const [tipo, nombres] of Object.entries(CATALOGOS)) {
    for (const nombre of nombres) {
      await db.query('INSERT INTO "CentralCatalogo" ("companyId", "tipo", "nombre") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [c, tipo, nombre]);
    }
  }

  // Enlace de muestra con hasta 3 clientes del Directorio (no se crea ni se cambia ninguno): primero los que tienen un
  // contrato de servicio, vigente o vencido, para ver «Servicios contratados».
  const clientes = await q(
    `SELECT k."id" FROM "SalesClient" k
     LEFT JOIN "SalesAgreement" a ON a."salesClientId" = k."id" AND a."status" = 'ACTIVO' AND a."kind" <> 'PRODUCTO'
     WHERE k."companyId" = $1 GROUP BY k."id"
     ORDER BY (count(a."id") = 0), (max(coalesce(a."endDate", '2999-01-01')) < now()), k."id" LIMIT 3`, [c]);
  const cuentas = new Map();
  let n = 0;
  for (const x of CUENTAS) {
    n += 1;
    const [ocupada] = await q('SELECT 1 FROM "CentralCuenta" WHERE "companyId" = $1 AND upper("numero") = upper($2)', [c, x.numero]);
    if (ocupada) throw new Error(`La cuenta ${x.numero} ya existe y no es de ejemplo; no se toca.`);
    const [fila] = await q(
      `INSERT INTO "CentralCuenta" ("companyId", "numero", "nombre", "direccion", "lat", "lng", "palabraClave", "notas", "estado",
         "horaApertura", "horaCierre", "dias", "pruebaCadaHoras", "zonas", "contactos", "usuariosPanel", "salesClientId", "equipos", "creadoEn")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, now() - interval '30 days') RETURNING "id"`,
      [c, x.numero, x.nombre, x.direccion, x.lat ?? null, x.lng ?? null, x.clave, 'EJEMPLO: datos inventados para probar la Central.',
        x.estado ?? 'ACTIVA', x.apertura ?? null, x.cierre ?? null, JSON.stringify(x.dias ?? [1, 2, 3, 4, 5]), x.prueba ?? null,
        JSON.stringify(zonas), JSON.stringify(x.sinContactos ? [] : contactos(n)), JSON.stringify(usuariosPanel),
        clientes[n - 1]?.id ?? null, JSON.stringify(EQUIPOS[x.numero] ?? [])],
    );
    if (x.pruebaHoras) {
      await db.query('UPDATE "CentralCuenta" SET "pruebaHasta" = $1 WHERE "id" = $2', [new Date(Date.now() + x.pruebaHoras * 60 * MIN), fila.id]);
    }
    await db.query(
      `INSERT INTO "CentralCuentaBitacora" ("companyId", "cuentaId", "usuarioNombre", "detalle") VALUES ($1, $2, 'Sistema', $3)`,
      [c, fila.id, 'EJEMPLO: cuenta creada por los datos de prueba'],
    );
    cuentas.set(x.numero, { ...x, id: fila.id });
  }

  const codigos = new Map(CODIGOS.map((k) => [k[0], k]));
  let serie = 0;
  const senal = async (numero, codigo, zona, fecha) => {
    serie += 1;
    const [s] = await q(
      `INSERT INTO "CentralSenal" ("companyId", "origen", "idExterno", "cuentaNumero", "cuentaId", "codigo", "zona", "ocurridaEn", "recibidaEn", "cuentaDeBaja")
       VALUES ($1, 'EJEMPLO_DATOS', $2, $3, $4, $5, $6, $7, $7, $8) RETURNING "id"`,
      [c, `datos-${serie}-${Date.now()}`, numero, cuentas.get(numero)?.id ?? null, codigo, zona, fecha, cuentas.get(numero)?.estado === 'BAJA'],
    );
    return s.id;
  };

  for (const [numero, codigo, m] of INFORMATIVAS) await senal(numero, codigo, null, hace(m));

  for (const [numero, codigo, zona, minutos, estado, op = 0] of EVENTOS) {
    const cuenta = cuentas.get(numero);
    const def = codigos.get(codigo);
    const fecha = hace(minutos);
    const operador = operadores[op];
    const enPrueba = cuenta?.estado === 'PRUEBA';
    const motivo = !cuenta ? 'CUENTA_DESCONOCIDA' : !def ? 'CODIGO_DESCONOCIDO' : 'CODIGO';
    const nombre = def?.[1] ?? `Código desconocido ${codigo}`;
    const titulo = !cuenta ? `Cuenta desconocida · ${nombre}` : nombre;
    const prioridad = !cuenta || !def ? Math.min(def?.[3] ?? 2, 2) : def[3];
    const suena = enPrueba ? false : !cuenta || !def ? true : def[4];
    const senalId = await senal(numero, codigo, zona, fecha);
    const tomado = estado === 'PENDIENTE' ? null : new Date(fecha.getTime() + (1 + (serie % 4)) * MIN);
    const cerrado = estado === 'CERRADO' ? new Date(tomado.getTime() + (3 + (serie % 9)) * MIN) : null;
    const resolucion = cerrado ? CATALOGOS.RESOLUCION[serie % 3] : null;
    const categoria = cerrado ? CATALOGOS.CATEGORIA[serie % 3] : null;
    const [e] = await q(
      `INSERT INTO "CentralEvento" ("companyId", "senalId", "cuentaId", "cuentaNumero", "codigo", "titulo", "zona", "zonaNombre",
         "prioridad", "suena", "motivo", "cuentaEnPrueba", "estado", "operadorId", "operadorNombre", "ocurridoEn", "creadoEn",
         "pendienteDesde", "tomadoEn", "cerradoEn", "cerradoPorId", "cerradoPorNombre", "resolucion", "categorizacion", "observacion")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING "id"`,
      [c, senalId, cuenta?.id ?? null, numero, codigo, titulo, zona, cuenta ? (zonas.find((z) => z.numero === zona)?.nombre ?? null) : null,
        prioridad, suena, motivo, enPrueba, estado, tomado ? operador.id : null, tomado ? operador.nombre : null, fecha,
        tomado, cerrado, cerrado ? operador.id : null, cerrado ? operador.nombre : null, resolucion, categoria,
        cerrado ? 'EJEMPLO: se habló con el contacto y quedó resuelto.' : null],
    );
    await db.query('UPDATE "CentralSenal" SET "eventoId" = $1 WHERE "id" = $2', [e.id, senalId]);
    const historia = [['ENTRADA', null, 'Sistema', `Entró la señal ${codigo} de la cuenta ${numero}`, fecha]];
    if (tomado) historia.push(['TOMADO', operador.id, operador.nombre, 'Tomó el evento', tomado]);
    if (estado === 'EN_ESPERA') historia.push(['ESPERA', operador.id, operador.nombre, 'Puso en espera: EJEMPLO el cliente llama en 10 minutos', new Date(tomado.getTime() + 2 * MIN)]);
    if (cerrado) {
      historia.push(['LLAMADA', operador.id, operador.nombre, 'Llamó a EJEMPLO Contacto: EJEMPLO Contestó, palabra clave correcta', new Date(tomado.getTime() + MIN)]);
      historia.push(['CERRADO', operador.id, operador.nombre, `Cerró · Resolución: ${resolucion} · Categorización: ${categoria}`, cerrado]);
    }
    for (const [tipo, uid, quien, detalle, cuando] of historia) {
      await db.query(
        `INSERT INTO "CentralHistorial" ("companyId", "eventoId", "tipo", "usuarioId", "usuarioNombre", "detalle", "creadoEn")
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [c, e.id, tipo, uid, quien, detalle, cuando],
      );
    }
  }

  async function permiso(userId, ver, escribir, seccion = 'CENTRAL') {
    await db.query(
      `INSERT INTO "UserPermission" ("userId", "section", "canView", "canWrite") VALUES ($1, $2, $3, $4)
       ON CONFLICT ("userId", "section") DO UPDATE SET "canView" = EXCLUDED."canView", "canWrite" = EXCLUDED."canWrite"`,
      [userId, seccion, ver, escribir],
    );
  }
}
