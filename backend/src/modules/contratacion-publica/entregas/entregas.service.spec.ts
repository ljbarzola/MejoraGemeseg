import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { convertirOfficeAPdf } from '../../../common/utils/office-to-pdf.util';
import { DriveService } from '../../personal/services/drive.service';
import { CPEntidadesService } from '../entidades/entidades.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { GmailMailService } from '../../mail/gmail-mail.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { DocumentosService } from '../../documentos/documentos.service';
import {
  Actor,
  EntregasService,
  NOMBRE_REMITENTE_CP,
} from './entregas.service';

// LibreOffice no corre en las pruebas: solo se verifica cuándo se llama.
jest.mock('../../../common/utils/office-to-pdf.util', () => ({
  ...jest.requireActual('../../../common/utils/office-to-pdf.util'),
  convertirOfficeAPdf: jest.fn(),
}));

const fecha = (t: string) => new Date(`${t}T00:00:00Z`);

const entidad = { id: 7, nombre: 'Municipio de Prueba' };

/** Una entrega tal como la devuelve `cargarEntrega` (con solicitud y responsables). */
function entrega(over: Record<string, unknown> = {}) {
  return {
    id: 11,
    solicitudId: 3,
    nombre: 'Planilla IESS',
    descripcion: null,
    departmentId: null,
    fechaLimite: fecha('2026-09-25'),
    estado: 'PENDIENTE',
    responsables: [{ entregaId: 11, userId: 4 }],
    solicitud: {
      id: 3,
      entidadId: 7,
      anio: 2026,
      mes: 9,
      estado: 'ENVIADA',
      createdBy: 1,
      entidad,
    },
    ...over,
  };
}

/** Una solicitud tal como la devuelve `cargarSolicitud`. */
function solicitud(over: Record<string, unknown> = {}) {
  return {
    id: 3,
    entidadId: 7,
    anio: 2026,
    mes: 9,
    estado: 'BORRADOR',
    enviadaAt: null,
    createdBy: 1,
    entidad,
    entregas: [] as any[],
    ...over,
  };
}

const entregaDeSolicitud = (
  id: number,
  nombre: string,
  responsables: number[],
  limite = '2026-09-25',
) => ({
  id,
  nombre,
  descripcion: null,
  departmentId: null,
  department: null,
  fechaLimite: fecha(limite),
  estado: 'PENDIENTE',
  origen: null,
  url: null,
  motivoRechazo: null,
  entregadoPorNombre: null,
  entregadoAt: null,
  revisadoPorNombre: null,
  revisadoAt: null,
  responsables: responsables.map((userId) => ({
    userId,
    user: { id: userId, fullName: `Persona ${userId}` },
  })),
});

