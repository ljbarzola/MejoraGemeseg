/**
 * Carga las órdenes YA TERMINADAS de 2026 del Excel del área, con sus entidades (2026-12-28, decisión de Leidy): así los meses pasados
 * cuadran al filtrar por región o entidad. Las entidades quedan «Inactivas» (todas sus órdenes FINALIZADAS): selectores, contadores,
 * RRHH y avisos las ocultan solos (ver entidades/entidad-historica.util.ts). NO se marcan archivadas: el Dashboard dejaría de contarlas.
 *
 *   node node_modules/ts-node/dist/bin.js --transpile-only scripts/cargar-cp-ordenes-pasadas.ts --excel <ruta> [--empresa 1] [--salida informe.md]
 *   ... --aplicar --confirmar-bd=<nombre de la BD>
 *
 * - Solo crea: una orden que ya está (mismo número y entidad) no se toca; una entidad que ya existe (mismo nombre sin tildes ni signos)
 *   se usa tal cual. No toca entidades ni contratos existentes, puestos, armas, facturado ni Drive.
 * - «Terminada» = fecha de fin anterior a hoy. Las sin fechas solo entran si el Excel las da de baja (Petroecuador): «Baja», sin fechas.
 * - No crea puestos de servicio: la cantidad del Excel queda en «Datos de la orden».
 * Por defecto SIMULA (transacción de solo lectura). Idempotente.
 */
import * as fs from 'fs';
import { Pool } from 'pg';
import { claveEntidad, diasEntre, enmascarar, leerExcel, Orden, r2, sinTildes, urlBase } from './cp-excel-ordenes.lib';
import { normalizarRegion, provinciaDeLugar, regionDeProvincia } from '../src/modules/contratacion-publica/dashboard/economista/cp-region.util';
import { armamentoDeDescripcion, horasDeDescripcion } from '../src/modules/contratacion-publica/dashboard/economista/cp-economista.schema';
import { cifraDelMes, ContratoEco, FiltroEco, resumenMes, valeLoFacturado } from '../src/modules/contratacion-publica/dashboard/economista/cp-economista.util';

