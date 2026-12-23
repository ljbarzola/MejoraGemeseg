/**
 * Datos de ejemplo del módulo «Documentos» (prefijo EJEMPLO) para ver el caso completo en pantalla.
 *
 *   node node_modules/ts-node/dist/bin.js --transpile-only scripts/cargar-documentos-ejemplo.ts [opciones]
 *
 *   --empresa <id>              Empresa (por defecto la primera que tiene entidades de Contratación Pública).
 *   --usuario <id>              Persona que pide y entrega los pedidos de ejemplo (por defecto, el primer usuario activo de la empresa).
 *   --aplicar --confirmar-bd <nombre>   Escribe de verdad (la base que se pasa debe ser la de DATABASE_URL). Sin --aplicar solo SIMULA:
 *                               corre todo dentro de una transacción y la deshace al final.
 *
 * Crea 6 documentos y 3 pedidos. NO sube nada a Drive (sin credenciales): los documentos llevan un enlace de ejemplo o una nota.
 * El arma del ejemplo es una real del inventario: solo se enlaza, no se modifica. Es idempotente (lo que ya existe con el mismo
 * nombre EJEMPLO no se repite) y no borra nada. Requiere que el servidor ya haya creado las tablas (arrancarlo una vez y abrir Documentos).
 */
import { Pool } from 'pg';

const args = process.argv.slice(2);
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const APLICAR = args.includes('--aplicar');

