/**
 * Puestos de 24 horas que se cargaron como 12 h con 1 guardia (2026-12-28, decisión de Leidy): el puesto funciona las 24 horas, con
 * una persona de día y otra de noche. Pasa a jornada 24H, mínimo 2 guardias por día y turnos Día 07:00-19:00 y Noche 19:00-07:00.
 * NO toca guardias asignados, horarios, celdas ni patrones. La plantilla (cantidadGuardias) solo sube a 2 si era menor.
 *
 *   node node_modules/ts-node/dist/bin.js --transpile-only scripts/cp-puestos-24h.ts --excel <ruta> [--empresa 1] [--salida informe.md]
 *   ... --aplicar --confirmar-bd=<nombre de la BD>
 *
 * Cuáles son: las órdenes cuya descripción en el Excel del área dice «24 horas» (mismo número de orden y entidad), y dentro de ellas
 * los puestos que siguen como los dejó la carga (12H, sin turnos, mínimo 1). Lo que alguien ya cambió no se toca y se lista.
 * Por defecto SIMULA (transacción de solo lectura). Idempotente: una segunda corrida no encuentra nada.
 */
import * as fs from 'fs';
import { Pool } from 'pg';
import { claveEntidad, enmascarar, leerExcel, sinTildes, urlBase } from './cp-excel-ordenes.lib';
import { horasDeDescripcion } from '../src/modules/contratacion-publica/dashboard/economista/cp-economista.schema';

const TURNOS = [
  { nombre: 'Día', horaInicio: '07:00', horaFin: '19:00', guardias: 1 },
  { nombre: 'Noche', horaInicio: '19:00', horaFin: '07:00', guardias: 1 },
];

const args = process.argv.slice(2);
const opt = (n: string) => {
  const igual = args.find((a) => a.startsWith(`${n}=`));
  if (igual) return igual.slice(n.length + 1);
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};

(async () => {
  const excel = opt('--excel');
  if (!excel) throw new Error('Falta --excel <ruta del Excel del área>.');
  const aplicar = args.includes('--aplicar');
  const ordenes = (await leerExcel(excel)).filter((o) => horasDeDescripcion(o.descripcion) === 24);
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
    const puestos: any[] = (
      await cli.query(
        `select p.id, p.nombre, p."tipoTurno", p."cantidadGuardias", p."guardiasSimultaneosRequeridos" as minimo, p.turnos, c.id as "contratoId", c.numero, e.nombre as entidad,
                (select count(*)::int from "CPPuestoGuardia" g where g."puestoId" = p.id) as asignados
           from "CPPuestoServicio" p join "CPContrato" c on c.id = p."contratoId" join "CPEntidadPublica" e on e.id = c."entidadId"
          where p."companyId" = $1 order by e.nombre, c.numero, p.id`,
        [empresa],
      )
    ).rows;
    const de24 = new Set(ordenes.map((o) => `${sinTildes(o.numero)}|${claveEntidad(o.entidadExcel)}`));
    const delas24 = puestos.filter((p) => de24.has(`${sinTildes(p.numero)}|${claveEntidad(p.entidad)}`));
    const cambiar = delas24.filter((p) => p.tipoTurno === '12H' && !(Array.isArray(p.turnos) && p.turnos.length) && p.minimo === 1);
    const otros = delas24.filter((p) => !cambiar.includes(p));
    for (const p of cambiar) {
      if (aplicar) {
        await cli.query(
          `update "CPPuestoServicio" set "tipoTurno" = '24H', "guardiasSimultaneosRequeridos" = 2, "cantidadGuardias" = greatest("cantidadGuardias", 2), turnos = $1::jsonb, "updatedAt" = now()
            where id = $2 and "companyId" = $3`,
          [JSON.stringify(TURNOS), p.id, empresa],
        );
      }
    }
    await cli.query(aplicar ? 'COMMIT' : 'ROLLBACK');

    const contratos = new Set(cambiar.map((p) => p.contratoId));
    const resumen = `Puestos ${aplicar ? 'cambiados' : 'que cambiarían'}: ${cambiar.length} en ${contratos.size} órdenes (${cambiar.filter((p) => p.asignados > 0).length} ya tienen guardias, que no se tocan; ${cambiar.filter((p) => p.cantidadGuardias < 2).length} suben su plantilla de 1 a 2). En órdenes de 24 horas y sin tocar: ${otros.length}.`;
    console.log(resumen);
    const fila = (p: any) => `| ${p.id} | ${p.entidad} | ${p.numero} | ${p.nombre} | ${p.tipoTurno} | ${p.cantidadGuardias} | ${p.minimo} | ${p.asignados} |`;
    const cab = '| Puesto | Entidad | Orden | Nombre | Hoy | Plantilla | Mínimo | Asignados |\n|---|---|---|---|---|---|---|---|';
    const salida = opt('--salida');
    if (salida) {
      fs.writeFileSync(
        salida,
        `# Puestos de 24 horas: ${aplicar ? 'aplicado' : 'simulación'} (base ${bd})\n\n${resumen}\n\nQuedan: 24H, mínimo 2 guardias por día, Día 07:00-19:00 (1) y Noche 19:00-07:00 (1). No se tocan guardias ni horarios.\n\n## ${aplicar ? 'Cambiados' : 'A cambiar'}\n\n${cab}\n${cambiar.map(fila).join('\n')}\n\n## En órdenes de 24 horas que no se tocan\n\n${otros.length ? `${cab}\n${otros.map(fila).join('\n')}` : 'Ninguno.'}\n`,
      );
      console.log(`Lista en ${salida}`);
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