describe('EntregasService', () => {
  let prisma: any;
  let notifications: { create: jest.Mock };
  let mail: { sendMail: jest.Mock };
  let drive: {
    getConfig: jest.Mock;
    findChildFolderByName: jest.Mock;
    getFileMetadata: jest.Mock;
    downloadFileBuffer: jest.Mock;
  };
  let permissions: { getCompanyUserIdsWithWriteAccess: jest.Mock };
  let service: EntregasService;

  const admin: Actor = { userId: 1, companyId: 1, puedeEscribir: true };
  const ana: Actor = { userId: 4, companyId: 1, puedeEscribir: false };

  beforeEach(() => {
    prisma = {
      // Los ciclos por contrato (día de corte): sin contratos activos todo cae en el mes calendario.
      cPContrato: { findMany: jest.fn().mockResolvedValue([]) },
      cPEntidadPublica: { findFirst: jest.fn().mockResolvedValue(entidad) },
      cPSolicitudMensual: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      cPEntregaDocumento: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      cPEntregaHistorial: { create: jest.fn(), findMany: jest.fn() },
      cPEntregaResponsable: { deleteMany: jest.fn(), createMany: jest.fn() },
      user: {
        findMany: jest.fn(),
        findUnique: jest
          .fn()
          .mockResolvedValue({ fullName: 'Ana Responsable' }),
      },
      department: { findUnique: jest.fn() },
      notificationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
      // El correo es opt-in (Perfil → «Avisos: app o correo»): por defecto todos los de estas pruebas lo pidieron.
      userPreference: {
        findMany: jest
          .fn()
          .mockImplementation(({ where }: { where: { userId: { in: number[] } } }) =>
            Promise.resolve(where.userId.in.map((userId) => ({ userId, value: ['correo'] }))),
          ),
      },
      $transaction: jest.fn().mockResolvedValue([]),
      // Columnas de «Documentos» (tipo, nota, versión): SQL directo.
      $queryRaw: jest.fn().mockResolvedValue([]),
      $executeRaw: jest.fn().mockResolvedValue(0),
    };
    notifications = { create: jest.fn().mockResolvedValue({}) };
    mail = { sendMail: jest.fn().mockResolvedValue(undefined) };
    drive = {
      getConfig: jest.fn(),
      findChildFolderByName: jest.fn(),
      getFileMetadata: jest.fn(),
      downloadFileBuffer: jest.fn(),
    };
    // Personal de CP con permiso de escribir (1 = quien armó la solicitud).
    permissions = {
      getCompanyUserIdsWithWriteAccess: jest.fn().mockResolvedValue([1, 2]),
    };
    service = new EntregasService(
      prisma,
      drive as unknown as DriveService,
      { carpetaDeEntidad: jest.fn() } as unknown as CPEntidadesService,
      notifications as unknown as NotificationsService,
      mail as unknown as GmailMailService,
      permissions as unknown as PermissionsService,
      { planDeAprobacion: jest.fn().mockResolvedValue(null) } as unknown as DocumentosService,
    );
  });

  describe('crearSolicitud', () => {
    it('rechaza una segunda solicitud del mismo mes y entidad', async () => {
      prisma.cPSolicitudMensual.findUnique.mockResolvedValue({ id: 1 });
      await expect(
        service.crearSolicitud(7, { anio: 2026, mes: 9 }, admin),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('pide empezar en blanco si no hay una solicitud anterior que copiar', async () => {
      prisma.cPSolicitudMensual.findUnique.mockResolvedValue(null);
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(null);
      await expect(
        service.crearSolicitud(
          7,
          { anio: 2026, mes: 9, copiarMesAnterior: true },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('al copiar traslada la fecha al mes nuevo y deja fuera a quien ya no está activo', async () => {
      prisma.cPSolicitudMensual.findUnique.mockResolvedValue(null);
      // 1ª llamada: la solicitud anterior a copiar. 2ª: obtenerSolicitud de la recién creada.
      prisma.cPSolicitudMensual.findFirst
        .mockResolvedValueOnce({
          entregas: [
            {
              nombre: 'Factura',
              descripcion: 'del mes',
              departmentId: 2,
              orden: 0,
              fechaLimite: fecha('2026-08-31'),
              responsables: [
                { userId: 4, user: { isActive: true, companyId: 1 } },
                { userId: 5, user: { isActive: false, companyId: 1 } },
                { userId: 6, user: { isActive: true, companyId: 99 } },
              ],
            },
          ],
        })
        .mockResolvedValueOnce(solicitud({ id: 9, mes: 9 }));

      const tx = {
        cPSolicitudMensual: { create: jest.fn().mockResolvedValue({ id: 9 }) },
        cPEntregaDocumento: { create: jest.fn().mockResolvedValue({}) },
      };
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      await service.crearSolicitud(
        7,
        { anio: 2026, mes: 9, copiarMesAnterior: true },
        admin,
      );

      const data = tx.cPEntregaDocumento.create.mock.calls[0][0].data;
      expect(data.fechaLimite.toISOString().slice(0, 10)).toBe('2026-09-30'); // 31 de agosto -> fin de septiembre
      expect(data.responsables.create).toEqual([{ userId: 4 }]);
      expect(data.solicitudId).toBe(9);
    });
  });

  describe('enviarSolicitud', () => {
    it('no envía una solicitud sin documentos', async () => {
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(solicitud());
      await expect(service.enviarSolicitud(3, admin)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('no envía si algún documento no tiene responsable, y dice cuál', async () => {
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(
        solicitud({
          entregas: [
            entregaDeSolicitud(1, 'Planilla', [4]),
            entregaDeSolicitud(2, 'Factura', []),
          ],
        }),
      );
      await expect(service.enviarSolicitud(3, admin)).rejects.toThrow(
        /Factura/,
      );
      expect(prisma.cPSolicitudMensual.update).not.toHaveBeenCalled();
    });

    it('no vuelve a enviar una solicitud ya enviada', async () => {
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(
        solicitud({
          estado: 'ENVIADA',
          entregas: [entregaDeSolicitud(1, 'Planilla', [4])],
        }),
      );
      await expect(service.enviarSolicitud(3, admin)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('avisa una sola vez a cada persona, aunque tenga varios documentos', async () => {
      const completa = solicitud({
        entregas: [
          entregaDeSolicitud(1, 'Planilla', [4, 5], '2026-09-25'),
          entregaDeSolicitud(2, 'Factura', [4], '2026-09-20'),
        ],
      });
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(completa);

      await service.enviarSolicitud(3, admin);

      expect(prisma.cPSolicitudMensual.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ estado: 'ENVIADA' }),
        }),
      );
      const avisados = notifications.create.mock.calls
        .map((c) => c[0].userId)
        .sort();
      expect(avisados).toEqual([4, 5]);
      const aviso4 = notifications.create.mock.calls.find(
        (c) => c[0].userId === 4,
      )![0];
      expect(aviso4.message).toContain('2 documentos');
      expect(aviso4.message).toContain('«Planilla», «Factura»'); // nombra los documentos (ronda 12)
      expect(aviso4.message).toContain('20/09/2026'); // el más próximo
      expect(aviso4.link).toBe('/documentos'); // quien entrega va a su página, que no pide permiso de CP
    });
  });

  describe('entregar', () => {
    const dto = {
      origen: 'ENLACE' as const,
      url: 'https://drive.google.com/file/d/abc/view',
    };

    beforeEach(() => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(entrega());
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(
        solicitud({
          estado: 'ENVIADA',
          entregas: [entregaDeSolicitud(11, 'Planilla IESS', [4])],
        }),
      );
    });

    it('lo puede entregar quien es responsable', async () => {
      await service.entregar(11, dto, ana);
      expect(prisma.cPEntregaDocumento.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 11 },
          data: expect.objectContaining({
            estado: 'ENTREGADO',
            url: dto.url,
            origen: 'ENLACE',
            entregadoPorId: 4,
          }),
        }),
      );
    });

    it('avisa a todo el personal de CP que revisa (no al que entrega)', async () => {
      await service.entregar(11, dto, ana);
      const avisados = notifications.create.mock.calls.map((c) => c[0].userId);
      expect(avisados.sort()).toEqual([1, 2]);
      expect(avisados).not.toContain(4);
    });

    it('si quien entrega es de CP, no se avisa a sí mismo', async () => {
      await service.entregar(11, dto, admin);
      const avisados = notifications.create.mock.calls.map((c) => c[0].userId);
      expect(avisados).not.toContain(1);
      expect(avisados).toContain(2);
      // La otra responsable (4) sabe que ya se entregó y no tiene que hacer nada (ronda 12).
      expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 4, title: 'Documento ya entregado' }));
    });

    it('el aviso al equipo es solo por campana: no manda correos', async () => {
      await service.entregar(11, dto, ana);
      expect(mail.sendMail).not.toHaveBeenCalled();
    });

    it('si no se puede consultar al equipo, igual avisa a quien armó la solicitud', async () => {
      permissions.getCompanyUserIdsWithWriteAccess.mockRejectedValue(new Error('x'));
      await service.entregar(11, dto, ana);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 1 }),
      );
    });

    it('anota la entrega en el historial junto con el cambio de estado', async () => {
      await service.entregar(11, dto, ana);
      expect(prisma.cPEntregaHistorial.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          entregaId: 11,
          accion: 'ENTREGADO',
          origen: 'ENLACE',
          usuarioId: 4,
        }),
      });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('lo rechaza si la persona no es responsable y no es de Contratación Pública', async () => {
      const otra: Actor = { userId: 99, companyId: 1, puedeEscribir: false };
      await expect(service.entregar(11, dto, otra)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.cPEntregaDocumento.update).not.toHaveBeenCalled();
    });

    it('el personal de Contratación Pública puede entregar por otra persona', async () => {
      await expect(service.entregar(11, dto, admin)).resolves.toBeDefined();
    });

    it('rechaza un enlace que no es una dirección web', async () => {
      await expect(
        service.entregar(11, { ...dto, url: 'mi-carpeta' }, ana),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza entregar en una solicitud que todavía es borrador', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ solicitud: { ...entrega().solicitud, estado: 'BORRADOR' } }),
      );
      await expect(service.entregar(11, dto, ana)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('no deja cambiar un documento ya aprobado', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'APROBADO' }),
      );
      await expect(service.entregar(11, dto, ana)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('al entregar de nuevo un documento rechazado se limpia el motivo y la revisión', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'RECHAZADO' }),
      );
      await service.entregar(11, dto, ana);
      expect(prisma.cPEntregaDocumento.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          motivoRechazo: null,
          revisadoPorId: null,
          revisadoAt: null,
        }),
      );
    });
  });

  describe('aprobar / rechazar', () => {
    beforeEach(() => {
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(
        solicitud({
          estado: 'ENVIADA',
          entregas: [entregaDeSolicitud(11, 'Planilla IESS', [4])],
        }),
      );
    });

    it('solo se aprueba lo que ya fue entregado', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'PENDIENTE' }),
      );
      await expect(service.aprobar(11, admin)).rejects.toBeInstanceOf(
        BadRequestException,
      );

      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'ENTREGADO' }),
      );
      await service.aprobar(11, admin);
      expect(prisma.cPEntregaDocumento.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ estado: 'APROBADO', revisadoPorId: 1 }),
      );
    });

    it('rechazar guarda el motivo y avisa a los responsables con el motivo', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'ENTREGADO' }),
      );
      await service.rechazar(11, { motivo: '  Es del mes pasado ' }, admin);
      expect(prisma.cPEntregaDocumento.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          estado: 'RECHAZADO',
          motivoRechazo: 'Es del mes pasado',
        }),
      );
      const aviso = notifications.create.mock.calls[0][0];
      expect(aviso.userId).toBe(4);
      expect(aviso.message).toContain('Es del mes pasado');
    });

    it('aprobar y rechazar quedan en el historial (el rechazo con su motivo)', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'ENTREGADO' }),
      );
      await service.aprobar(11, admin);
      expect(prisma.cPEntregaHistorial.create).toHaveBeenLastCalledWith({
        data: expect.objectContaining({ accion: 'APROBADO', motivo: null, usuarioId: 1 }),
      });
      await service.rechazar(11, { motivo: ' Documento ilegible ' }, admin);
      expect(prisma.cPEntregaHistorial.create).toHaveBeenLastCalledWith({
        data: expect.objectContaining({ accion: 'RECHAZADO', motivo: 'Documento ilegible' }),
      });
    });

    it('un documento aprobado ya no se devuelve (2026-12-21)', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'APROBADO' }),
      );
      await expect(
        service.rechazar(11, { motivo: 'Faltaba una firma' }, admin),
      ).rejects.toThrow('ya está aprobado');
    });

    it('no se rechaza algo que nadie ha entregado', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ estado: 'PENDIENTE' }),
      );
      await expect(
        service.rechazar(11, { motivo: 'Motivo de prueba largo' }, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('actualizarEntrega (con la solicitud ya enviada)', () => {
    beforeEach(() => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ responsables: [{ userId: 4 }, { userId: 5 }] }),
      );
      prisma.cPSolicitudMensual.findFirst.mockResolvedValue(
        solicitud({ estado: 'ENVIADA' }),
      );
      prisma.$transaction.mockImplementation((cb: any) =>
        cb({
          cPEntregaDocumento: prisma.cPEntregaDocumento,
          cPEntregaResponsable: prisma.cPEntregaResponsable,
        }),
      );
    });

    it('avisa a quien se agrega, quita a quien sale y avisa del cambio de fecha a quien se queda', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 5 }, { id: 6 }]);

      await service.actualizarEntrega(
        11,
        { fechaLimite: '2026-10-15', responsableIds: [5, 6] },
        admin,
      );

      expect(prisma.cPEntregaResponsable.deleteMany).toHaveBeenCalledWith({
        where: { entregaId: 11, userId: { in: [4] } },
      });
      expect(prisma.cPEntregaResponsable.createMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: [{ entregaId: 11, userId: 6 }] }),
      );
      const porUsuario = Object.fromEntries(
        notifications.create.mock.calls.map((c) => [c[0].userId, c[0].title]),
      );
      expect(porUsuario[6]).toBe('Nuevo documento por entregar'); // se agregó
      expect(porUsuario[5]).toBe('Cambió una fecha de entrega'); // se quedó
      expect(porUsuario[4]).toBeUndefined(); // salió
    });

    it('sin cambio de fecha ni de personas no avisa a nadie', async () => {
      await service.actualizarEntrega(
        11,
        { nombre: 'Planilla IESS (corregida)' },
        admin,
      );
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('un cambio de fecha reinicia el recordatorio', async () => {
      await service.actualizarEntrega(11, { fechaLimite: '2026-10-30' }, admin);
      expect(prisma.cPEntregaDocumento.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ ultimoRecordatorioAt: null }),
      );
    });

    it('rechaza a una persona que ya no está disponible', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 5 }]); // pidió 5 y 999, solo existe el 5
      await expect(
        service.actualizarEntrega(11, { responsableIds: [5, 999] }, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('listarSolicitudes', () => {
    const filas = [
      {
        id: 3,
        anio: 2026,
        mes: 9,
        estado: 'ENVIADA',
        entregas: [
          {
            estado: 'APROBADO',
            fechaLimite: fecha('2026-09-25'),
            responsables: [{ userId: 4 }],
          },
          {
            estado: 'PENDIENTE',
            fechaLimite: fecha('2020-01-01'),
            responsables: [{ userId: 5 }],
          },
        ],
      },
      {
        id: 2,
        anio: 2026,
        mes: 8,
        estado: 'ENVIADA',
        entregas: [
          {
            estado: 'PENDIENTE',
            fechaLimite: fecha('2026-08-25'),
            responsables: [{ userId: 5 }],
          },
        ],
      },
    ];

    it('el personal de CP ve el avance de todo', async () => {
      prisma.cPSolicitudMensual.findMany.mockResolvedValue(filas);
      const r = await service.listarSolicitudes(7, admin);
      expect(r.solicitudes.map((s) => [s.id, s.total, s.aprobadas])).toEqual([
        [3, 2, 1],
        [2, 1, 0],
      ]);
      expect(r.solicitudes[0].vencidas).toBe(1);
    });

    it('quien solo entrega ve solo sus documentos, y no ve los meses donde no tiene nada', async () => {
      prisma.cPSolicitudMensual.findMany.mockResolvedValue(filas);
      const r = await service.listarSolicitudes(7, ana);
      expect(r.solicitudes.map((s) => [s.id, s.total])).toEqual([[3, 1]]);
      // y nunca pide borradores
      expect(
        prisma.cPSolicitudMensual.findMany.mock.calls[0][0].where.estado,
      ).toBe('ENVIADA');
    });
  });

  describe('recordarEntrega (recordatorio manual por documento)', () => {
    beforeEach(() => {
      prisma.user.findMany.mockResolvedValue([{ email: 'ana@x.com', fullName: 'Ana' }]);
    });

    it('avisa por campana y correo a los responsables de un documento pendiente', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(entrega());
      const r = await service.recordarEntrega(11, admin);
      expect(r).toEqual(expect.objectContaining({ avisados: 1 }));
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 4, title: 'Recordatorio de documento' }),
      );
      // El correo solo sale a quien lo activó en su Perfil (2026-12-21); aquí nadie lo activó.
      expect(mail.sendMail).not.toHaveBeenCalled();
    });

    it('un documento vencido se avisa como vencido', async () => {
      // El límite del helper (2026-09-25) ya pasó respecto de hoy.
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(entrega());
      await service.recordarEntrega(11, admin);
      expect(notifications.create.mock.calls[0][0].message).toMatch(/venció el/);
    });

    it('un rechazado avisa que hay que entregarlo de nuevo', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(entrega({ estado: 'RECHAZADO' }));
      await service.recordarEntrega(11, admin);
      expect(notifications.create.mock.calls[0][0].message).toMatch(/entregarlo de nuevo/);
    });

    it('no recuerda un borrador (nadie ha sido avisado aún)', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        entrega({ solicitud: { ...entrega().solicitud, estado: 'BORRADOR' } }),
      );
      await expect(service.recordarEntrega(11, admin)).rejects.toThrow(/borrador/i);
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('no recuerda un documento ya entregado o aprobado', async () => {
      for (const estado of ['ENTREGADO', 'APROBADO']) {
        prisma.cPEntregaDocumento.findFirst.mockResolvedValue(entrega({ estado }));
        await expect(service.recordarEntrega(11, admin)).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('sin responsables no hay a quién avisar', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(entrega({ responsables: [] }));
      await expect(service.recordarEntrega(11, admin)).rejects.toThrow(/responsables/i);
    });

    it('no toca el calendario del recordatorio diario automático', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(entrega());
      await service.recordarEntrega(11, admin);
      expect(prisma.cPEntregaDocumento.update).not.toHaveBeenCalled();
    });
  });

  describe('avisar', () => {
    // Fuera de producción el correo solo sale a las cuentas de prueba: estas son las de la prueba.
    beforeEach(() => { process.env.CORREO_PRUEBA_PERMITIDOS = 'a@x.com,b@x.com'; });
    afterAll(() => { delete process.env.CORREO_PRUEBA_PERMITIDOS; });

    it('un fallo al notificar no interrumpe la acción principal', async () => {
      notifications.create.mockRejectedValue(new Error('base caída'));
      await expect(
        service.avisar([4], 1, {
          titulo: 't',
          mensaje: 'm',
          link: '/x',
          correo: false,
        }),
      ).resolves.toBeUndefined();
    });

    it('sin pedir el correo en su Perfil solo llega la notificación en la app', async () => {
      prisma.userPreference.findMany.mockResolvedValue([]);
      prisma.user.findMany.mockResolvedValue([{ email: 'a@x.com', fullName: 'A' }]);
      await service.avisar([4], 1, { titulo: 't', mensaje: 'm', link: '/x', correo: true });
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(mail.sendMail).not.toHaveBeenCalled();
    });

    it('los correos piden la casilla de Contratación pública (el servicio de correo resuelve la del módulo o la general)', async () => {
      prisma.user.findMany.mockResolvedValue([{ email: 'a@x.com', fullName: 'A' }]);
      await service.avisar([4], 1, { titulo: 't', mensaje: 'm', link: '/x', correo: true });
      expect(mail.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'a@x.com',
          fromName: NOMBRE_REMITENTE_CP,
          companyId: 1,
          modulo: 'CONTRATACION_PUBLICA',
        }),
      );
      expect(mail.sendMail.mock.calls[0][0].from).toBeUndefined();
      expect(prisma.notificationConfig.findUnique).not.toHaveBeenCalled();
    });

    it('un destinatario que falla no impide los demás', async () => {
      prisma.notificationConfig.findUnique.mockResolvedValue({
        senderEmail: 'rrhh@x.com',
        senderName: 'RRHH',
      });
      prisma.user.findMany.mockResolvedValue([
        { email: 'a@x.com', fullName: 'A' },
        { email: 'b@x.com', fullName: 'B' },
      ]);
      mail.sendMail
        .mockRejectedValueOnce(new Error('rebotó'))
        .mockResolvedValueOnce(undefined);
      await service.avisar([4, 5], 1, {
        titulo: 't',
        mensaje: 'm',
        link: '/x',
        correo: true,
      });
      expect(mail.sendMail).toHaveBeenCalledTimes(2);
    });

    it('no repite la notificación si la misma persona viene dos veces', async () => {
      await service.avisar([4, 4], 1, {
        titulo: 't',
        mensaje: 'm',
        link: '/x',
        correo: false,
      });
      expect(notifications.create).toHaveBeenCalledTimes(1);
    });
  });
});

