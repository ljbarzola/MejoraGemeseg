import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { PersonalFieldDefinitionService } from './personal-field-definition.service';
import {
  resolverCamposConPostulacion,
  preservarStashPostulacion,
} from '../utils/form-data.util';
import { formatNombrePersona } from '../utils/nombre-persona.util';
import { separarNombre } from '../utils/separar-nombre.util';
import {
  cedulaMostrable,
  reasignarCedulaPersona,
  validarCedulaIngresada,
  validarCorreoContacto,
} from '../utils/identidad-persona.util';
import { aplicarContactoListado, cambiosDeContacto, guardarContacto } from '../utils/contacto-persona.util';

export interface UpdateAdministrativeStaffFichaInput {
  departamento?: string | null;
  fechaIngreso?: string | null;
  activo?: boolean;
  tipoContrato?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  contactoEmergenciaNombre?: string | null;
  contactoEmergenciaTelefono?: string | null;
  salarioAcordado?: number | null;
  camposPersonalizados?: Record<string, string>;
  cedulaIngresada?: string | null;
}

// Mapea las columnas fijas legadas (pre-PersonalFieldDefinition) a la `key`
// del campo por defecto equivalente (ver DEFAULT_FIELDS_BY_SCOPE.PERSONAL_ADMIN),
// para rescatar su valor la primera vez que se lee una ficha creada antes de
// este cambio, sin perder nada.
const LEGACY_COLUMN_TO_KEY: Record<string, string> = {
  departamento: 'departamento',
  tipoContrato: 'tipo_contrato',
  telefono: 'telefono',
  direccion: 'direccion',
  contactoEmergenciaNombre: 'contacto_emergencia_nombre',
  contactoEmergenciaTelefono: 'contacto_emergencia_telefono',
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
  if (!String(campos.fecha_ingreso ?? '').trim() && ficha.fechaIngreso) {
    campos.fecha_ingreso = new Date(ficha.fechaIngreso)
      .toISOString()
      .slice(0, 10);
  }
  if (!String(campos.salario_acordado ?? '').trim() && ficha.salarioAcordado != null) {
    campos.salario_acordado = String(ficha.salarioAcordado);
  }
  if (!String(campos.activo ?? '').trim() && ficha.activo != null) {
    campos.activo = String(ficha.activo);
  }
  return campos;
}

