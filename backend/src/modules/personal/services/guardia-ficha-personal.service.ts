import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { MovimientoPersonalService } from './movimiento-personal.service';
import { PersonalFieldDefinitionService } from './personal-field-definition.service';
import {
  resolverCamposConPostulacion,
  preservarStashPostulacion,
} from '../utils/form-data.util';
import { formatNombrePersona } from '../utils/nombre-persona.util';
import {
  cedulaMostrable,
  reasignarCedulaPersona,
  validarCedulaIngresada,
  validarCorreoContacto,
} from '../utils/identidad-persona.util';
import { aplicarContactoListado, cambiosDeContacto, guardarContacto } from '../utils/contacto-persona.util';

export interface UpdateGuardiaFichaPersonalInput {
  telefono?: string | null;
  email?: string | null;
  direccion?: string | null;
  fechaNacimiento?: string | null;
  contactoEmergenciaNombre?: string | null;
  contactoEmergenciaTelefono?: string | null;
  horario?: string | null;
  puestoFormal?: string | null;
  salarioAcordado?: number | null;
  camposPersonalizados?: Record<string, string>;
  // Lo que RRHH escribió en el campo Cédula. Vacío = todavía no hay cédula.
  // Si no viene, el guardado viejo (solo campos) no toca la identidad.
  cedulaIngresada?: string | null;
}

// Mapea las columnas fijas legadas a la `key` del campo por defecto
// equivalente (ver DEFAULT_FIELDS_BY_SCOPE.GUARDIA), para rescatar su valor
// la primera vez que se lee una ficha creada antes de este cambio.
const LEGACY_COLUMN_TO_KEY: Record<string, string> = {
  telefono: 'telefono',
  email: 'email',
  direccion: 'direccion',
  contactoEmergenciaNombre: 'contacto_emergencia_nombre',
  contactoEmergenciaTelefono: 'contacto_emergencia_telefono',
  horario: 'horario',
  puestoFormal: 'puesto_formal',
};

function backfillLegacyColumns(
  campos: Record<string, string>,
  ficha: Record<string, any> | null,
): Record<string, string> {
  if (!ficha) return campos;
  for (const [column, key] of Object.entries(LEGACY_COLUMN_TO_KEY)) {
    if (String(campos[key] ?? '').trim()) continue;
    const valor = ficha[column];
    if (valor !== null && valor !== undefined && String(valor).trim()) {
      campos[key] = String(valor).trim();
    }
  }
  if (!String(campos.fecha_nacimiento ?? '').trim() && ficha.fechaNacimiento) {
    campos.fecha_nacimiento = new Date(ficha.fechaNacimiento)
      .toISOString()
      .slice(0, 10);
  }
  if (!String(campos.salario_acordado ?? '').trim() && ficha.salarioAcordado != null) {
    campos.salario_acordado = String(ficha.salarioAcordado);
  }
  return campos;
}