describe('EntregasService: historial, vista previa y bandejas', () => {
  let prisma: any;
  let drive: any;
  let service: EntregasService;

  const admin: Actor = { userId: 1, companyId: 1, puedeEscribir: true };
  const ana: Actor = { userId: 4, companyId: 1, puedeEscribir: false };
  const otra: Actor = { userId: 99, companyId: 1, puedeEscribir: false };

  const subida = (over: Record<string, unknown> = {}) =>
    entrega({
      estado: 'ENTREGADO',
      origen: 'ARCHIVO',
      url: 'https://drive.google.com/file/d/ARCH1/view',
      ...over,
    });

  beforeEach(() => {
    prisma = {
      // Los ciclos por contrato (día de corte): sin contratos activos todo cae en el mes calendario.
      cPContrato: { findMany: jest.fn().mockResolvedValue([]) },
      cPEntidadPublica: {
        findFirst: jest.fn().mockResolvedValue({ ...entidad, driveFolderId: 'ENT' }),
      },
      cPEntregaDocumento: { findFirst: jest.fn(), findMany: jest.fn() },
      cPEntregaHistorial: { findMany: jest.fn() },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    drive = {
      findChildFolderByName: jest.fn().mockResolvedValue({ id: 'MES', name: '2026-09' }),
      getFileMetadata: jest.fn().mockResolvedValue({
        id: 'ARCH1',
        name: 'Planilla.pdf',
        mimeType: 'application/pdf',
        size: 1000,
        parents: ['MES'],
        trashed: false,
      }),
      downloadFileBuffer: jest.fn().mockResolvedValue(Buffer.from('PDF')),
    };
    service = new EntregasService(
      prisma,
      drive as unknown as DriveService,
      {} as unknown as CPEntidadesService,
      { create: jest.fn() } as unknown as NotificationsService,
      { sendMail: jest.fn() } as unknown as GmailMailService,
      { getCompanyUserIdsWithWriteAccess: jest.fn() } as unknown as PermissionsService,
      { planDeAprobacion: jest.fn().mockResolvedValue(null) } as unknown as DocumentosService,
    );
  });

  describe('obtenerArchivo', () => {
    it('sirve el archivo subido con su tipo real', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
      const r = await service.obtenerArchivo(11, admin);
      expect(r.mimeType).toBe('application/pdf');
      expect(r.nombre).toBe('Planilla.pdf');
      expect(r.buffer.toString()).toBe('PDF');
      expect(drive.findChildFolderByName).toHaveBeenCalledWith('ENT', '2026-09');
    });

    it('lo puede ver quien es responsable del documento', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
      await expect(service.obtenerArchivo(11, ana)).resolves.toBeDefined();
    });

    it('no lo ve quien no es responsable ni es de CP', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
      await expect(service.obtenerArchivo(11, otra)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(drive.downloadFileBuffer).not.toHaveBeenCalled();
    });

    it('un enlace externo no se sirve por el servidor', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
        subida({ origen: 'ENLACE', url: 'https://drive.google.com/file/d/ARCH1/view' }),
      );
      await expect(service.obtenerArchivo(11, admin)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(drive.downloadFileBuffer).not.toHaveBeenCalled();
    });

    it('un archivo que no está en la carpeta del mes no se sirve (no es lector universal de Drive)', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
      drive.getFileMetadata.mockResolvedValue({
        id: 'ARCH1',
        name: 'Ajeno.pdf',
        mimeType: 'application/pdf',
        size: 10,
        parents: ['OTRA-CARPETA'],
        trashed: false,
      });
      await expect(service.obtenerArchivo(11, admin)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(drive.downloadFileBuffer).not.toHaveBeenCalled();
    });

    it('un archivo en la papelera no se sirve', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
      drive.getFileMetadata.mockResolvedValue({
        id: 'ARCH1', name: 'x.pdf', mimeType: 'application/pdf',
        size: 10, parents: ['MES'], trashed: true,
      });
      await expect(service.obtenerArchivo(11, admin)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('si la entidad todavía no tiene carpeta en Drive, no se sirve', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
      prisma.cPEntidadPublica.findFirst.mockResolvedValue({ ...entidad, driveFolderId: null });
      await expect(service.obtenerArchivo(11, admin)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    describe('vista previa de Word y Excel', () => {
      const excel = () =>
        drive.getFileMetadata.mockResolvedValue({
          id: 'ARCH1',
          name: 'Planilla.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          size: 1000,
          parents: ['MES'],
          trashed: false,
        });
      const convertir = convertirOfficeAPdf as jest.Mock;

      beforeEach(() => {
        convertir.mockReset();
        convertir.mockResolvedValue(Buffer.from('%PDF-convertido'));
        prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
        excel();
      });

      it('un Excel o Word se convierte a PDF solo para la vista previa', async () => {
        const r = await service.obtenerArchivo(11, admin, true);
        expect(convertir).toHaveBeenCalledWith(expect.any(Buffer), '.xlsx');
        expect(r.mimeType).toBe('application/pdf');
        expect(r.nombre).toBe('Planilla.pdf');
        expect(r.buffer.toString()).toBe('%PDF-convertido');
      });

      it('al descargar se entrega el original, sin convertir', async () => {
        const r = await service.obtenerArchivo(11, admin, false);
        expect(convertir).not.toHaveBeenCalled();
        expect(r.nombre).toBe('Planilla.xlsx');
        expect(r.mimeType).toMatch(/spreadsheetml/);
      });

      it('un PDF no pasa por LibreOffice', async () => {
        drive.getFileMetadata.mockResolvedValue({
          id: 'ARCH1', name: 'Planilla.pdf', mimeType: 'application/pdf',
          size: 1000, parents: ['MES'], trashed: false,
        });
        await service.obtenerArchivo(11, admin, true);
        expect(convertir).not.toHaveBeenCalled();
      });

      it('volver a abrir el mismo archivo no vuelve a convertir (caché en memoria)', async () => {
        await service.obtenerArchivo(11, admin, true);
        await service.obtenerArchivo(11, admin, true);
        expect(convertir).toHaveBeenCalledTimes(1);
      });

      it('un Word ya convertido no se vuelve a descargar de Drive', async () => {
        drive.getFileMetadata.mockResolvedValue({
          id: 'ARCH1', name: 'Oficio.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          size: 1000, parents: ['MES'], trashed: false,
        });
        await service.obtenerArchivo(11, admin, true);
        await service.obtenerArchivo(11, admin, true);
        expect(convertir).toHaveBeenCalledTimes(1);
        expect(drive.downloadFileBuffer).toHaveBeenCalledTimes(1);
      });

      it('aunque el PDF esté en memoria, se sigue comprobando que el archivo cuelga de la carpeta del mes', async () => {
        drive.getFileMetadata.mockResolvedValue({
          id: 'ARCH1', name: 'Oficio.docx', mimeType: 'application/msword',
          size: 1000, parents: ['MES'], trashed: false,
        });
        await service.obtenerArchivo(11, admin, true);
        drive.getFileMetadata.mockResolvedValue({
          id: 'ARCH1', name: 'Oficio.docx', mimeType: 'application/msword',
          size: 1000, parents: ['OTRA-CARPETA'], trashed: false,
        });
        await expect(service.obtenerArchivo(11, admin, true)).rejects.toBeInstanceOf(
          NotFoundException,
        );
      });

      it('la carpeta del mes se busca una sola vez en vistas seguidas', async () => {
        await service.obtenerArchivo(11, admin, true);
        await service.obtenerArchivo(11, admin, true);
        expect(drive.findChildFolderByName).toHaveBeenCalledTimes(1);
      });

      it('si LibreOffice falla, responde un mensaje amable (503) y no el error crudo', async () => {
        convertir.mockRejectedValue(new Error('spawn soffice ENOENT'));
        const promesa = service.obtenerArchivo(11, admin, true);
        await expect(promesa).rejects.toBeInstanceOf(ServiceUnavailableException);
        await expect(promesa).rejects.toThrow(/vista previa/i);
      });
    });
  });

  describe('historial', () => {
    it('devuelve la línea de tiempo en orden y solo a quien corresponde', async () => {
      prisma.cPEntregaDocumento.findFirst.mockResolvedValue(subida());
      prisma.cPEntregaHistorial.findMany.mockResolvedValue([
        { id: 1, accion: 'ENTREGADO', motivo: null, origen: 'ARCHIVO', usuarioNombre: 'Ana', createdAt: new Date() },
      ]);
      const h = await service.historial(11, ana);
      expect(h).toHaveLength(1);
      expect(prisma.cPEntregaHistorial.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { entregaId: 11 } }),
      );
      await expect(service.historial(11, otra)).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('bandejas', () => {
    const fila = (id: number, estado: string, limite: string) => ({
      id,
      nombre: `Doc ${id}`,
      descripcion: null,
      estado,
      fechaLimite: new Date(`${limite}T00:00:00Z`),
      motivoRechazo: estado === 'RECHAZADO' ? 'Ilegible' : null,
      origen: null,
      url: null,
      entregadoPorNombre: null,
      entregadoAt: null,
      revisadoPorNombre: null,
      revisadoAt: null,
      department: null,
      solicitud: { id: 3, anio: 2026, mes: 9, entidadId: 7, entidadNombre: null, areaPide: null, entidad: { id: 7, nombre: 'Municipio de Prueba' } },
    });

    it('mis documentos: rechazados primero, luego vencidos, luego por fecha', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-09-20T15:00:00Z'));
      prisma.cPEntregaDocumento.findMany.mockResolvedValue([
        fila(1, 'PENDIENTE', '2026-09-30'),
        fila(2, 'PENDIENTE', '2026-09-10'), // vencido
        fila(3, 'RECHAZADO', '2026-09-28'),
        fila(4, 'PENDIENTE', '2026-09-22'),
      ]);
      const r = await service.misDocumentos(ana);
      jest.useRealTimers();
      expect(r.map((x: { id: number }) => x.id)).toEqual([3, 2, 4, 1]);
      expect(prisma.cPEntregaDocumento.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            responsables: { some: { userId: 4 } },
            estado: { in: ['PENDIENTE', 'RECHAZADO'] },
          }),
        }),
      );
    });

    it('por revisar: solo lo entregado, de la empresa, lo más antiguo primero', async () => {
      prisma.cPEntregaDocumento.findMany.mockResolvedValue([fila(1, 'ENTREGADO', '2026-09-30')]);
      const r = await service.porRevisar(admin);
      expect(r[0]).toEqual(expect.objectContaining({ id: 1, entidadNombre: 'Municipio de Prueba' }));
      expect(prisma.cPEntregaDocumento.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { estado: 'ENTREGADO', solicitud: { companyId: 1, estado: 'ENVIADA', areaPide: null } },
          orderBy: [{ entregadoAt: 'asc' }, { id: 'asc' }],
        }),
      );
    });
  });
});