// Ficha personal editable del personal administrativo (oficina). Los 9
// campos "fijos" originales (departamento, fecha de ingreso, activo, etc.)
// viven ahora como PersonalFieldDefinition normales, editables desde
// Configuración — las columnas DB se conservan sin usarse como fuente de
// verdad, solo para rescatar (backfillLegacyColumns) el valor de una ficha
// creada antes de este cambio.
@Injectable()
export class AdministrativeStaffFichaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personalFieldDefinitionService: PersonalFieldDefinitionService,
  ) {}

  async get(companyId: number, cedula: string) {
    const [ficha, fieldDefs, carpeta] = await Promise.all([
      this.prisma.administrativeStaffFicha.findUnique({
        where: { companyId_cedula: { companyId, cedula } },
      }),
      this.personalFieldDefinitionService.findAll(companyId, 'PERSONAL_ADMIN'),
      this.prisma.employeeDriveFolder.findUnique({
        where: { companyId_cedula: { companyId, cedula } },
        select: { puesto: true, employeeName: true },
      }),
    ]);
    const campos = backfillLegacyColumns(
      resolverCamposConPostulacion(
        ficha?.camposPersonalizados as Record<string, any> | undefined,
        fieldDefs,
      ),
      ficha,
    );
    // El puesto que ya muestra el listado (viene del nombre de la carpeta de
    // Drive) se rescata la primera vez, para que el campo no aparezca vacío
    // ni como "campo por completar" cuando en realidad sí lo tiene.
    if (!String(campos.puesto ?? '').trim() && carpeta?.puesto?.trim()) {
      campos.puesto = carpeta.puesto.trim();
    }
    // Apellidos y Nombres: si la ficha aún no los tiene guardados, salen del nombre de la carpeta (como en la lista), para que
    // la ficha no abra con el nombre en blanco. Se pueden corregir y se guardan al pulsar «Guardar».
    if (!String(campos.apellidos ?? '').trim() && !String(campos.nombres ?? '').trim() && carpeta?.employeeName?.trim()) {
      const sep = separarNombre(carpeta.employeeName, campos);
      campos.apellidos = sep.apellidos;
      campos.nombres = sep.nombres;
    }
    await aplicarContactoListado(this.prisma, companyId, cedula, campos);
    const cedulaVisible = cedulaMostrable(cedula);
    if (ficha) return { ...ficha, camposPersonalizados: campos, cedulaVisible };
    return {
      cedula,
      cedulaVisible,
      departamento: null,
      fechaIngreso: null,
      activo: true,
      tipoContrato: null,
      telefono: null,
      direccion: null,
      contactoEmergenciaNombre: null,
      contactoEmergenciaTelefono: null,
      salarioAcordado: null,
      camposPersonalizados: campos,
    };
  }

  async upsert(
    companyId: number,
    cedula: string,
    data: UpdateAdministrativeStaffFichaInput,
  ) {
    const actual = await this.prisma.administrativeStaffFicha.findUnique({
      where: { companyId_cedula: { companyId, cedula } },
      select: { camposPersonalizados: true },
    });
    const campos = preservarStashPostulacion(
      data.camposPersonalizados,
      actual?.camposPersonalizados as Record<string, any> | undefined,
    );
    let ingresada: string | null = null;
    if (data.cedulaIngresada !== undefined) {
      ingresada = validarCedulaIngresada(data.cedulaIngresada || '');
      if (!ingresada && /^\d{10}$/.test(cedula)) {
        throw new BadRequestException(
          'Esta persona ya tiene cédula. No se puede dejar vacía.',
        );
      }
    }
    // Correo y teléfono: solo cuenta lo que se cambió respecto de lo que la ficha mostraba.
    const enviados = (data.camposPersonalizados ?? {}) as Record<string, unknown>;
    const visible =
      'email' in enviados || 'telefono' in enviados
        ? ((await this.get(companyId, cedula)).camposPersonalizados as Record<string, unknown>)
        : {};
    const cambios = cambiosDeContacto(
      enviados,
      visible,
      actual?.camposPersonalizados as Record<string, unknown> | undefined,
      campos,
    );
    if (cambios.correo !== undefined && data.cedulaIngresada !== undefined) {
      cambios.correo = validarCorreoContacto(cambios.correo ?? '') ?? '';
      campos.email = cambios.correo;
    }
    const payload = {
      departamento: data.departamento?.trim() || null,
      fechaIngreso: data.fechaIngreso ? new Date(data.fechaIngreso) : null,
      activo: data.activo ?? true,
      tipoContrato: data.tipoContrato?.trim() || null,
      telefono: data.telefono === undefined ? undefined : data.telefono?.trim() || null,
      direccion: data.direccion?.trim() || null,
      contactoEmergenciaNombre: data.contactoEmergenciaNombre?.trim() || null,
      contactoEmergenciaTelefono:
        data.contactoEmergenciaTelefono?.trim() || null,
      salarioAcordado:
        data.salarioAcordado === null || data.salarioAcordado === undefined
          ? null
          : Number(data.salarioAcordado),
      camposPersonalizados: campos,
    };
    const ficha = await this.prisma.administrativeStaffFicha.upsert({
      where: { companyId_cedula: { companyId, cedula } },
      create: { companyId, cedula, ...payload },
      update: payload,
    });

    // La columna "Puesto" del listado lee EmployeeDriveFolder.puesto: se
    // mantiene en sincronía con el campo de la ficha para que no se desfasen.
    if (campos.puesto !== undefined) {
      await this.prisma.employeeDriveFolder.updateMany({
        where: { companyId, cedula },
        data: { puesto: String(campos.puesto).trim() || null },
      });
    }

    await guardarContacto(this.prisma, companyId, cedula, cambios);

    if (data.cedulaIngresada === undefined) return ficha;

    let cedulaFinal = cedula;
    if (ingresada && ingresada !== cedula) {
      await reasignarCedulaPersona(this.prisma, companyId, cedula, ingresada);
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

    return this.get(companyId, cedulaFinal);
  }
}
