import type { PuestoSalida } from './padron-puestos-salida.util';
import { BadRequestException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../utils/entidad-folder-format.util';
import { PadronCoreService } from './padron-core.service';
import { PadronService, PersonaFila } from './padron.service';
import {
  AREA_ORG_ETIQUETA,
  RANGOS_ANTIGUEDAD,
  RANGOS_EDAD,
  SIN_DATO_PERFIL,
  edadEn,
  estadoEntrenamiento,
  hoyEcuadorDia,
  mesesCompletos,
  porcentajeRotacion,
  rangoAntiguedad,
  rangoEdad,
} from './padron.util';

/**
 * Reportes de RRHH sobre el padrón (2026-12-15): perfil del personal (sexo, edad, antigüedad, estado civil, provincia, cargo,
 * entidad, puesto, público/privado, entrenamiento) y altas y salidas por mes (rotación) leyendo los PERIODOS laborales.
 * Solo lee: no escribe nada. Todo sale de `PadronService.listar` (la misma fuente que la tabla de Guardias) para que las
 * cifras coincidan con las listas.
 *
 * Criterios (los mismos que explica «Cómo se calcula» en la pantalla):
 *  - Edad: años cumplidos hoy, desde la fecha de nacimiento de la ficha.
 *  - Antigüedad: meses completos desde la fecha de ingreso del periodo VIGENTE (un reingreso reinicia la cuenta). Quien ya
 *    salió cuenta hasta su fecha de salida.
 *  - Provincia de trabajo: la de la entidad de su puesto (o, sin puesto, la escrita en la persona o la de su asignación vieja).
 *  - Entidad y puesto: los de sus puestos en contratos activos; quien tiene varios cuenta en cada uno.
 *  - Altas y salidas: cada periodo laboral aporta un alta (su ingreso) y, si cerró, una salida. Un reingreso es una alta nueva.
 */

type Estado = 'activos' | 'inactivos' | 'todos';
const SIN = SIN_DATO_PERFIL;

export interface PerfilPersona {
  id: number;
  nombre: string;
  cedula: string;
  cargo: string;
  area: string;
  sexo: string;
  estadoCivil: string;
  edad: number | null;
  antiguedadMeses: number | null;
  fechaIngreso: string | null;
  fechaSalida: string | null;
  motivoSalida: string;
  provincia: string;
  residencia: string;
  entidad: string;
  puesto: string;
  tipo: string;
  entrenamiento: string;
  entrenamientoVence: string | null;
  /** false = su cargo no entra en las tarjetas de entrenamiento ni de niveles. */
  cuentaEntrenamiento: boolean;
  activo: boolean;
  /** Cuántos periodos laborales tiene (más de 1 = reingresó). */
  periodos: number;
  /** El grupo de la persona en cada tarjeta (puede ser más de uno: entidad y puesto). */
  g: Record<string, string[]>;
}

export interface FilaPerfil { etiqueta: string; cantidad: number }
export interface TarjetaPerfil { clave: string; titulo: string; hint: string; filas: FilaPerfil[]; total: number }

export interface MesMovimientos {
  mes: string;
  altas: number;
  reingresos: number;
  salidas: number;
  salidasQueCuentan: number;
  activosInicio: number;
  activosCierre: number;
  rotacionBruta: number | null;
  rotacionNeta: number | null;
  porMotivo: Record<string, number>;
  porSexo: Record<string, number>;
}
export interface EventoMovimiento {
  mes: string;
  tipo: 'alta' | 'salida';
  personaId: number;
  fecha: string;
  reingreso: boolean;
  motivo: string;
  cuentaRotacion: boolean | null;
  /** Solo salidas: entidades donde estaba al salir (vacío = no se sabe). */
  entidades?: string[];
}

interface PeriodoFila {
  personaId: number; fechaIngreso: string | null; fechaSalida: string | null; motivoSalidaId: number | null;
  /** Entidad y puesto que tenía al salir (se guarda desde 2026-12-29). */
  puestosSalida?: PuestoSalida[] | null;
}

const entidadesDe = (lista: PuestoSalida[] | null | undefined) => [...new Set((lista ?? []).map((x) => x.entidad).filter(Boolean))];

const etiquetaTipo = (t: string | null | undefined) => (t === 'PUBLICA' ? 'Público' : t === 'PRIVADA' ? 'Privado' : SIN);
const limpiarTexto = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();
/** Para agrupar lo escrito a mano (lugar de residencia) sin que «Guayaquil», «guayaquil » y «GUAYAQUIL» sean tres. */
const claveTexto = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const mayusInicial = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
const finDeMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
const pad2 = (n: number) => String(n).padStart(2, '0');

@Injectable()
export class PadronPerfilService {
  private readonly logger = new Logger(PadronPerfilService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly padron: PadronService,
    private readonly core: PadronCoreService,
  ) {}

  async perfil(companyId: number, q: { estado?: string; entidad?: string; provincia?: string; anio?: string }) {
    const estado: Estado = q.estado === 'inactivos' || q.estado === 'todos' ? q.estado : 'activos';
    const hoy = hoyEcuadorDia();
    const anioActual = Number(hoy.slice(0, 4));
    const anioPedido = q.anio === undefined || q.anio === '' ? anioActual : Number(q.anio);
    if (!Number.isInteger(anioPedido) || anioPedido < 2000 || anioPedido > anioActual) throw new BadRequestException('El año no es válido.');
    const entidadFiltro = limpiarTexto(q.entidad);
    const provinciaFiltro = limpiarTexto(q.provincia);

    try {
      const [{ personas: padron }, motivos, asignaciones, periodosBd, marca] = await Promise.all([
        this.padron.listar(companyId),
        this.core.listarMotivos(companyId),
        this.prisma.asignacionGuardia.findMany({
          where: { companyId, fechaFin: null },
          select: { cedula: true, entidad: { select: { nombre: true, tipo: true } } },
        }),
        this.prisma.$queryRaw<PeriodoFila[]>`
          SELECT "personaId", to_char("fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", to_char("fechaSalida", 'YYYY-MM-DD') AS "fechaSalida", "motivoSalidaId", "puestosSalida"
            FROM "PersonaPeriodoLaboral" WHERE "companyId" = ${companyId}`,
        this.prisma.$queryRaw<{ fecha: string }[]>`
          SELECT to_char("fecha", 'YYYY-MM-DD') AS "fecha" FROM "RrhhMarcaFecha" WHERE "clave" = 'ENTIDAD_AL_SALIR'`,
      ]);
      const motivoPorId = new Map(motivos.map((m) => [m.id, m]));
      const asigPorClave = new Map(asignaciones.map((a) => [a.cedula, a.entidad]));

      // Periodos por persona; quien aún no tiene filas (no debería pasar: se siembran al arrancar) se lee de su fila del padrón.
      const periodosDe = new Map<number, PeriodoFila[]>();
      for (const p of periodosBd) periodosDe.set(p.personaId, [...(periodosDe.get(p.personaId) ?? []), p]);
      for (const p of padron) {
        if (!periodosDe.has(p.id)) periodosDe.set(p.id, [{ personaId: p.id, fechaIngreso: p.fechaIngreso, fechaSalida: p.fechaSalida, motivoSalidaId: p.motivoSalidaId }]);
      }

      const todas = padron.map((p) => this.armarPersona(p, hoy, asigPorClave, periodosDe.get(p.id) ?? []));

      // Opciones de los filtros: salen de TODO el personal (no cambian al filtrar).
      const entidades = [...new Set(todas.flatMap((p) => p.g.entidad).filter((e) => e !== SIN))].sort((a, b) => a.localeCompare(b, 'es'));
      const provincias = [...new Set(todas.map((p) => p.provincia).filter((v) => v !== SIN))].sort((a, b) => a.localeCompare(b, 'es'));

      // Filtros de entidad y provincia (el de estado solo cuenta para el perfil).
      const enAlcance = todas.filter((p) => (!entidadFiltro || p.g.entidad.includes(entidadFiltro)) && (!provinciaFiltro || p.provincia === provinciaFiltro));
      const base = enAlcance.filter((p) => (estado === 'todos' ? true : estado === 'activos' ? p.activo : !p.activo));

      const tarjetas = this.tarjetas(base);
      const resumen = this.resumen(base, enAlcance);
      const movimientos = this.movimientos(anioPedido, anioActual, hoy, enAlcance, periodosDe, motivoPorId);

      return {
        generadoEn: new Date().toISOString(),
        hoy,
        filtros: { estado, entidad: entidadFiltro || null, provincia: provinciaFiltro || null },
        opciones: { entidades, provincias },
        resumen,
        tarjetas,
        personas: enAlcance,
        movimientos: { ...movimientos, entidadDesde: marca?.[0]?.fecha ?? null },
      };
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`perfil de RRHH: ${(err as Error).message}`, (err as Error).stack);
      throw new InternalServerErrorException('No se pudieron armar los reportes de RRHH. Inténtalo de nuevo.');
    }
  }

  // ───────────────────────────── Una persona ─────────────────────────────

  private armarPersona(
    p: PersonaFila, hoy: string, asigPorClave: Map<string, { nombre: string; tipo: string }>, periodos: PeriodoFila[],
  ): PerfilPersona {
    const asig = [p.clave, p.cedula].map((k) => (k ? asigPorClave.get(k) : undefined)).find(Boolean);
    // Entidad y puesto: los de sus puestos en contratos activos; sin puesto, la asignación vieja de RRHH.
    const entidades = [...new Set(p.puestos.map((u) => u.entidad))];
    if (!entidades.length && asig) entidades.push(asig.nombre);
    // Quien ya salió y no conserva puesto: la entidad que tenía al salir.
    if (!entidades.length && !p.activo) entidades.push(...entidadesDe(periodos.find((x) => x.fechaSalida === p.fechaSalida)?.puestosSalida));
    const puestos = [...new Set(p.puestos.map((u) => `${u.puesto} (${u.entidad})`))];
    const provincia = p.provincia || (asig ? provinciaDeNombreEntidad(asig.nombre) : null) || SIN;
    const tipo = etiquetaTipo(p.asignacion?.tipo ?? asig?.tipo);
    const residencia = limpiarTexto(p.lugarResidencia);

    const edad = edadEn(p.fechaNacimiento, hoy);
    // Antigüedad: desde el ingreso del periodo vigente; quien ya salió, hasta su salida (sin fecha de salida no se puede medir).
    const hasta = p.activo ? hoy : p.fechaSalida;
    const antiguedadMeses = mesesCompletos(p.fechaIngreso, hasta);
    const ent = p.activo ? estadoEntrenamiento(p.entrenamientoVence, hoy) : null;
    const cuentaEntr = p.cuentaEntrenamiento;
    const entrenamiento = !cuentaEntr ? 'No aplica' : ent === null ? 'No aplica (ya salió)'
      : ent === 'VIGENTE' ? 'Vigente' : ent === 'POR_VENCER' ? 'Por vencer' : ent === 'VENCIDO' ? 'Vencido' : SIN;
    const niveles = p.nivelI === null && p.nivelII === null ? SIN
      : p.nivelI && p.nivelII ? 'Nivel I y II' : p.nivelII ? 'Solo Nivel II' : p.nivelI ? 'Solo Nivel I' : 'Sin nivel';

    const sexo = p.sexo || SIN;
    const estadoCivil = p.estadoCivil || SIN;
    const cargo = p.cargo || 'Sin cargo';
    const area = AREA_ORG_ETIQUETA[p.areaOrg] ?? p.areaOrg;
    return {
      id: p.id,
      nombre: p.nombre,
      cedula: p.cedula ?? '',
      cargo,
      area,
      sexo,
      estadoCivil,
      edad,
      antiguedadMeses,
      fechaIngreso: p.fechaIngreso,
      fechaSalida: p.fechaSalida,
      motivoSalida: p.motivoSalida ?? '',
      provincia,
      residencia,
      entidad: entidades.join('; '),
      puesto: puestos.join('; '),
      tipo,
      entrenamiento,
      entrenamientoVence: cuentaEntr ? p.entrenamientoVence : null,
      cuentaEntrenamiento: cuentaEntr,
      activo: p.activo,
      periodos: periodos.length || 1,
      g: {
        sexo: [sexo],
        edad: [rangoEdad(edad)],
        antiguedad: [rangoAntiguedad(antiguedadMeses)],
        estadoCivil: [estadoCivil],
        provincia: [provincia],
        residencia: [residencia ? mayusInicial(residencia) : SIN],
        cargo: [cargo],
        area: [area],
        entidad: entidades.length ? entidades : [SIN],
        puesto: puestos.length ? puestos : [SIN],
        tipo: [tipo],
        // Sin grupo = no se cuenta en esas tarjetas (ni como «Sin dato»).
        entrenamiento: cuentaEntr ? [entrenamiento] : [],
        niveles: cuentaEntr ? [niveles] : [],
      },
    };
  }

  // ───────────────────────────── Tarjetas ─────────────────────────────

  private tarjetas(base: PerfilPersona[]): TarjetaPerfil[] {
    const contar = (clave: string, orden?: readonly string[]): FilaPerfil[] => {
      const mapa = new Map<string, { etiqueta: string; cantidad: number; k: string }>();
      for (const p of base) {
        for (const etiqueta of p.g[clave]) {
          // Lo escrito a mano (residencia) se une sin importar mayúsculas ni tildes; manda la primera escritura.
          const k = claveTexto(etiqueta);
          const f = mapa.get(k) ?? { etiqueta, cantidad: 0, k };
          f.cantidad++;
          mapa.set(k, f);
        }
      }
      const filas = [...mapa.values()];
      const rango = (e: string) => (orden ? (orden.indexOf(e) >= 0 ? orden.indexOf(e) : orden.length) : 0);
      return filas
        .sort((a, b) => {
          if (a.etiqueta === SIN || b.etiqueta === SIN) return a.etiqueta === SIN ? 1 : -1;
          return orden ? rango(a.etiqueta) - rango(b.etiqueta) : b.cantidad - a.cantidad || a.etiqueta.localeCompare(b.etiqueta, 'es');
        })
        .map(({ etiqueta, cantidad }) => ({ etiqueta, cantidad }));
    };
    const t = (clave: string, titulo: string, hint: string, orden?: readonly string[]): TarjetaPerfil => {
      const total = clave === 'entrenamiento' || clave === 'niveles' ? base.filter((p) => p.cuentaEntrenamiento).length : base.length;
      return { clave, titulo, hint, filas: contar(clave, orden), total };
    };
    return [
      t('sexo', 'Por sexo', 'Hombres y mujeres.', ['Masculino', 'Femenino']),
      t('edad', 'Por rango de edad', 'Años cumplidos hoy. Atención: 56 o más y 18 a 25.', RANGOS_EDAD),
      t('antiguedad', 'Por antigüedad', 'Desde la fecha de ingreso del periodo vigente.', RANGOS_ANTIGUEDAD),
      t('estadoCivil', 'Por estado civil', 'Según la ficha de cada persona.'),
      t('provincia', 'Por provincia de trabajo', 'La de la entidad donde trabaja.'),
      t('residencia', 'Por lugar de residencia', 'Como está escrito en la ficha.'),
      t('cargo', 'Por cargo', 'El cargo del listado.'),
      t('area', 'Por área', 'Personal de seguridad o administrativo.'),
      t('tipo', 'Público o privado', 'Según la entidad donde trabaja.', ['Público', 'Privado']),
      t('entidad', 'Por entidad', 'Quien trabaja en varias cuenta en cada una.'),
      t('puesto', 'Por puesto de servicio', 'Puesto y, entre paréntesis, su entidad.'),
      t('entrenamiento', 'Estado del entrenamiento', 'Vigente, por vencer (60 días o menos) o vencido.', ['Vigente', 'Por vencer', 'Vencido', 'No aplica (ya salió)']),
      t('niveles', 'Niveles de capacitación', 'Nivel I y Nivel II registrados en la ficha.', ['Nivel I y II', 'Solo Nivel II', 'Solo Nivel I', 'Sin nivel']),
    ];
  }

  private resumen(base: PerfilPersona[], enAlcance: PerfilPersona[]) {
    const promedio = (v: number[]) => (v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null);
    const edades = base.flatMap((p) => (p.edad === null ? [] : [p.edad]));
    const meses = base.flatMap((p) => (p.antiguedadMeses === null ? [] : [p.antiguedadMeses]));
    const mujeres = base.filter((p) => p.sexo === 'Femenino').length;
    const hombres = base.filter((p) => p.sexo === 'Masculino').length;
    return {
      personas: base.length,
      activos: enAlcance.filter((p) => p.activo).length,
      inactivos: enAlcance.filter((p) => !p.activo).length,
      edadPromedio: promedio(edades),
      conEdad: edades.length,
      antiguedadPromedioMeses: promedio(meses),
      conAntiguedad: meses.length,
      mujeres,
      hombres,
      mayores56: base.filter((p) => p.edad !== null && p.edad >= 56).length,
      jovenes18a25: base.filter((p) => p.edad !== null && p.edad >= 18 && p.edad <= 25).length,
      entrenamientoVencido: base.filter((p) => p.entrenamiento === 'Vencido').length,
      entrenamientoPorVencer: base.filter((p) => p.entrenamiento === 'Por vencer').length,
    };
  }

  // ───────────────────────────── Altas y salidas por mes ─────────────────────────────

  private movimientos(
    anio: number, anioActual: number, hoy: string, personas: PerfilPersona[], periodosDe: Map<number, PeriodoFila[]>,
    motivoPorId: Map<number, { nombre: string; cuentaRotacion: boolean }>,
  ) {
    const sexoDe = new Map(personas.map((p) => [p.id, p.sexo]));
    const personaDe = new Map(personas.map((p) => [p.id, p]));
    const ultimoMes = anio === anioActual ? Number(hoy.slice(5, 7)) : 12;

    // Todos los periodos de las personas en alcance, con su orden por persona (el primero NO es reingreso, los siguientes sí).
    // Una persona dada de baja SIN fecha de salida no se puede ubicar en el tiempo: su alta cuenta, pero no está en servicio en ningún mes
    // (igual que en el Resumen del mes; se avisa en «Datos por completar»).
    const periodos: (PeriodoFila & { reingreso: boolean; sinCerrar: boolean })[] = [];
    for (const p of personas) {
      const lista = [...(periodosDe.get(p.id) ?? [])].sort((a, b) => (a.fechaIngreso ?? '').localeCompare(b.fechaIngreso ?? ''));
      lista.forEach((x, i) => periodos.push({ ...x, reingreso: i > 0, sinCerrar: !p.activo && x.fechaSalida === null && i === lista.length - 1 }));
    }

    const enServicio = (x: PeriodoFila & { sinCerrar?: boolean }, dia: string) => !x.sinCerrar && (!x.fechaIngreso || x.fechaIngreso <= dia) && (!x.fechaSalida || x.fechaSalida > dia);
    const activosEn = (dia: string) => periodos.filter((x) => enServicio(x, dia)).length;
    const activosPorSexoEn = (dia: string) => {
      const o: Record<string, number> = {};
      for (const x of periodos) if (enServicio(x, dia)) { const s = sexoDe.get(x.personaId) ?? SIN; o[s] = (o[s] ?? 0) + 1; }
      return o;
    };
    const nombreMotivo = (id: number | null) => (id ? (motivoPorId.get(id)?.nombre ?? 'Sin motivo registrado') : 'Sin motivo registrado');
    const cuenta = (id: number | null) => (id ? (motivoPorId.get(id)?.cuentaRotacion ?? true) : true);

    const eventos: EventoMovimiento[] = [];
    const meses: MesMovimientos[] = [];
    const motivosUsados = new Map<string, { nombre: string; cuentaRotacion: boolean; total: number }>();
    for (let m = 1; m <= ultimoMes; m++) {
      const desde = `${anio}-${pad2(m)}-01`;
      const hasta = finDeMes(anio, m);
      const mes = `${anio}-${pad2(m)}`;
      const altas = periodos.filter((x) => x.fechaIngreso && x.fechaIngreso >= desde && x.fechaIngreso <= hasta);
      const salidas = periodos.filter((x) => x.fechaSalida && x.fechaSalida >= desde && x.fechaSalida <= hasta);
      const cierreAnterior = new Date(Date.UTC(anio, m - 1, 0)).toISOString().slice(0, 10);
      const activosInicio = activosEn(cierreAnterior);
      const activosCierre = activosEn(hasta);
      const promedio = (activosInicio + activosCierre) / 2;
      const porMotivo: Record<string, number> = {};
      const porSexo: Record<string, number> = {};
      for (const s of salidas) {
        const nombre = nombreMotivo(s.motivoSalidaId);
        porMotivo[nombre] = (porMotivo[nombre] ?? 0) + 1;
        const u = motivosUsados.get(nombre) ?? { nombre, cuentaRotacion: cuenta(s.motivoSalidaId), total: 0 };
        u.total++;
        motivosUsados.set(nombre, u);
        const sx = sexoDe.get(s.personaId) ?? SIN;
        porSexo[sx] = (porSexo[sx] ?? 0) + 1;
        // La guardada al salir; en salidas antiguas solo sirve la que la persona aún conserve (si es su salida vigente).
        const per = personaDe.get(s.personaId);
        let entidades = entidadesDe(s.puestosSalida);
        if (!entidades.length && per && !per.activo && per.fechaSalida === s.fechaSalida) entidades = per.g.entidad.filter((e) => e !== SIN);
        eventos.push({ mes, tipo: 'salida', personaId: s.personaId, fecha: s.fechaSalida as string, reingreso: false, motivo: nombre, cuentaRotacion: cuenta(s.motivoSalidaId), entidades });
      }
      for (const a of altas) {
        eventos.push({ mes, tipo: 'alta', personaId: a.personaId, fecha: a.fechaIngreso as string, reingreso: a.reingreso, motivo: '', cuentaRotacion: null });
      }
      const salidasQueCuentan = salidas.filter((s) => cuenta(s.motivoSalidaId)).length;
      meses.push({
        mes,
        altas: altas.length,
        reingresos: altas.filter((a) => a.reingreso).length,
        salidas: salidas.length,
        salidasQueCuentan,
        activosInicio,
        activosCierre,
        rotacionBruta: porcentajeRotacion(salidas.length, promedio),
        rotacionNeta: porcentajeRotacion(salidasQueCuentan, promedio),
        porMotivo,
        porSexo,
      });
    }

    const primerAnio = Math.min(anioActual, ...periodos.flatMap((x) => [x.fechaIngreso, x.fechaSalida]).filter((d): d is string => !!d && d > '1999').map((d) => Number(d.slice(0, 4))));
    const anios = Array.from({ length: anioActual - primerAnio + 1 }, (_, i) => anioActual - i);
    const altasTotal = meses.reduce((s, x) => s + x.altas, 0);
    const salidasTotal = meses.reduce((s, x) => s + x.salidas, 0);
    const salidasCuentan = meses.reduce((s, x) => s + x.salidasQueCuentan, 0);
    const inicioAnio = activosEn(`${anio - 1}-12-31`);
    const cierreAnio = meses.length ? meses[meses.length - 1].activosCierre : inicioAnio;
    const promedioAnio = (inicioAnio + cierreAnio) / 2;
    // Rotación por sexo: salidas del año de ese sexo ÷ promedio de personas de ese sexo en servicio (inicio y cierre del año).
    const sexoInicio = activosPorSexoEn(`${anio - 1}-12-31`);
    const sexoCierre = activosPorSexoEn(meses.length ? finDeMes(anio, meses.length) : `${anio - 1}-12-31`);
    const salidasPorSexo = meses.reduce<Record<string, number>>((acc, x) => {
      for (const [k, v] of Object.entries(x.porSexo)) acc[k] = (acc[k] ?? 0) + v;
      return acc;
    }, {});
    const porSexo = ['Masculino', 'Femenino', SIN].map((sexo) => ({
      sexo,
      salidas: salidasPorSexo[sexo] ?? 0,
      activosInicio: sexoInicio[sexo] ?? 0,
      activosCierre: sexoCierre[sexo] ?? 0,
      rotacionBruta: porcentajeRotacion(salidasPorSexo[sexo] ?? 0, ((sexoInicio[sexo] ?? 0) + (sexoCierre[sexo] ?? 0)) / 2),
    }));
    return {
      anio,
      anios: anios.includes(anio) ? anios : [anio, ...anios],
      meses,
      eventos,
      motivos: [...motivosUsados.values()].sort((a, b) => b.total - a.total),
      anual: {
        altas: altasTotal,
        reingresos: meses.reduce((s, x) => s + x.reingresos, 0),
        salidas: salidasTotal,
        salidasQueCuentan: salidasCuentan,
        activosInicio: inicioAnio,
        activosCierre: cierreAnio,
        rotacionBruta: porcentajeRotacion(salidasTotal, promedioAnio),
        rotacionNeta: porcentajeRotacion(salidasCuentan, promedioAnio),
        porSexo,
      },
    };
  }
}
