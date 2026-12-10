/**
 * Regenera `drive-padron-ejemplo.json` (árbol de Drive SIMULADO del padrón) a partir del personal de seguridad activo de la BD
 * local gemeseg_equipo, para que la lectura simulada cuente la misma historia que Guardias y el Reparto por puestos (2026-12-10):
 *   Público / Privado / Sin asignar → carpeta de la entidad (nombre EXACTO de la entidad del listado) → carpeta de la persona.
 *   ~85 % de las personas con carpeta en su entidad; ~15 % sin carpeta; y un puñado de cada inconsistencia (carpeta en otra
 *   entidad, nombre distinto, cédula distinta, cédula mal escrita, vacías, documentos que faltan, duplicadas, sin acceso y
 *   carpetas sin persona). Conserva la carpeta de administrativos del fixture anterior.
 * Solo LEE la BD y escribe el JSON; no llama a Google. Uso (desde backend/): node test/fixtures/generar-drive-padron-ejemplo.js
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(process.cwd(), '.env'), quiet: true });
const { Client } = require('pg');

const SALIDA = path.join(__dirname, 'drive-padron-ejemplo.json');
const ADMIN = 'EJEMPLOADMIN001';
const RAIZ = 'EJEMPLORAIZ0001';
let semilla = 20261210;
const azar = () => ((semilla = (semilla * 1664525 + 1013904223) % 4294967296) / 4294967296);
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
const barajar = (l) => { const x = [...l]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL.replace(/\?.*/, '') });
  await c.connect();
  if ((await c.query('select current_database() d')).rows[0].d !== 'gemeseg_equipo') throw new Error('Solo gemeseg_equipo');
  const personas = (await c.query(`
    SELECT g.id, g.nombre, g.cedula, e.nombre ent, e.tipo
      FROM "OpGuardia" g
      LEFT JOIN LATERAL (SELECT en.nombre, en.tipo FROM "AsignacionGuardia" a JOIN "Entidad" en ON en.id=a."entidadId"
                          WHERE a."companyId"=g."companyId" AND a.cedula=g.cedula AND a."fechaFin" IS NULL ORDER BY a."fechaInicio" DESC LIMIT 1) e ON true
     WHERE g."companyId"=1 AND g.activo AND g."areaOrg"='SEGURIDAD' ORDER BY g.id`)).rows;
  const entidadesTodas = (await c.query(`SELECT nombre, tipo FROM "Entidad" WHERE "companyId"=1 ORDER BY id`)).rows;
  await c.end();

  const anterior = JSON.parse(fs.readFileSync(SALIDA, 'utf8'));
  const nodos = [];
  let n = 0;
  const idF = () => `FIXFOLD${String(++n).padStart(6, '0')}x`;
  const idA = () => `FIXFILE${String(++n).padStart(6, '0')}x`;
  const fecha = () => `2026-${String(entre(9, 12)).padStart(2, '0')}-${String(entre(1, 28)).padStart(2, '0')}T${String(entre(7, 17)).padStart(2, '0')}:00:00Z`;
  const carpeta = (parentId, name, extra = {}) => { const x = { id: idF(), name, parentId, carpeta: true, modifiedTime: fecha(), ...extra }; nodos.push(x); return x; };
  const archivo = (parentId, name, mimeType = 'application/pdf') => nodos.push({ id: idA(), name, parentId, carpeta: false, modifiedTime: fecha(), mimeType });

  const pub = carpeta(RAIZ, 'Público'), pri = carpeta(RAIZ, 'Privado'), sin = carpeta(RAIZ, 'Sin asignar');
  const carpetaEntidad = {};
  for (const e of entidadesTodas) carpetaEntidad[e.nombre] = carpeta(e.tipo === 'PRIVADA' ? pri.id : pub.id, e.nombre, { modifiedTime: '2026-12-08T10:00:00Z' });
  const nombresEntidad = Object.keys(carpetaEntidad);

  const completo = (parentId, p) => {
    const ced = (p.cedula || '').replace(/\D/g, '');
    archivo(parentId, `Cedula ${p.nombre.split(' ')[0]}.pdf`);
    archivo(parentId, 'Contrato de trabajo.pdf');
    archivo(parentId, 'Certificado curso de seguridad.pdf');
    archivo(parentId, 'Antecedentes penales.pdf');
    const r = azar();
    if (r < 0.25) archivo(parentId, `Foto perfil ${ced.slice(-4) || 'x'}.jpg`, 'image/jpeg');
    if (r > 0.8) { const s = carpeta(parentId, 'Certificados 2026'); archivo(s.id, 'Certificado primeros auxilios.pdf'); archivo(s.id, 'Certificado armas no letales.pdf'); }
  };
  const nombreCarpeta = (p, cedula = p.cedula) => (/^\d{10}$/.test(cedula || '') ? `${p.nombre} - ${cedula}` : p.nombre);
  const padreDe = (p) => (p.ent ? carpetaEntidad[p.ent] : sin);

  // Reparto de casos (ids de persona, sin repetir).
  const ids = barajar(personas.map((p) => p.id));
  const sacar = (k) => ids.splice(0, k);
  const sinCarpeta = new Set(sacar(Math.round(personas.length * 0.15)));
  const casos = { otraEntidad: new Set(sacar(5)), nombre: new Set(sacar(3)), cedulaOtra: new Set(sacar(3)), cedulaMal: new Set(sacar(3)), vacia: new Set(sacar(4)), faltan: new Set(sacar(9)), duplicada: new Set(sacar(3)), sinAcceso: new Set(sacar(2)) };
  const aparte = (otras) => (nombresEntidad.filter((x) => x !== otras)[entre(0, nombresEntidad.length - 2)]);

  for (const p of personas) {
    if (sinCarpeta.has(p.id)) continue;
    const padre = padreDe(p);
    if (casos.otraEntidad.has(p.id)) { const f = carpeta(carpetaEntidad[aparte(p.ent)].id, nombreCarpeta(p)); completo(f.id, p); continue; }
    if (casos.nombre.has(p.id)) { const f = carpeta(padre.id, /^\d{10}$/.test(p.cedula || '') ? `Quispe Tamayo Hernán Rolando - ${p.cedula}` : 'Quispe Tamayo Hernán Rolando'); completo(f.id, p); continue; }
    if (casos.cedulaOtra.has(p.id)) { const f = carpeta(padre.id, `${p.nombre} - 17${String(entre(10000000, 99999999))}`); completo(f.id, p); continue; }
    if (casos.cedulaMal.has(p.id)) { const f = carpeta(padre.id, `${p.nombre} - ${String(p.cedula || '1700000000').slice(0, 9)}`); completo(f.id, p); continue; }
    if (casos.vacia.has(p.id)) { carpeta(padre.id, nombreCarpeta(p)); continue; }
    if (casos.faltan.has(p.id)) { const f = carpeta(padre.id, nombreCarpeta(p)); archivo(f.id, 'Cedula escaneada.pdf'); archivo(f.id, 'Antecedentes penales.pdf'); continue; }
    if (casos.sinAcceso.has(p.id)) { carpeta(padre.id, nombreCarpeta(p), { denegado: true }); continue; }
    const f = carpeta(padre.id, nombreCarpeta(p));
    completo(f.id, p);
    if (casos.duplicada.has(p.id)) { const d = carpeta(carpetaEntidad[aparte(p.ent)].id, nombreCarpeta(p)); archivo(d.id, 'Cedula copia.pdf'); archivo(d.id, 'Contrato de trabajo.pdf'); }
  }
  // Carpetas sin persona del listado (huérfanas).
  for (const [nom, ent] of [['Vásquez Ordóñez Camila Estefanía', null], ['Ñauta Chuquimarca José Luis', null], ['Tello Burbano Mayra Alexandra - 1712300456', null], ['Intriago Zambrano Wilmer Fabián', null], ['Cevallos Pinto Marlon Steven - 0912300456', null]]) {
    const f = carpeta(carpetaEntidad[nombresEntidad[entre(0, nombresEntidad.length - 1)]].id, nom);
    archivo(f.id, 'Cedula.pdf'); archivo(f.id, 'Contrato de trabajo.pdf');
  }
  // Administrativos: se conserva lo del fixture anterior (raíz propia).
  const por = new Map(anterior.nodos.map((x) => [x.id, x]));
  const raizDe = (x) => { while (x && por.has(x.parentId)) x = por.get(x.parentId); return x && x.parentId; };
  // Se les cambia el id (prefijo) para que no choque con los nuevos.
  const reid = (id) => (id === ADMIN || id.startsWith('ADM') ? id : 'ADM' + id);
  for (const x of anterior.nodos) if (raizDe(x) === ANTERIOR_ADMIN(anterior)) nodos.push({ ...x, id: reid(x.id), parentId: reid(x.parentId) });
  function ANTERIOR_ADMIN(a) { return a.adminRootId || ADMIN; }

  fs.writeFileSync(SALIDA, JSON.stringify({ rootId: RAIZ, adminRootId: ADMIN, nodos }, null, 1));
  const conCarpeta = personas.length - sinCarpeta.size;
  console.log(`personas ${personas.length}; con carpeta ${conCarpeta} (${Math.round((conCarpeta / personas.length) * 100)} %); sin carpeta ${sinCarpeta.size}; nodos ${nodos.length}`);
  console.log(Object.fromEntries(Object.entries(casos).map(([k, v]) => [k, v.size])));
})().catch((e) => { console.error(e.message); process.exit(1); });
