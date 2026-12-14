import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';
import { armarPivot, opcionesDeFiltro, parsearConsulta } from '../../ventas/ventas-pivot.util';
import { DIMENSIONES_CP, ETIQUETA_DIMENSION_CP, partesDeContratos } from './cp-pivot.util';

/** Un @db.Date llega a medianoche UTC: su día es el del texto ISO; un timestamp, el de Ecuador. */
const diaDeMomento = (d: Date) =>
  d.getUTCHours() === 0 && d.getUTCMinutes() === 0 ? d.toISOString().slice(0, 10) : hoyEcuador(d);

/** Tabla dinámica de Contratación Pública (2026-12-09): solo lee; el motor es el de la tabla dinámica de Ventas. */
@Injectable()
export class CPPivotService {
  constructor(private readonly prisma: PrismaService) {}

  async tabla(
    companyId: number | null,
    q: { filas?: string; columna?: string; medidas?: string; filtros?: string },
  ) {
    const consulta = parsearConsulta(q, { dimensiones: DIMENSIONES_CP, filaInicial: 'entidad' });
    const hoy = hoyEcuador();
    const [entidades, contratos] = companyId
      ? await Promise.all([
          this.prisma.cPEntidadPublica.findMany({
            where: { companyId, archivada: false },
            select: { id: true, nombre: true, tipo: true, ruc: true, direccion: true, sector: true, provincia: true },
          }),
          this.prisma.cPContrato.findMany({
            where: { companyId, entidad: { archivada: false } },
            select: {
              id: true, entidadId: true, numero: true, estado: true, fechaInicio: true, fechaFin: true,
              valorTotal: true, administradorNombre: true, objeto: true, tipoCompra: true, puestos: { select: { tipoTurno: true, cantidadGuardias: true } },
            },
            take: 20000,
          }),
        ])
      : [[], []];
    const partes = partesDeContratos(
      entidades,
      contratos.map((c) => ({
        id: c.id, entidadId: c.entidadId, numero: c.numero, estado: c.estado,
        fechaInicio: diaDeMomento(c.fechaInicio), fechaFin: diaDeMomento(c.fechaFin),
        valorTotal: c.valorTotal, administradorNombre: c.administradorNombre, objeto: c.objeto, puestos: c.puestos.length,
        puestosDetalle: c.puestos.map((p) => ({ tipoTurno: p.tipoTurno, guardias: p.cantidadGuardias })),
        tipoCompra: c.tipoCompra,
      })),
      hoy,
    );
    return {
      dimensiones: DIMENSIONES_CP.map((d) => ({ clave: d, etiqueta: ETIQUETA_DIMENSION_CP[d] })),
      opciones: opcionesDeFiltro(partes, DIMENSIONES_CP),
      alcance: { vendedorId: null, esGerencia: true },
      ...armarPivot(partes, consulta),
    };
  }
}