const hoyEc = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const masDias = (iso: string, d: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL.');
  const bd = new URL(url).pathname.replace('/', '');
  if (APLICAR && opt('--confirmar-bd') !== bd) throw new Error(`Para escribir hay que repetir el nombre de la base: --confirmar-bd ${bd}`);
  const pool = new Pool({ connectionString: url, max: 1 });
  const c = await pool.connect();
  const log = (t: string) => console.log(`${APLICAR ? '' : '[simulación] '}${t}`);
  try {
    await c.query('BEGIN');
    const hay = await c.query(`SELECT to_regclass('"DocTipo"') IS NOT NULL AS t, to_regclass('"DocDocumento"') IS NOT NULL AS d`);
    if (!hay.rows[0].t || !hay.rows[0].d) throw new Error('Todavía no existen las tablas de Documentos: arranca el servidor y abre la pantalla Documentos una vez.');

    const co = opt('--empresa')
      ? Number(opt('--empresa'))
      : (await c.query(`SELECT "companyId" FROM "CPEntidadPublica" ORDER BY "id" LIMIT 1`)).rows[0]?.companyId;
    if (!co) throw new Error('No encontré la empresa: pásala con --empresa.');
    log(`Base ${bd}, empresa ${co}.`);

    const tipoId = async (codigo: string): Promise<number> => {
      const r = await c.query(`SELECT "id" FROM "DocTipo" WHERE "companyId" = $1 AND "codigo" = $2`, [co, codigo]);
      if (!r.rows[0]) throw new Error(`Falta el tipo ${codigo}: abre Documentos una vez para que se cree el catálogo.`);
      return r.rows[0].id;
    };
    const hoy = hoyEc();

    const entidad = (await c.query(`SELECT "id", "nombre" FROM "CPEntidadPublica" WHERE "companyId" = $1 AND "archivada" = false ORDER BY "id" LIMIT 1`, [co])).rows[0];
    const arma = (
      await c.query(
        `SELECT "id", "serie", "clase", "marca" FROM "InvArma" WHERE "companyId" = $1 AND "estado" <> 'BAJA'
         ORDER BY (lower(coalesce("clase",'')) ~ '(fusil|rifle|carabina|escopeta)') DESC, "id" LIMIT 1`,
        [co],
      )
    ).rows[0];
    const usuario = opt('--usuario')
      ? Number(opt('--usuario'))
      : (await c.query(`SELECT "id" FROM "User" WHERE "companyId" = $1 AND "isActive" = true ORDER BY "id" LIMIT 1`, [co])).rows[0]?.id;
    const usuarioNombre: string | null = usuario ? (await c.query(`SELECT "fullName" FROM "User" WHERE "id" = $1`, [usuario])).rows[0]?.fullName ?? null : null;

    const docs: {
      titulo: string; tipo: string; alcance: string; provincia?: string; entidad?: boolean; arma?: boolean;
      numero?: string; emitido?: string; vence?: string; enlace?: string; nota?: string; notas?: string;
    }[] = [
      { titulo: 'EJEMPLO Permiso de operación', tipo: 'OPERACION', alcance: 'GENERAL', numero: 'EJ-OP-001', emitido: masDias(hoy, -330), vence: masDias(hoy, 400), enlace: 'https://ejemplo.invalid/permiso-operacion.pdf' },
      { titulo: 'EJEMPLO Póliza de responsabilidad civil', tipo: 'POLIZA_RC', alcance: 'GENERAL', numero: 'EJ-RC-014', emitido: masDias(hoy, -340), vence: masDias(hoy, 25), enlace: 'https://ejemplo.invalid/poliza-rc.pdf' },
      { titulo: 'EJEMPLO Póliza de vida y accidentes', tipo: 'POLIZA_VIDA', alcance: 'GENERAL', numero: 'EJ-VA-203', emitido: masDias(hoy, -375), vence: masDias(hoy, -10), nota: 'Póliza anterior, pendiente de renovar.' },
      { titulo: 'EJEMPLO Convenio marco', tipo: 'CONVENIO', alcance: 'ENTIDAD', entidad: true, numero: 'EJ-CM-2027', emitido: '2025-09-02', vence: '2027-09-02', enlace: 'https://ejemplo.invalid/convenio-marco.pdf' },
      { titulo: 'EJEMPLO Agencia Guayas', tipo: 'AGENCIA', alcance: 'PROVINCIA', provincia: 'Guayas', numero: 'EJ-AG-GY', emitido: masDias(hoy, -60), vence: masDias(hoy, 300), enlace: 'https://ejemplo.invalid/agencia-guayas.pdf' },
      { titulo: 'EJEMPLO Permiso del arma', tipo: 'ARMAS', alcance: 'ARMA', arma: true, numero: 'EJ-PA-77', emitido: masDias(hoy, -200), vence: masDias(hoy, 160), nota: 'Permiso del arma de ejemplo (solo enlazada, no se modifica el inventario).' },
    ];

    const idDoc: Record<string, number> = {};
    for (const d of docs) {
      const ya = await c.query(`SELECT "id" FROM "DocDocumento" WHERE "companyId" = $1 AND "nombre" = $2`, [co, d.titulo]);
      if (ya.rows[0]) { idDoc[d.tipo] = ya.rows[0].id; log(`Ya existe: ${d.titulo}`); continue; }
      if (d.entidad && !entidad) { log(`Salto ${d.titulo}: no hay entidades.`); continue; }
      if (d.arma && !arma) { log(`Salto ${d.titulo}: no hay armas en el inventario.`); continue; }
      const r = await c.query(
        `INSERT INTO "DocDocumento"
           ("companyId","tipoId","nombre","alcance","provincia","entidadId","entidadNombre","armaId","armaSerie","numero","emitidoEl","venceEl","responsableId","notas","creadoPorNombre")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date,$13,$14,$15) RETURNING "id"`,
        [co, await tipoId(d.tipo), d.titulo, d.alcance, d.provincia ?? null, d.entidad ? entidad.id : null, d.entidad ? entidad.nombre : null,
          d.arma ? arma.id : null, d.arma ? arma.serie : null, d.numero ?? null, d.emitido ?? null, d.vence ?? null, usuario ?? null, d.notas ?? null, usuarioNombre ?? 'EJEMPLO'],
      );
      idDoc[d.tipo] = r.rows[0].id;
      if (d.enlace || d.nota) {
        await c.query(
          `INSERT INTO "DocVersion" ("documentoId","companyId","numero","emitidoEl","venceEl","enlace","nota","subidoPorNombre","esActual")
           VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,true)`,
          [r.rows[0].id, co, d.numero ?? null, d.emitido ?? null, d.vence ?? null, d.enlace ?? null, d.nota ?? null, usuarioNombre ?? 'EJEMPLO'],
        );
      }
      log(`Documento creado: ${d.titulo}${d.arma ? ` (arma serie ${arma.serie}, solo enlazada)` : ''}`);
    }

    // ── Pedidos (generales de la empresa) ──
    if (!usuario) { log('Sin usuario: no se crean pedidos.'); }
    else {
      const pedidos: { nombre: string; tipo: string | null; documento?: string; limite: string; estado: 'PENDIENTE' | 'ENTREGADO'; origen?: 'ENLACE' | 'NOTA'; url?: string; nota?: string }[] = [
        { nombre: 'EJEMPLO Certificado de cumplimiento (con archivo)', tipo: 'OPERACION', limite: masDias(hoy, 10), estado: 'ENTREGADO', origen: 'ENLACE', url: 'https://ejemplo.invalid/certificado.pdf' },
        { nombre: 'EJEMPLO Dejar lista la carpeta', tipo: 'UNIFORMES', limite: masDias(hoy, 7), estado: 'ENTREGADO', origen: 'NOTA', nota: 'La carpeta quedó lista en la oficina de Quito.' },
        { nombre: 'EJEMPLO Renovación: Póliza de responsabilidad civil', tipo: null, documento: 'POLIZA_RC', limite: masDias(hoy, 20), estado: 'PENDIENTE' },
      ];
      for (const p of pedidos) {
        const ya = await c.query(
          `SELECT e."id" FROM "CPEntregaDocumento" e JOIN "CPSolicitudMensual" s ON s."id" = e."solicitudId" WHERE s."companyId" = $1 AND e."nombre" = $2`,
          [co, p.nombre],
        );
        if (ya.rows[0]) { log(`Ya existe el pedido: ${p.nombre}`); continue; }
        const anio = Number(p.limite.slice(0, 4)); const mes = Number(p.limite.slice(5, 7));
        let sol = (await c.query(
          `SELECT "id" FROM "CPSolicitudMensual" WHERE "companyId" = $1 AND "entidadId" IS NULL AND "entidadNombre" IS NULL AND "areaPide" IS NULL AND "anio" = $2 AND "mes" = $3 LIMIT 1`,
          [co, anio, mes],
        )).rows[0];
        if (!sol) {
          sol = (await c.query(
            `INSERT INTO "CPSolicitudMensual" ("companyId","anio","mes","estado","enviadaAt","createdBy","updatedAt") VALUES ($1,$2,$3,'ENVIADA',now(),$4,now()) RETURNING "id"`,
            [co, anio, mes, usuario],
          )).rows[0];
        }
        const docId = p.documento ? idDoc[p.documento] ?? null : null;
        const tId = p.tipo ? await tipoId(p.tipo) : p.documento ? await tipoId(p.documento) : null;
        const entregado = p.estado === 'ENTREGADO';
        const e = (await c.query(
          `INSERT INTO "CPEntregaDocumento"
             ("solicitudId","nombre","fechaLimite","estado","origen","url","pedidoPorId","pedidoPorNombre","entregadoPorId","entregadoPorNombre","entregadoAt","updatedAt")
           VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,now()) RETURNING "id"`,
          [sol.id, p.nombre, p.limite, p.estado, p.origen ?? null, p.url ?? null, usuario, usuarioNombre, entregado ? usuario : null, entregado ? usuarioNombre : null, entregado ? new Date() : null],
        )).rows[0];
        await c.query(`INSERT INTO "CPEntregaResponsable" ("entregaId","userId") VALUES ($1,$2)`, [e.id, usuario]);
        await c.query(`UPDATE "CPEntregaDocumento" SET "tipoId" = $2, "documentoId" = $3, "notaEntrega" = $4 WHERE "id" = $1`, [e.id, tId, docId, p.nota ?? null]);
        if (entregado) {
          await c.query(`INSERT INTO "CPEntregaHistorial" ("entregaId","accion","origen","usuarioId","usuarioNombre") VALUES ($1,'ENTREGADO',$2,$3,$4)`, [e.id, p.origen, usuario, usuarioNombre]);
        }
        log(`Pedido creado: ${p.nombre}`);
      }
    }

    await c.query(APLICAR ? 'COMMIT' : 'ROLLBACK');
    log(APLICAR ? 'Listo: datos escritos.' : 'Simulación terminada: no se escribió nada. Repite con --aplicar --confirmar-bd ' + bd + ' para escribirlos.');
  } catch (err) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