describe('EntregasService: entregar de nuevo (reemplazar o conservar el archivo anterior)', () => {
  let prisma: any;
  let drive: any;
  let service: EntregasService;

  const ana: Actor = { userId: 4, companyId: 1, puedeEscribir: false };

  // Entrega ya rechazada, con un archivo subido antes (ANTERIOR) en la carpeta del mes.
  const rechazada = (over: Record<string, unknown> = {}) =>
    entrega({
      estado: 'RECHAZADO',
      origen: 'ARCHIVO',
      url: 'https://drive.google.com/file/d/ANTERIOR/view',
      ...over,
    });
  const nueva = {
    origen: 'ARCHIVO' as const,
    url: 'https://drive.google.com/file/d/NUEVO/view',
  };

  beforeEach(() => {
    prisma = {
      // Los ciclos por contrato (día de corte): sin contratos activos todo cae en el mes calendario.
      cPContrato: { findMany: jest.fn().mockResolvedValue([]) },
      cPEntidadPublica: {
        findFirst: jest.fn().mockResolvedValue({ ...entidad, driveFolderId: 'ENT' }),
      },
      cPSolicitudMensual: {
        findFirst: jest.fn().mockResolvedValue(
          solicitud({
            estado: 'ENVIADA',
            entregas: [entregaDeSolicitud(11, 'Planilla IESS', [4])],
          }),
        ),
      },
      cPEntregaDocumento: {
        findFirst: jest.fn().mockResolvedValue(rechazada()),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      cPEntregaHistorial: { create: jest.fn() },
      user: {
        findUnique: jest.fn().mockResolvedValue({ fullName: 'Ana Responsable' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      notificationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockResolvedValue([]),
      // Columnas de «Documentos» (tipo, nota, versión): SQL directo.
      $queryRaw: jest.fn().mockResolvedValue([]),
      $executeRaw: jest.fn().mockResolvedValue(0),
    };
    drive = {
      findChildFolderByName: jest.fn().mockResolvedValue({ id: 'MES', name: '2026-09' }),
      getFileMetadata: jest.fn().mockResolvedValue({
        id: 'ANTERIOR',
        name: 'viejo.pdf',
        mimeType: 'application/pdf',
        size: 10,
        parents: ['MES'],
        trashed: false,
      }),
      deleteFileById: jest.fn().mockResolvedValue(undefined),
    };
    service = new EntregasService(
      prisma,
      drive as unknown as DriveService,
      {} as unknown as CPEntidadesService,
      { create: jest.fn().mockResolvedValue({}) } as unknown as NotificationsService,
      { sendMail: jest.fn() } as unknown as GmailMailService,
      {
        getCompanyUserIdsWithWriteAccess: jest.fn().mockResolvedValue([1]),
      } as unknown as PermissionsService,
      { planDeAprobacion: jest.fn().mockResolvedValue(null) } as unknown as DocumentosService,
    );
  });

  it('reemplazar: borra de Drive el archivo anterior y registra la entrega', async () => {
    await service.entregar(11, { ...nueva, reemplazarAnterior: true }, ana);
    expect(drive.deleteFileById).toHaveBeenCalledWith('ANTERIOR');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('conservar (o sin elegir): no borra nada', async () => {
    await service.entregar(11, { ...nueva, reemplazarAnterior: false }, ana);
    await service.entregar(11, nueva, ana);
    expect(drive.deleteFileById).not.toHaveBeenCalled();
  });

  it('si el anterior era un enlace externo, no toca Drive', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
      rechazada({ origen: 'ENLACE' }),
    );
    await service.entregar(11, { ...nueva, reemplazarAnterior: true }, ana);
    expect(drive.deleteFileById).not.toHaveBeenCalled();
    expect(drive.getFileMetadata).not.toHaveBeenCalled();
  });

  it('no borra un archivo que no cuelga de la carpeta del mes (la URL la manda el navegador)', async () => {
    drive.getFileMetadata.mockResolvedValue({
      id: 'ANTERIOR', name: 'ajeno.pdf', mimeType: 'application/pdf',
      size: 10, parents: ['OTRA-CARPETA'], trashed: false,
    });
    await service.entregar(11, { ...nueva, reemplazarAnterior: true }, ana);
    expect(drive.deleteFileById).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('no borra un archivo que ya está en la papelera', async () => {
    drive.getFileMetadata.mockResolvedValue({
      id: 'ANTERIOR', name: 'x.pdf', mimeType: 'application/pdf',
      size: 10, parents: ['MES'], trashed: true,
    });
    await service.entregar(11, { ...nueva, reemplazarAnterior: true }, ana);
    expect(drive.deleteFileById).not.toHaveBeenCalled();
  });

  it('no borra si es el mismo archivo que se está entregando', async () => {
    await service.entregar(
      11,
      { origen: 'ARCHIVO', url: 'https://drive.google.com/file/d/ANTERIOR/view', reemplazarAnterior: true },
      ana,
    );
    expect(drive.deleteFileById).not.toHaveBeenCalled();
  });

  it('no borra si otra entrega usa el mismo enlace', async () => {
    prisma.cPEntregaDocumento.count.mockResolvedValue(1);
    await service.entregar(11, { ...nueva, reemplazarAnterior: true }, ana);
    expect(drive.deleteFileById).not.toHaveBeenCalled();
  });

  it('si el archivo anterior ya no existe en Drive (404), sigue y registra la entrega', async () => {
    drive.getFileMetadata.mockRejectedValue(Object.assign(new Error('File not found'), { code: 404 }));
    await expect(
      service.entregar(11, { ...nueva, reemplazarAnterior: true }, ana),
    ).resolves.toBeDefined();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('si Drive falla al borrar, avisa y NO registra la entrega (no deja un duplicado sin avisar)', async () => {
    drive.deleteFileById.mockRejectedValue(new Error('Drive caído'));
    await expect(
      service.entregar(11, { ...nueva, reemplazarAnterior: true }, ana),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.cPEntregaDocumento.update).not.toHaveBeenCalled();
  });
});

describe('EntregasService: pedir documentos (generales, de proceso y de otras áreas)', () => {
  let prisma: any;
  let notifications: { create: jest.Mock };
  let drive: any;
  let service: EntregasService;
  const admin: Actor = { userId: 1, companyId: 1, puedeEscribir: true };
  const ana: Actor = { userId: 4, companyId: 1, puedeEscribir: false }; // quien entrega
  const rrhh: Actor = { userId: 8, companyId: 1, puedeEscribir: false }; // quien pide desde otra área

  /** Solicitud sin entidad registrada tal como la devuelve `cargarSolicitud`. */
  const libre = (over: Record<string, unknown> = {}) => ({
    id: 9,
    entidadId: null,
    entidadNombre: 'EJEMPLO Subasta Municipio de Prueba',
    areaPide: null,
    anio: 2026,
    mes: 12,
    estado: 'ENVIADA',
    enviadaAt: new Date(),
    createdBy: 1,
    companyId: 1,
    entidad: null,
    entregas: [] as any[],
    ...over,
  });
  const doc = (over: Record<string, unknown> = {}) => ({
    id: 5,
    nombre: 'Permiso de tenencia de armas',
    estado: 'PENDIENTE',
    fechaLimite: fecha('2026-12-30'),
    pedidoPorId: 1,
    responsables: [{ userId: 4 }],
    solicitud: libre(),
    ...over,
  });

  beforeEach(() => {
    prisma = {
      cPContrato: { findMany: jest.fn().mockResolvedValue([]) },
      cPEntidadPublica: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      cPSolicitudMensual: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        // insertarPedido relee la solicitud que acaba de usar (la creada o la encontrada).
        findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: number } }) => {
          for (const m of [prisma.cPSolicitudMensual.create, prisma.cPSolicitudMensual.findFirst]) {
            const v = await m.mock.results.at(-1)?.value;
            if (v?.id === where.id) return v;
          }
          return libre({ id: where.id });
        }),
        update: jest.fn(),
      },
      cPEntregaDocumento: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0), create: jest.fn(), update: jest.fn() },
      cPEntregaHistorial: { create: jest.fn() },
      user: {
        findMany: jest.fn().mockResolvedValue([{ id: 4 }]),
        findUnique: jest.fn().mockResolvedValue({ fullName: 'Persona' }),
        findFirst: jest.fn().mockResolvedValue({ fullName: 'Rosa RRHH', department: { name: 'RRHH' } }),
      },
      department: { findUnique: jest.fn() },
      userPreference: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn().mockResolvedValue([]),
      // Columnas de «Documentos» (tipo, nota, versión): SQL directo.
      $queryRaw: jest.fn().mockResolvedValue([]),
      $executeRaw: jest.fn().mockResolvedValue(0),
    };
    notifications = { create: jest.fn().mockResolvedValue({}) };
    drive = {
      getConfig: jest.fn().mockResolvedValue({ driveFolderId: 'RAIZ' }),
      findChildFolderByName: jest.fn().mockResolvedValue(null),
      createSubfolder: jest.fn().mockImplementation(async (_p: string, n: string) => `ID:${n}`),
      uploadFile: jest.fn().mockResolvedValue({ url: 'https://drive/x' }),
    };
    service = new EntregasService(
      prisma,
      drive as unknown as DriveService,
      { carpetaDeEntidad: jest.fn() } as unknown as CPEntidadesService,
      notifications as unknown as NotificationsService,
      { sendMail: jest.fn() } as unknown as GmailMailService,
      { getCompanyUserIdsWithWriteAccess: jest.fn().mockResolvedValue([1]) } as unknown as PermissionsService,
      { planDeAprobacion: jest.fn().mockResolvedValue(null) } as unknown as DocumentosService,
    );
  });

  const dtoPedido = { nombre: ' Permiso de tenencia de armas 2027 ', fechaLimite: '2027-01-15', responsableIds: [4] };

  it('Contratación Pública pide para un proceso: pedido a su nombre, mes de la fecha límite, avisa a quien entrega', async () => {
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(null);
    prisma.cPSolicitudMensual.create.mockResolvedValue(libre({ id: 12, anio: 2027, mes: 1 }));
    prisma.cPEntregaDocumento.create.mockResolvedValue({ id: 30, nombre: 'Permiso de tenencia de armas 2027', fechaLimite: fecha('2027-01-15') });
    const r = await service.crearPedido({ ...dtoPedido, entidadNombre: ' EJEMPLO  Subasta ' }, admin);
    expect(r).toEqual(expect.objectContaining({ id: 30, solicitudId: 12, ids: [30] }));
    expect(prisma.cPSolicitudMensual.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entidadId: null, entidadNombre: 'EJEMPLO Subasta', areaPide: null, anio: 2027, mes: 1, estado: 'ENVIADA' }),
    });
    expect(prisma.cPEntregaDocumento.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ pedidoPorId: 1, nombre: 'Permiso de tenencia de armas 2027' }),
    );
    expect(prisma.cPEntidadPublica.create).toBeUndefined();
    const aviso = notifications.create.mock.calls[0][0];
    expect(aviso.userId).toBe(4);
    expect(aviso.link).toBe('/documentos');
  });

  it('desde otra área el pedido es siempre general y queda a nombre del área de quien pide', async () => {
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(null);
    prisma.cPSolicitudMensual.create.mockResolvedValue(libre({ id: 13, entidadNombre: null, areaPide: 'RRHH' }));
    prisma.cPEntregaDocumento.create.mockResolvedValue({ id: 31, nombre: 'Cédulas', fechaLimite: fecha('2027-01-15') });
    await service.crearPedido({ ...dtoPedido, entidadNombre: 'Un proceso que no cuenta' }, rrhh);
    expect(prisma.cPSolicitudMensual.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entidadNombre: null, areaPide: 'RRHH' }),
    });
    expect(prisma.cPEntregaDocumento.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ pedidoPorId: 8, pedidoPorNombre: 'Rosa RRHH' }),
    );
    expect(notifications.create.mock.calls[0][0].message).toContain('Rosa RRHH te pide');
  });

  it('un pedido general reutiliza el del mismo mes y área; pedir sin responsables falla', async () => {
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre({ id: 13, entidadNombre: null, areaPide: 'RRHH' }));
    prisma.cPEntregaDocumento.create.mockResolvedValue({ id: 32, nombre: 'x', fechaLimite: fecha('2027-01-15') });
    await service.crearPedido(dtoPedido, rrhh);
    expect(prisma.cPSolicitudMensual.create).not.toHaveBeenCalled();
    expect(prisma.cPSolicitudMensual.findFirst.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ entidadId: null, entidadNombre: null, areaPide: { equals: 'RRHH', mode: 'insensitive' } }),
    );
    prisma.user.findMany.mockResolvedValue([]);
    await expect(service.crearPedido({ ...dtoPedido, responsableIds: [] }, rrhh)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('no se puede pedir un documento a uno mismo ni con fecha límite pasada', async () => {
    await expect(service.crearPedido({ ...dtoPedido, responsableIds: [8] }, rrhh)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.crearPedido({ ...dtoPedido, fechaLimite: '2020-01-01' }, rrhh)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.cPEntregaDocumento.create).not.toHaveBeenCalled();
  });

  it('quien pide sin área asignada no muestra «(Sin área)» en el aviso', async () => {
    prisma.user.findFirst.mockResolvedValue({ fullName: 'Rosa', department: null });
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(null);
    prisma.cPSolicitudMensual.create.mockResolvedValue(libre({ id: 14, entidadNombre: null, areaPide: 'Sin área' }));
    prisma.cPEntregaDocumento.create.mockResolvedValue({ id: 33, nombre: 'Cédulas', fechaLimite: fecha('2027-01-15') });
    await service.crearPedido(dtoPedido, rrhh);
    const msg = notifications.create.mock.calls[0][0].message;
    expect(msg).not.toContain('Sin área');
    expect(msg).toContain('. Fecha límite:');
  });

  it('el motivo de un rechazo pide al menos 10 caracteres en el servidor', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc({ pedidoPorId: 8, estado: 'ENTREGADO', solicitud: libre({ entidadNombre: null, areaPide: 'RRHH' }) }));
    await expect(service.rechazar(5, { motivo: '   corto   ' }, rrhh)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.cPEntregaHistorial.create).not.toHaveBeenCalled();
  });

  it('quitar al último responsable de un documento no rompe nada (queda sin responsables, sin error)', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc());
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre());
    prisma.user.findMany.mockResolvedValue([]);
    await expect(service.actualizarEntrega(5, { responsableIds: [] }, admin)).resolves.toBeDefined();
  });

  it('quien pidió desde otra área aprueba y rechaza; el personal de CP no puede con pedidos ajenos', async () => {
    const deRrhh = doc({ pedidoPorId: 8, estado: 'ENTREGADO', solicitud: libre({ entidadNombre: null, areaPide: 'RRHH' }) });
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(deRrhh);
    const ok = await service.aprobar(5, rrhh);
    expect(ok).toEqual({ ok: true });
    expect(prisma.cPEntregaHistorial.create || prisma.$transaction).toBeDefined();
    await expect(service.aprobar(5, admin)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.rechazar(5, { motivo: 'Motivo de prueba largo' }, admin)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.recordarEntrega(5, ana)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('en un pedido de Contratación Pública el personal de CP sigue revisando (y quien pidió también)', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc({ estado: 'ENTREGADO', pedidoPorId: 8 }));
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre());
    await expect(service.aprobar(5, admin)).resolves.toBeDefined();
    await expect(service.aprobar(5, ana)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('al entregar un documento de otra área avisa solo a quien lo pidió, a su página de pedidos', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(
      doc({ pedidoPorId: 8, solicitud: libre({ entidadNombre: null, areaPide: 'RRHH' }) }),
    );
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre({ entidadNombre: null, areaPide: 'RRHH' }));
    await service.entregar(5, { origen: 'ENLACE', url: 'https://drive.google.com/file/d/abc/view' }, ana);
    const avisos = notifications.create.mock.calls.map((c) => c[0]);
    expect(avisos.map((a) => a.userId)).toEqual([8]);
    expect(avisos[0].link).toBe('/documentos?pestana=por-aprobar');
  });

  it('los archivos de un pedido general van a «Documentos solicitados/AAAA-MM»; los de otra área, dentro de su carpeta', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc({ solicitud: libre({ entidadNombre: null, areaPide: null }) }));
    const file = { originalname: 'a.pdf', buffer: Buffer.from('x'), mimetype: 'application/pdf' } as Express.Multer.File;
    await service.subirArchivo(5, file, ana);
    expect(drive.createSubfolder.mock.calls.map((c: string[]) => c[1])).toEqual(['Documentos solicitados', '2026-12']);

    drive.createSubfolder.mockClear();
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc({ pedidoPorId: 8, solicitud: libre({ entidadNombre: null, areaPide: 'RRHH' }) }));
    await service.subirArchivo(5, file, ana);
    expect(drive.createSubfolder.mock.calls.map((c: string[]) => c[1])).toEqual(['Documentos solicitados', 'RRHH', '2026-12']);
    expect(drive.uploadFile.mock.calls[1][2]).toBe('Permiso de tenencia de armas - a.pdf');
  });

  it('un pedido de un proceso lleva el nombre del proceso en el archivo', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc());
    const file = { originalname: 'a.pdf', buffer: Buffer.from('x'), mimetype: 'application/pdf' } as Express.Multer.File;
    await service.subirArchivo(5, file, ana);
    expect(drive.uploadFile.mock.calls[0][2]).toBe('EJEMPLO Subasta Municipio de Prueba - Permiso de tenencia de armas - a.pdf');
  });

  it('sin carpeta raíz configurada avisa claro (y se puede pegar un enlace)', async () => {
    drive.getConfig.mockResolvedValue(null);
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc());
    const file = { originalname: 'a.pdf', buffer: Buffer.from('x'), mimetype: 'application/pdf' } as Express.Multer.File;
    await expect(service.subirArchivo(5, file, ana)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('la solicitud de otra área no se abre desde Contratación Pública', async () => {
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre({ areaPide: 'RRHH', entidadNombre: null }));
    await expect(service.obtenerSolicitud(9, admin)).rejects.toBeInstanceOf(NotFoundException);
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc({ solicitud: libre({ areaPide: 'RRHH' }) }));
    await expect(service.eliminarEntrega(5, admin)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('CP ve «¿Es la entidad X?» solo en un proceso, y un pedido general no se vincula', async () => {
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre());
    prisma.cPEntidadPublica.findMany.mockResolvedValue([{ id: 21, nombre: 'Municipio de Prueba' }]);
    expect((await service.obtenerSolicitud(9, admin)).entidadSugerida).toEqual({ id: 21, nombre: 'Municipio de Prueba' });
    expect((await service.obtenerSolicitud(9, admin)).tipoPedido).toBe('PROCESO');
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre({ entidadNombre: null }));
    expect((await service.obtenerSolicitud(9, admin)).tipoPedido).toBe('GENERAL');
    await expect(service.vincularSolicitud(9, 21, admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('vincular pasa el pedido a la entidad elegida y borra el nombre escrito', async () => {
    prisma.cPSolicitudMensual.findFirst.mockResolvedValue(libre());
    prisma.cPEntidadPublica.findFirst.mockResolvedValue({ id: 21, nombre: 'Municipio de Prueba' });
    prisma.cPSolicitudMensual.findUnique.mockResolvedValue(null);
    await service.vincularSolicitud(9, 21, admin);
    expect(prisma.cPSolicitudMensual.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { entidadId: 21, entidadNombre: null } });
  });

  it('las listas: CP ve solo pedidos de CP; cada persona ve los que pidió, con si puede revisarlos', async () => {
    await service.listarPedidos(admin);
    expect(prisma.cPEntregaDocumento.findMany.mock.calls[0][0].where.OR).toContainEqual(
      { solicitud: expect.objectContaining({ areaPide: null, estado: 'ENVIADA' }) },
    );
    prisma.cPEntregaDocumento.findMany.mockClear();
    prisma.cPEntregaDocumento.findMany.mockResolvedValue([
      {
        id: 5, nombre: 'Cédulas', descripcion: null, estado: 'ENTREGADO', fechaLimite: fecha('2026-12-30'),
        motivoRechazo: null, origen: 'ENLACE', url: 'https://x', entregadoPorNombre: 'Ana', entregadoAt: new Date(),
        revisadoPorNombre: null, revisadoAt: null, pedidoPorId: 8, pedidoPorNombre: 'Rosa RRHH',
        responsables: [{ user: { id: 4, fullName: 'Ana' } }],
        solicitud: { id: 9, anio: 2026, mes: 12, entidadId: null, entidadNombre: null, areaPide: 'RRHH', estado: 'ENVIADA', entidad: null },
      },
    ]);
    const r = await service.listarPedidosMios(rrhh);
    expect(JSON.stringify(prisma.cPEntregaDocumento.findMany.mock.calls[0][0].where)).toContain('{"pedidoPorId":8}');
    expect(r[0]).toEqual(expect.objectContaining({ tipoPedido: 'GENERAL', areaPide: 'RRHH', puedeRevisar: true, responsablesNombres: ['Ana'] }));
  });

  it('la bandeja de quien entrega muestra de qué es el pedido y quién lo pidió', async () => {
    prisma.cPEntregaDocumento.findMany.mockResolvedValue([
      {
        id: 5, nombre: 'Carpetas', descripcion: null, estado: 'PENDIENTE', fechaLimite: fecha('2026-12-30'),
        motivoRechazo: null, origen: null, url: null, entregadoPorNombre: null, entregadoAt: null,
        revisadoPorNombre: null, revisadoAt: null, pedidoPorNombre: 'Rosa RRHH',
        solicitud: { id: 9, anio: 2026, mes: 12, entidadId: null, entidadNombre: 'EJEMPLO Subasta', areaPide: null, entidad: null },
      },
    ]);
    const r = await service.misDocumentos(ana);
    expect(r[0]).toEqual(expect.objectContaining({ entidadId: null, entidadNombre: 'EJEMPLO Subasta', tipoPedido: 'PROCESO', pedidoPorNombre: 'Rosa RRHH' }));
  });
});