// Ficha personal editable desde la app (nunca desde Drive). Es la fuente de
// la verdad de la ficha; no se escribe nada en Drive. Los 9 campos
// "fijos" originales viven ahora como PersonalFieldDefinition normales; las
// columnas DB se conservan solo para rescatar (backfillLegacyColumns) el
// valor de una ficha creada antes de este cambio.
@Injectable()
export class GuardiaFichaPersonalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly movimientoPersonalService: MovimientoPersonalService,
    private readonly personalFieldDefinitionService: PersonalFieldDefinitionService,
  ) {}

  // Usado por la exportación configurable del listado de guardias — trae
  // todas las fichas de la empresa de una sola vez en vez de una petición
  // por cédula.
  async getAll(companyId: number) {
    return this.prisma.guardiaFichaPersonal.findMany({ where: { companyId } });
  }

  async get(companyId: number, cedula: string) {
    const [ficha, activo, fieldDefs] = await Promise.all([
      this.prisma.guardiaFichaPersonal.findUnique({
        where: { companyId_cedula: { companyId, cedula } },
      }),
      this.movimientoPersonalService.isActivo(companyId, cedula),
      this.personalFieldDefinitionService.findAll(companyId, 'GUARDIA'),
    ]);
    const campos = backfillLegacyColumns(
      resolverCamposConPostulacion(
        ficha?.camposPersonalizados as Record<string, any> | undefined,
        fieldDefs,
      ),
      ficha,
    );
    if (!String(campos.email ?? '').trim()) {
      const contacto = await this.prisma.guardiaContacto.findUnique({
        where: { companyId_cedula: { companyId, cedula } },
      });
      if (contacto?.email) campos.email = contacto.email;
    }
    // Correo y teléfono: manda el listado compartido.
    await aplicarContactoListado(this.prisma, companyId, cedula, campos);
    const cedulaVisible = cedulaMostrable(cedula);
    if (ficha) {
      return { ...ficha, camposPersonalizados: campos, activo, cedulaVisible };
    }
    // Sin ficha guardada todavía: se devuelve un objeto "vacío" en vez de
    // null para que el frontend siempre pueda mostrar el campo `activo`
    // (calculado desde MovimientoPersonal, no depende de que exista la ficha).
    return {
      cedula,
      cedulaVisible,
      telefono: null,
      email: null,
      direccion: null,
      fechaNacimiento: null,
      contactoEmergenciaNombre: null,
      contactoEmergenciaTelefono: null,
      horario: null,
      puestoFormal: null,
      salarioAcordado: null,
      camposPersonalizados: campos,
      activo,
    };
  }

  async upsert(
    companyId: number,
    cedula: string,
    data: UpdateGuardiaFichaPersonalInput,
  ) {
    const actual = await this.prisma.guardiaFichaPersonal.findUnique({
      where: { companyId_cedula: { companyId, cedula } },
      select: { camposPersonalizados: true },
    });
    const camposGuardados = preservarStashPostulacion(
      data.camposPersonalizados,
      actual?.camposPersonalizados as Record<string, any> | undefined,
    );
    // Correo y teléfono: solo cuenta lo que se cambió respecto de lo que la ficha mostraba.
    const enviados = (data.camposPersonalizados ?? {}) as Record<string, unknown>;
    const visible =
      'email' in enviados || 'telefono' in enviados
        ? (await this.get(companyId, cedula)).camposPersonalizados
        : {};
    const cambios = cambiosDeContacto(
      enviados,
      visible,
      actual?.camposPersonalizados as Record<string, unknown> | undefined,
      camposGuardados,
    );
    if (cambios.correo !== undefined && data.cedulaIngresada !== undefined) {
      cambios.correo = validarCorreoContacto(cambios.correo ?? '') ?? '';
    }
    const payload = {
      // Sin dato en la petición, las columnas de correo y teléfono no se tocan.
      telefono: data.telefono === undefined ? undefined : data.telefono?.trim() || null,
      email: data.email === undefined ? undefined : data.email?.trim() || null,
      direccion: data.direccion?.trim() || null,
      fechaNacimiento: data.fechaNacimiento
        ? new Date(data.fechaNacimiento)
        : null,
      contactoEmergenciaNombre: data.contactoEmergenciaNombre?.trim() || null,
      contactoEmergenciaTelefono:
        data.contactoEmergenciaTelefono?.trim() || null,
      horario: data.horario?.trim() || null,
      puestoFormal: data.puestoFormal?.trim() || null,
      salarioAcordado:
        data.salarioAcordado === null || data.salarioAcordado === undefined
          ? null
          : Number(data.salarioAcordado),
      camposPersonalizados: camposGuardados,
    };
    const ficha = await this.prisma.guardiaFichaPersonal.upsert({
      where: { companyId_cedula: { companyId, cedula } },
      create: { companyId, cedula, ...payload },
      update: payload,
    });

    // Lo que se cambió aquí queda también en el listado y en Cumplimiento.
    await guardarContacto(this.prisma, companyId, cedula, cambios);

    if (data.cedulaIngresada !== undefined) {
      const cedulaFinal = await this.aplicarIdentidad(
        companyId,
        cedula,
        data.cedulaIngresada,
        camposGuardados,
      );
      return this.get(companyId, cedulaFinal);
    }

    const activo = await this.movimientoPersonalService.isActivo(
      companyId,
      cedula,
    );
    return { ...ficha, activo };
  }

  /**
   * Corrige SOLO la fecha de ingreso de un guardia (la usa Operaciones desde su lista de Guardias, además de RRHH).
   * Se guarda en el campo personalizado `fecha_ingreso` de la ficha (el mismo que RRHH ve y edita en «Ficha personal»);
   * nada más de la ficha se toca. Debe ser un día real, no futuro y no anterior a 1950; vacío la borra.
   */
  async setFechaIngreso(
    companyId: number,
    cedula: string,
    fechaIngreso: string | null | undefined,
  ): Promise<{ cedula: string; fechaIngreso: string | null }> {
    const carpeta = await this.prisma.employeeDriveFolder.findFirst({
      where: { companyId, cedula, folderType: 'CUSTODIAS' },
      select: { id: true },
    });
    if (!carpeta) throw new NotFoundException('No se encontró a ese guardia.');

    let valor: string | null = null;
    const texto = (fechaIngreso ?? '').trim();
    if (texto) {
      const d = new Date(`${texto}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(texto) ||
        Number.isNaN(d.getTime()) ||
        d.toISOString().slice(0, 10) !== texto
      ) {
        throw new BadRequestException('La fecha de ingreso no es válida.');
      }
      if (texto > '2100-12-31') {
        throw new BadRequestException(
          'La fecha de ingreso no puede ser posterior a 2100.',
        );
      }
      if (texto < '1950-01-01') {
        throw new BadRequestException(
          'La fecha de ingreso es demasiado antigua. Revísala.',
        );
      }
      valor = texto;
    }

    const actual = await this.prisma.guardiaFichaPersonal.findUnique({
      where: { companyId_cedula: { companyId, cedula } },
      select: { camposPersonalizados: true },
    });
    const campos: Record<string, Prisma.InputJsonValue | null> = {
      ...((actual?.camposPersonalizados as Record<
        string,
        Prisma.InputJsonValue | null
      > | null) ?? {}),
    };
    if (valor) campos.fecha_ingreso = valor;
    else delete campos.fecha_ingreso;
    await this.prisma.guardiaFichaPersonal.upsert({
      where: { companyId_cedula: { companyId, cedula } },
      create: { companyId, cedula, camposPersonalizados: campos },
      update: { camposPersonalizados: campos },
    });
    return { cedula, fechaIngreso: valor };
  }

  // Cédula, nombre visible y correo de cumplimiento. La carpeta de Drive no
  // se renombra: el nombre de la lista sale de apellidos + nombres cuando
  // los dos están escritos.
  private async aplicarIdentidad(
    companyId: number,
    cedulaActual: string,
    cedulaIngresada: string | null,
    campos: Record<string, string>,
  ): Promise<string> {
    const ingresada = validarCedulaIngresada(cedulaIngresada || '');
    if (!ingresada && /^\d{10}$/.test(cedulaActual)) {
      throw new BadRequestException(
        'Esta persona ya tiene cédula. No se puede dejar vacía.',
      );
    }

    let cedulaFinal = cedulaActual;
    if (ingresada && ingresada !== cedulaActual) {
      await reasignarCedulaPersona(
        this.prisma,
        companyId,
        cedulaActual,
        ingresada,
      );
      cedulaFinal = ingresada;
    }

    const apellidos = String(campos.apellidos || '').trim();
    const nombres = String(campos.nombres || '').trim();
    if (apellidos && nombres) {
      const employeeName = formatNombrePersona(apellidos, nombres);
      await this.prisma.employeeDriveFolder.updateMany({
        where: { companyId, cedula: cedulaFinal },
        data: { employeeName },
      });
      await this.prisma.employeeDocument.updateMany({
        where: { companyId, cedula: cedulaFinal },
        data: { employeeName },
      });
    }

    return cedulaFinal;
  }
}