const ORIGEN = 'HISTORICO_CP_NOV2026';
const args = process.argv.slice(2);
const opt = (n: string) => {
  const igual = args.find((a) => a.startsWith(`${n}=`));
  if (igual) return igual.slice(n.length + 1);
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const dia = (d: Date) => d.toISOString().slice(0, 10);
const relleno = (numero: string, objeto: string | null) => /^POR COMPLETAR/i.test(numero) || /fechas provisionales/i.test(objeto ?? '');
const usd = (n: number | null) => (n == null ? 'sin dato' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

(async () => {
  const excel = opt('--excel');
  if (!excel) throw new Error('Falta --excel <ruta del Excel del área>.');
  const aplicar = args.includes('--aplicar');
  const hoy = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10); // día de Ecuador
  const ordenes = await leerExcel(excel);
  const url = urlBase();
  const pool = new Pool({ connectionString: url, max: 1 });
  const cli = await pool.connect();
  try {
    const bd = (await cli.query('select current_database() as db')).rows[0].db as string;
    console.log(`Base: ${bd}  (${enmascarar(url)})`);
    console.log(`Modo: ${aplicar ? 'APLICAR' : 'SIMULACIÓN (no escribe nada)'}`);
    if (aplicar && opt('--confirmar-bd') !== bd) throw new Error(`Para aplicar hay que escribir --confirmar-bd=${bd}.`);
    await cli.query(aplicar ? 'BEGIN' : 'BEGIN READ ONLY');
    const empresa = Number(opt('--empresa') ?? (await cli.query('select "companyId" from "CPContrato" order by id limit 1')).rows[0]?.companyId);
    if (!empresa) throw new Error('No se sabe la empresa; usa --empresa.');

    const entidades: { id: number; nombre: string; archivada: boolean }[] = (
      await cli.query('select id, nombre, archivada from "CPEntidadPublica" where "companyId" = $1 order by id', [empresa])
    ).rows;
    const contratos: any[] = (
      await cli.query(
        `select c.id, c."entidadId", e.nombre as entidad, e.tipo as "tipoEntidad", e.provincia as "provinciaEntidad", e.archivada,
                c.numero, c.objeto, c.estado, c."fechaInicio", c."fechaFin", c."valorTotal", c."createdBy",
                x.provincia, x.region, x."duracionMeses", coalesce(x.baja, false) as baja
           from "CPContrato" c join "CPEntidadPublica" e on e.id = c."entidadId"
           left join "CPContratoEconomia" x on x."contratoId" = c.id
          where c."companyId" = $1`,
        [empresa],
      )
    ).rows;
    const facturado = new Map<string, number>(
      (await cli.query(`select mes, datos from "CPFotoMensual" where "companyId" = $1 and tipo = 'FACTURADO_AREA'`, [empresa])).rows.map((f: any) => [f.mes, Number(f.datos?.valor ?? 0)]),
    );
    const usuario = contratos.find((c) => c.createdBy)?.createdBy ?? (await cli.query('select id from "User" where "companyId" = $1 order by id limit 1', [empresa])).rows[0]?.id;

    const porClave = new Map<string, { id: number | null; nombre: string; provincias: Set<string> }>();
    for (const e of entidades) if (!porClave.has(claveEntidad(e.nombre))) porClave.set(claveEntidad(e.nombre), { id: e.id, nombre: e.nombre, provincias: new Set() });

    // ---------------- plan
    const plan: { o: Orden; clave: string; provincia: string | null; region: string | null; baja: boolean; conFechas: boolean; notas: string[] }[] = [];
    const yaEstan: Orden[] = [];
    const noCargadas: { o: Orden; motivo: string }[] = [];
    for (const o of ordenes) {
      const clave = claveEntidad(o.entidadExcel);
      const conFechas = !!o.inicio && !!o.fin;
      const bajaExcel = /BAJA/.test(sinTildes(o.estadoExcel ?? ''));
      const mismoNumero = contratos.filter((c) => sinTildes(c.numero) === sinTildes(o.numero));
      if (mismoNumero.some((c) => claveEntidad(c.entidad) === clave)) { yaEstan.push(o); continue; }
      if (conFechas ? o.fin! >= hoy : !bajaExcel) {
        noCargadas.push({ o, motivo: conFechas ? 'No ha terminado' : 'Sin fechas y no está dada de baja' });
        continue;
      }
      const notas = [...o.correcciones];
      if (o.puestos == null) notas.push('Sin cantidad de puestos en el Excel');
      if (o.facturaMensual === 0 && o.valorTotal) notas.push('El Excel trae valor mensual 0; se carga el monto total y el mensual sale de monto ÷ duración');
      if (!conFechas) notas.push('Dada de baja y sin fechas: se ve «Baja», no cuenta en ningún mes');
      if (mismoNumero.length) notas.push(`El mismo número ya lo tiene otra orden (${mismoNumero.map((c) => c.entidad).join(', ')})`);
      const provincia = provinciaDeLugar(o.lugar);
      const region = normalizarRegion(o.regionExcel) ?? regionDeProvincia(provincia);
      let ent = porClave.get(clave);
      if (!ent) porClave.set(clave, (ent = { id: null, nombre: o.entidadExcel, provincias: new Set() }));
      if (ent.id == null && provincia) ent.provincias.add(provincia);
      plan.push({ o, clave, provincia, region, baja: bajaExcel, conFechas, notas });
    }
    const nuevas = [...new Set(plan.map((p) => p.clave))].map((k) => porClave.get(k)!).filter((e) => e.id == null);
    const existentes = [...new Set(plan.map((p) => p.clave))].map((k) => porClave.get(k)!).filter((e) => e.id != null);
    const filaExiste = new Map(plan.map((p) => [p, porClave.get(p.clave)!.id != null]));

    // ---------------- cómo quedan las cifras (con el mismo código del Dashboard)
    const actuales: ContratoEco[] = contratos
      .filter((c) => !c.archivada)
      .map((c) => {
        const r = relleno(c.numero, c.objeto);
        const fin = dia(new Date(c.fechaFin));
        return {
          id: c.id, entidadId: c.entidadId, entidad: c.entidad, tipoEntidad: c.tipoEntidad, numero: c.numero, objeto: c.objeto,
          inicio: r ? null : dia(new Date(c.fechaInicio)), fin: r ? null : c.estado === 'FINALIZADO' && fin > hoy ? hoy : fin,
          valorTotal: c.valorTotal, region: c.region ?? regionDeProvincia(c.provincia ?? c.provinciaEntidad), provincia: c.provincia ?? c.provinciaEntidad,
          lugar: null, puestos: 0, horas: null, armamento: null, duracionMeses: c.duracionMeses, curDevengado: null, observacion: null, supervisor: null,
          baja: !!c.baja, estadoContrato: c.estado,
        } as ContratoEco;
      });
    const planeados: ContratoEco[] = plan.map((p, i) => ({
      id: -1 - i, entidadId: porClave.get(p.clave)!.id ?? -1000 - i, entidad: porClave.get(p.clave)!.nombre, tipoEntidad: 'PUBLICA', numero: p.o.numero, objeto: null,
      inicio: p.conFechas ? p.o.inicio : null, fin: p.conFechas ? p.o.fin : null, valorTotal: p.o.valorTotal != null ? r2(p.o.valorTotal) : null,
      region: p.region, provincia: p.provincia, lugar: p.o.lugar, puestos: p.o.puestos ?? 0, horas: null, armamento: null,
      duracionMeses: p.o.duracion != null ? Math.round(p.o.duracion) : null, curDevengado: null, observacion: null, supervisor: null, baja: p.baja, estadoContrato: 'FINALIZADO',
    }));
    const despues = [...actuales, ...planeados];
    const mesHoy = hoy.slice(0, 7);
    const meses = Array.from({ length: 12 }, (_, i) => `${hoy.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`).filter((m) => m <= mesHoy);
    const cifra = (lista: ContratoEco[], m: string, f: FiltroEco) => cifraDelMes(m, mesHoy, valeLoFacturado(f), facturado, (x) => resumenMes(lista, x, f).prorrateado).valor;
    const tablaPublicas = [
      '| Mes | Todos | Solo públicos | Públicos calculado con las órdenes: hoy | Después de cargar |',
      '|---|---|---|---|---|',
      ...meses.map((m) => `| ${m}${m === mesHoy ? ' (proy.)' : ''} | ${usd(cifra(despues, m, {}))} | ${usd(cifra(despues, m, { tipo: 'PUBLICA' }))} | ${usd(resumenMes(actuales, m, { tipo: 'PUBLICA' }).prorrateado)} | ${usd(resumenMes(despues, m, { tipo: 'PUBLICA' }).prorrateado)} |`),
    ].join('\n');
    const regiones = [...new Set(despues.map((c) => c.region ?? 'SIN_REGION'))].sort();
    const tablaRegiones = [
      `| Mes | ${regiones.map((r) => `${r} hoy | ${r} después`).join(' | ')} |`,
      `|---|${regiones.map(() => '---|---').join('|')}|`,
      ...meses.map((m) => `| ${m} | ${regiones.map((r) => `${usd(resumenMes(actuales, m, { region: r }).prorrateado)} | ${usd(resumenMes(despues, m, { region: r }).prorrateado)}`).join(' | ')} |`),
    ].join('\n');

    // ---------------- aplicar
    const creados: { entidades: number[]; contratos: number[] } = { entidades: [], contratos: [] };
    if (aplicar && plan.length) {
      if (!usuario) throw new Error('No hay usuario para firmar los contratos.');
      for (const e of nuevas) {
        const prov = e.provincias.size === 1 ? [...e.provincias][0] : null;
        const r = await cli.query(`insert into "CPEntidadPublica" (nombre, tipo, provincia, "companyId", "updatedAt") values ($1,'PUBLICA',$2,$3,now()) returning id`, [e.nombre, prov, empresa]);
        e.id = r.rows[0].id;
        creados.entidades.push(e.id!);
      }
      for (const p of plan) {
        const o = p.o;
        const base = o.descripcion ?? 'Servicio de vigilancia y seguridad privada';
        const r = await cli.query(
          `insert into "CPContrato" ("companyId","entidadId",numero,objeto,"fechaInicio","fechaFin","valorTotal",estado,"tipoCompra","plazoDias","createdBy","updatedAt")
           values ($1,$2,$3,$4,$5,$6,$7,'FINALIZADO',$8,$9,$10,now()) returning id`,
          [empresa, porClave.get(p.clave)!.id, o.numero, p.conFechas ? base : `${base} (datos del contrato por completar; fechas provisionales)`,
            p.conFechas ? o.inicio : '2026-07-01', p.conFechas ? o.fin : '2026-10-01', o.valorTotal != null ? r2(o.valorTotal) : null,
            o.numero.startsWith('CE-') ? 'Catálogo electrónico' : null, p.conFechas ? diasEntre(o.inicio!, o.fin!) : null, usuario],
        );
        const armas = o.armasColumnas;
        await cli.query(
          `insert into "CPContratoEconomia" ("contratoId","companyId","lugarServicio","provincia","region","puestosContratados","horasServicio","armamento","supervisor","duracionMeses","curDevengado","observacion","baja","origen",
             "armaLetal","armaMovil","armaFogueo","armaTraumatica","sinArma","decomiso","facturaMensualArea","variacionEmisionCur","variacionDesembolso","estadoArea")
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
          [r.rows[0].id, empresa, o.lugar, p.provincia, p.region, o.puestos, horasDeDescripcion(o.descripcion), armamentoDeDescripcion(o.descripcion), o.supervisor,
            o.duracion != null ? Math.round(o.duracion) : null, o.curDevengado != null ? Math.round(o.curDevengado) : null, o.observacion, p.baja, ORIGEN,
            armas.LETAL ?? null, armas.MOVIL ?? null, armas.FOGUEO ?? null, armas.TRAUMATICA ?? null, armas.SIN_ARMA ?? null, armas.DECOMISO ?? null,
            o.facturaMensual, o.variacionEmision, o.variacionDesembolso, o.estadoExcel?.slice(0, 80) ?? null],
        );
        creados.contratos.push(r.rows[0].id);
      }
    }
    await cli.query(aplicar ? 'COMMIT' : 'ROLLBACK');

    // ---------------- informe
    const contarDesde: string | null = (await cli.query(`select "contarDesde" from "CPCobroConfig" where "companyId" = $1`, [empresa]).catch(() => ({ rows: [] as any[] }))).rows[0]?.contarDesde ?? null;
    const enCobros = plan.filter((p) => !p.baja && p.conFechas && contarDesde && p.o.fin!.slice(0, 7) >= contarDesde);
    const sinPuestos = plan.filter((p) => p.o.puestos == null);
    const rango = (l: number[]) => (l.length ? `${Math.min(...l)}-${Math.max(...l)}` : '-');
    const resumen = `Órdenes del Excel: ${ordenes.length}. Ya estaban: ${yaEstan.length}. ${aplicar ? 'Cargadas' : 'A cargar'}: ${plan.length} (${plan.filter((p) => !p.baja).length} terminadas, ${plan.filter((p) => p.baja).length} de baja; ${sinPuestos.length} sin cantidad de puestos). Entidades nuevas: ${nuevas.length}; ya existentes que se usan: ${existentes.length}. No cargadas: ${noCargadas.length}.`;
    console.log(resumen);
    if (aplicar) console.log(`Creado: entidades id ${rango(creados.entidades)} (${creados.entidades.length}), contratos id ${rango(creados.contratos)} (${creados.contratos.length}).`);
    console.log(`Con meses que entrarían a «Cobros» (desde ${contarDesde ?? 'sin configurar'}): ${enCobros.length}`);
    const salida = opt('--salida');
    if (salida) {
      const lineas = [...plan].sort((a, b) => a.o.fila - b.o.fila).map((p) => `| ${p.o.fila} | ${porClave.get(p.clave)!.nombre} | ${filaExiste.get(p) ? 'Sí' : 'No, se crea'} | ${p.o.numero} | ${p.o.inicio ?? '-'} | ${p.o.fin ?? '-'} | ${p.o.puestos ?? 'sin dato'} | ${usd(p.o.valorTotal)} | ${p.region ?? '-'} | ${p.notas.join('; ')} |`);
      fs.writeFileSync(
        salida,
        [
          `# Órdenes terminadas de CP: ${aplicar ? 'aplicado' : 'simulación'} (base ${bd}, ${hoy})`, resumen,
          '## Órdenes', '| Fila | Entidad | ¿Existe? | Orden | Inicio | Fin | Puestos | Total sin IVA | Región | Notas |\n|---|---|---|---|---|---|---|---|---|---|', 
        ].join('\n\n') + `\n${lineas.join('\n')}\n\n` + [
          '## Sin cantidad de puestos (pedirla a CP)', sinPuestos.map((p) => `- Fila ${p.o.fila}: ${p.o.numero}, ${p.o.entidadExcel}`).join('\n') || 'Ninguna.',
          '## No cargadas', noCargadas.map((n) => `- Fila ${n.o.fila}: ${n.o.numero}, ${n.o.entidadExcel}. ${n.motivo}.`).join('\n') || 'Ninguna.',
          '## Cobros mes a mes', `Los avisos cuentan desde ${contarDesde ?? '(sin configurar)'}. Entrarían a «Cobros» ${enCobros.length} órdenes de las nuevas (mes sin factura ligada, igual que las ya cargadas):`, enCobros.map((p) => `- ${p.o.numero}, ${p.o.entidadExcel}: terminó ${p.o.fin}`).join('\n') || 'Ninguna.',
          '## Dashboard: «Solo públicos»', 'Las dos primeras columnas son lo que se ve en pantalla (meses cerrados: facturado real). Las dos últimas, el cálculo con las órdenes (el que usan los repartos por entidad y región).', tablaPublicas,
          '## Dashboard: filtro por región (cálculo con las órdenes)', tablaRegiones,
        ].join('\n\n') + '\n',
      );
      console.log(`Informe en ${salida}`);
    }
  } catch (e) {
    try { await cli.query('ROLLBACK'); } catch { /* ya cerrada */ }
    console.error('Falló y no se cambió nada:', (e as Error).message);
    process.exitCode = 1;
  } finally {
    cli.release();
    await pool.end();
  }
})();
