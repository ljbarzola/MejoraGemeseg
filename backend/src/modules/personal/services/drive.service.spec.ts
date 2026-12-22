import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DriveService } from './drive.service';
import { MovimientoPersonalService } from './movimiento-personal.service';
import { PersonalFieldDefinitionService } from './personal-field-definition.service';
import { AdministrativeStaffFichaService } from './administrative-staff-ficha.service';
import { GuardiaFichaPersonalService } from './guardia-ficha-personal.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { resumirExpediente } from '../utils/expediente-completitud.util';

const noopMovimientoPersonalService = {
  getCedulasFuera: jest.fn().mockResolvedValue([]),
} as unknown as MovimientoPersonalService;

// Traspaso automático de campos (contratarCandidato, 4.3): sin definiciones
// configuradas por defecto, así que no interfiere con los specs que no lo
// ejercitan explícitamente.
const noopPersonalFieldDefinitionService = {
  findAll: jest.fn().mockResolvedValue([]),
} as unknown as PersonalFieldDefinitionService;

const noopAdministrativeStaffFichaService = {
  get: jest.fn().mockResolvedValue({
    cedula: '',
    departamento: null,
    fechaIngreso: null,
    activo: true,
    tipoContrato: null,
    telefono: null,
    direccion: null,
    contactoEmergenciaNombre: null,
    contactoEmergenciaTelefono: null,
    salarioAcordado: null,
    camposPersonalizados: {},
  }),
} as unknown as AdministrativeStaffFichaService;

const noopGuardiaFichaPersonalService = {
  get: jest.fn().mockResolvedValue({
    cedula: '',
    telefono: null,
    email: null,
    direccion: null,
    fechaNacimiento: null,
    contactoEmergenciaNombre: null,
    contactoEmergenciaTelefono: null,
    horario: null,
    puestoFormal: null,
    salarioAcordado: null,
    camposPersonalizados: {},
    activo: true,
  }),
} as unknown as GuardiaFichaPersonalService;

// getCompliance no toca Google Drive, pero el módulo se importa al cargar el
// servicio: se auto-mockea para no arrastrar la librería real en los specs.
jest.mock('googleapis');

describe('DriveService.getCompliance', () => {
  let service: DriveService;
  let prisma: {
    employeeDriveFolder: { findFirst: jest.Mock };
    documentType: { findMany: jest.Mock };
    employeeDocument: { findMany: jest.Mock };
    documentReview: { findMany: jest.Mock };
  };

  const folder = {
    employeeName: 'Ana Pérez',
    folderType: 'CUSTODIAS',
    lastSyncAt: new Date('2026-09-01'),
  };

  const doc = (over: any = {}) => ({
    id: 1,
    fileName: 'cedula.pdf',
    fileUrl: 'https://drive/1',
    driveFileId: 'drive-1',
    createdAt: new Date('2026-09-01'),
    ...over,
  });

  beforeEach(() => {
    prisma = {
      employeeDriveFolder: { findFirst: jest.fn().mockResolvedValue(folder) },
      documentType: { findMany: jest.fn().mockResolvedValue([]) },
      employeeDocument: { findMany: jest.fn().mockResolvedValue([]) },
      documentReview: { findMany: jest.fn().mockResolvedValue([]) },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
  });

  it('rechaza a un usuario sin empresa asociada', async () => {
    await expect(service.getCompliance('0912345678', 0)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('falla si la cédula no tiene carpeta en Drive', async () => {
    prisma.employeeDriveFolder.findFirst.mockResolvedValue(null);
    await expect(service.getCompliance('0912345678', 1)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('pide los documentos con el más reciente primero', async () => {
    await service.getCompliance('0912345678', 1);
    expect(prisma.employeeDocument.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'desc' } }),
    );
  });

  it('marca PENDIENTE cuando no hay revisión', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 7, name: 'Cédula', required: true },
    ]);
    prisma.employeeDocument.findMany.mockResolvedValue([doc()]);

    const result = await service.getCompliance('0912345678', 1);

    expect(result.documents[0]).toMatchObject({
      documentTypeId: 7,
      status: 'present',
      driveFileId: 'drive-1',
      review: { status: 'PENDIENTE', stale: false },
    });
  });

  it('adjunta la revisión a la fila del tipo de documento correspondiente', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 7, name: 'Cédula', required: true },
      { id: 8, name: 'Hoja de vida', required: true },
    ]);
    prisma.employeeDocument.findMany.mockResolvedValue([doc()]);
    prisma.documentReview.findMany.mockResolvedValue([
      {
        documentTypeId: 7,
        status: 'APROBADO',
        reason: null,
        reviewedDriveFileId: 'drive-1',
        reviewedAt: new Date('2026-09-02'),
        reviewer: { fullName: 'Leidy' },
      },
    ]);

    const result = await service.getCompliance('0912345678', 1);

    expect(result.documents[0].review).toMatchObject({
      status: 'APROBADO',
      reviewedBy: 'Leidy',
      stale: false,
    });
    expect(result.documents[1].review.status).toBe('PENDIENTE');
  });

  it('marca stale cuando el archivo actual no es el que se revisó', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 7, name: 'Cédula', required: true },
    ]);
    prisma.employeeDocument.findMany.mockResolvedValue([
      doc({ driveFileId: 'drive-NUEVO' }),
    ]);
    prisma.documentReview.findMany.mockResolvedValue([
      {
        documentTypeId: 7,
        status: 'RECHAZADO',
        reason: 'Ilegible',
        reviewedDriveFileId: 'drive-VIEJO',
        reviewer: { fullName: 'Leidy' },
      },
    ]);

    const result = await service.getCompliance('0912345678', 1);
    expect(result.documents[0].review.stale).toBe(true);
  });

  it('no marca stale si la revisión sigue PENDIENTE', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 7, name: 'Cédula', required: true },
    ]);
    prisma.employeeDocument.findMany.mockResolvedValue([
      doc({ driveFileId: 'drive-NUEVO' }),
    ]);
    prisma.documentReview.findMany.mockResolvedValue([
      {
        documentTypeId: 7,
        status: 'PENDIENTE',
        reviewedDriveFileId: 'drive-VIEJO',
        reviewer: null,
      },
    ]);

    const result = await service.getCompliance('0912345678', 1);
    expect(result.documents[0].review.stale).toBe(false);
  });

  it('un mismo archivo no puede aparecer en dos filas del checklist', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 7, name: 'Certificado Médico', required: true },
      { id: 8, name: 'Certificado de Antecedentes', required: true },
    ]);
    prisma.employeeDocument.findMany.mockResolvedValue([
      doc({
        id: 1,
        fileName: 'certificado medico.pdf',
        driveFileId: 'drive-1',
      }),
    ]);

    const result = await service.getCompliance('0912345678', 1);

    expect(result.documents[0]).toMatchObject({
      type: 'Certificado Médico',
      status: 'present',
    });
    expect(result.documents[1]).toMatchObject({
      type: 'Certificado de Antecedentes',
      status: 'missing',
    });
    expect(result.unmatchedFiles).toHaveLength(0);
  });

  it('deja como sin reconocer los archivos que no matchean ningún tipo, con su revisión', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 7, name: 'Cédula', required: true },
    ]);
    prisma.employeeDocument.findMany.mockResolvedValue([
      doc({ id: 1, fileName: 'cedula.pdf', driveFileId: 'drive-1' }),
      doc({ id: 2, fileName: 'foto perro.jpg', driveFileId: 'drive-2' }),
    ]);
    prisma.documentReview.findMany.mockResolvedValue([
      {
        documentTypeId: null,
        driveFileId: 'drive-2',
        status: 'RECHAZADO',
        reason: 'No corresponde',
        reviewedDriveFileId: 'drive-2',
        reviewer: { fullName: 'Leidy' },
      },
    ]);

    const result = await service.getCompliance('0912345678', 1);

    expect(result.unmatchedFiles).toHaveLength(1);
    expect(result.unmatchedFiles[0]).toMatchObject({
      driveFileId: 'drive-2',
      review: { status: 'RECHAZADO', reason: 'No corresponde' },
    });
  });

  it('resume las revisiones de checklist y archivos sueltos', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 7, name: 'Cédula', required: true },
      { id: 8, name: 'Hoja de vida', required: true },
    ]);
    prisma.employeeDocument.findMany.mockResolvedValue([
      doc({ id: 1, fileName: 'cedula.pdf', driveFileId: 'drive-1' }),
      doc({ id: 2, fileName: 'hoja de vida.pdf', driveFileId: 'drive-2' }),
      doc({ id: 3, fileName: 'random.png', driveFileId: 'drive-3' }),
    ]);
    prisma.documentReview.findMany.mockResolvedValue([
      {
        documentTypeId: 7,
        status: 'APROBADO',
        reviewedDriveFileId: 'drive-1',
        reviewer: null,
      },
      {
        documentTypeId: 8,
        status: 'RECHAZADO',
        reviewedDriveFileId: 'drive-2',
        reviewer: null,
      },
    ]);

    const result = await service.getCompliance('0912345678', 1);

    expect(result.reviewSummary).toEqual({
      approved: 1,
      rejected: 1,
      pending: 1,
    });
  });

  it('el tipo de documento "Contrato" respeta el flag `required` configurado, sin excepción especial', async () => {
    prisma.documentType.findMany.mockResolvedValue([
      { id: 9, name: 'Contrato', required: true },
    ]);

    const result = await service.getCompliance('0912345678', 1);

    expect(result.documents[0].required).toBe(true);
  });
});

describe('DriveService.updateJobPosition', () => {
  let service: DriveService;
  let prisma: { jobPosition: { findFirst: jest.Mock; update: jest.Mock } };
  let driveFilesUpdate: jest.Mock;
  let driveFilesCreate: jest.Mock;

  const basePosition = {
    id: 1,
    companyId: 1,
    puesto: 'Guardia',
    descripcion: null,
    camposRequeridos: [],
    archivosRequeridos: [],
    driveFolderId: 'folder-1',
    driveFileId: null as string | null,
    createdAt: new Date('2026-09-01'),
    updatedAt: new Date('2026-09-01'),
  };

  beforeEach(() => {
    prisma = { jobPosition: { findFirst: jest.fn(), update: jest.fn() } };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
    driveFilesUpdate = jest.fn().mockResolvedValue({});
    driveFilesCreate = jest
      .fn()
      .mockResolvedValue({ data: { id: 'new-json-file' } });
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: { update: driveFilesUpdate, create: driveFilesCreate },
    });
  });

  it('autorrepara el JSON en Drive cuando el puesto no tenía driveFileId', async () => {
    prisma.jobPosition.findFirst.mockResolvedValue(basePosition);
    const afterFieldUpdate = {
      ...basePosition,
      archivosRequeridos: [{ nombre: 'Cedula' }],
    };
    prisma.jobPosition.update
      .mockResolvedValueOnce(afterFieldUpdate)
      .mockResolvedValueOnce({
        ...afterFieldUpdate,
        driveFileId: 'new-json-file',
      });

    const result = await service.updateJobPosition(
      1,
      { archivosRequeridos: [{ nombre: 'Cedula' }] },
      1,
    );

    expect(driveFilesCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          name: expect.stringContaining('Puesto_'),
        }),
      }),
    );
    expect(prisma.jobPosition.update).toHaveBeenLastCalledWith({
      where: { id: 1 },
      data: { driveFolderId: 'folder-1', driveFileId: 'new-json-file' },
    });
    expect(result.driveWarning).toBeNull();
  });

  it('devuelve driveWarning si Drive falla, en vez de tragarse el error en silencio', async () => {
    prisma.jobPosition.findFirst.mockResolvedValue({
      ...basePosition,
      driveFileId: 'existing-json',
    });
    prisma.jobPosition.update.mockResolvedValueOnce({
      ...basePosition,
      driveFileId: 'existing-json',
      archivosRequeridos: [{ nombre: 'Cedula' }],
    });
    driveFilesUpdate.mockRejectedValue(new Error('rate limit'));

    const result = await service.updateJobPosition(
      1,
      { archivosRequeridos: [{ nombre: 'Cedula' }] },
      1,
    );

    // Avisa con un texto entendible; el detalle técnico de Google (aquí «rate limit») queda solo en el log del servidor.
    expect(result.driveWarning).toContain('no se pudo sincronizar con Drive');
    expect(result.driveWarning).not.toContain('rate limit');
    expect(driveFilesCreate).not.toHaveBeenCalled();
    // Sin segunda llamada a update: el enlace driveFolderId/driveFileId no cambió.
    expect(prisma.jobPosition.update).toHaveBeenCalledTimes(1);
  });
});

describe('DriveService.syncJobPositionsFromDrive', () => {
  let service: DriveService;
  let prisma: {
    folderConfig: { findFirst: jest.Mock };
    jobPosition: {
      findMany: jest.Mock;
      update: jest.Mock;
      create: jest.Mock;
      delete: jest.Mock;
    };
  };

  beforeEach(() => {
    prisma = {
      folderConfig: {
        findFirst: jest.fn().mockResolvedValue({ driveFolderId: 'root-1' }),
      },
      jobPosition: {
        findMany: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
      },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
    (service as any).listSubFolders = jest
      .fn()
      .mockResolvedValue([{ id: 'pf-1', name: 'Guardia' }]);
    (service as any).listFilesInFolder = jest
      .fn()
      .mockResolvedValue([{ id: 'json-1', name: 'Puesto_Guardia.json' }]);
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        get: jest.fn().mockResolvedValue({
          data: JSON.stringify({
            puesto: 'Guardia',
            descripcion: 'vieja (Drive desactualizado)',
            camposRequeridos: [{ nombre: 'VIEJO' }],
            archivosRequeridos: [{ nombre: 'VIEJO' }],
          }),
        }),
      },
    });
  });

  it('no pisa camposRequeridos/archivosRequeridos/descripcion de un puesto que ya existe en BD', async () => {
    prisma.jobPosition.findMany.mockResolvedValue([
      {
        id: 5,
        companyId: 1,
        puesto: 'Guardia',
        descripcion: 'actual (BD)',
        camposRequeridos: [{ nombre: 'NUEVO' }],
        archivosRequeridos: [{ nombre: 'NUEVO' }],
        driveFolderId: 'pf-1',
        driveFileId: 'json-1',
      },
    ]);

    const result = await service.syncJobPositionsFromDrive(1);

    expect(prisma.jobPosition.update).not.toHaveBeenCalled();
    expect(result.puestos[0]).toMatchObject({ id: 5, action: 'unchanged' });
  });

  it('sí autorrepara driveFolderId/driveFileId cuando el enlace está roto', async () => {
    prisma.jobPosition.findMany.mockResolvedValue([
      {
        id: 5,
        companyId: 1,
        puesto: 'Guardia',
        descripcion: 'actual (BD)',
        camposRequeridos: [{ nombre: 'NUEVO' }],
        archivosRequeridos: [{ nombre: 'NUEVO' }],
        driveFolderId: null,
        driveFileId: null,
      },
    ]);

    await service.syncJobPositionsFromDrive(1);

    expect(prisma.jobPosition.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { driveFolderId: 'pf-1', driveFileId: 'json-1' },
    });
  });
});

describe('DriveService.reassignDocumentType', () => {
  let service: DriveService;
  let prisma: {
    employeeDocument: { findFirst: jest.Mock; update: jest.Mock };
    documentType: { findFirst: jest.Mock };
  };
  let driveFilesUpdate: jest.Mock;

  beforeEach(() => {
    prisma = {
      employeeDocument: { findFirst: jest.fn(), update: jest.fn() },
      documentType: { findFirst: jest.fn() },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
    driveFilesUpdate = jest.fn().mockResolvedValue({});
    (service as any).getDriveClient = jest
      .fn()
      .mockReturnValue({ files: { update: driveFilesUpdate } });
  });

  it('renombra el archivo en Drive incluyendo el nombre del tipo, y actualiza fileName en BD', async () => {
    prisma.employeeDocument.findFirst.mockResolvedValue({
      id: 1,
      driveFileId: 'drive-2',
      fileName: 'foto perro.jpg',
      folder: 'CUSTODIAS',
    });
    prisma.documentType.findFirst.mockResolvedValue({
      id: 7,
      name: 'Cédula',
      folder: 'CUSTODIAS',
    });
    prisma.employeeDocument.update.mockResolvedValue({
      id: 1,
      fileName: 'Cédula - foto perro.jpg',
    });

    const result = await service.reassignDocumentType('drive-2', 7, 1);

    expect(driveFilesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'drive-2',
        requestBody: { name: 'Cédula - foto perro.jpg' },
      }),
    );
    expect(prisma.employeeDocument.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { fileName: 'Cédula - foto perro.jpg' },
    });
    expect(result.fileName).toBe('Cédula - foto perro.jpg');
  });

  it('rechaza si el tipo de documento pertenece a otra sección', async () => {
    prisma.employeeDocument.findFirst.mockResolvedValue({
      id: 1,
      driveFileId: 'drive-2',
      fileName: 'foto perro.jpg',
      folder: 'CUSTODIAS',
    });
    prisma.documentType.findFirst.mockResolvedValue({
      id: 9,
      name: 'Contrato',
      folder: 'RRHH_ADMIN',
    });

    await expect(
      service.reassignDocumentType('drive-2', 9, 1),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(driveFilesUpdate).not.toHaveBeenCalled();
  });
});

describe('DriveService.syncEntidadesFolder', () => {
  let service: DriveService;
  let prisma: {
    folderConfig: { findFirst: jest.Mock };
    entidad: { findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    employeeDriveFolder: { upsert: jest.Mock; findFirst: jest.Mock };
    employeeDocument: { upsert: jest.Mock };
    guardiaFichaPersonal: { findUnique: jest.Mock };
    asignacionGuardia: {
      findMany: jest.Mock;
      update: jest.Mock;
      create: jest.Mock;
    };
  };
  let driveFilesCreate: jest.Mock;
  let driveFilesUpdate: jest.Mock;
  let movimientoPersonalService: {
    getCedulasFuera: jest.Mock;
    isActivo: jest.Mock;
  };

  const entidadPublica = {
    id: 1,
    nombre: 'Banco Pichincha',
    tipo: 'PUBLICA',
    companyId: 1,
  };

  beforeEach(() => {
    movimientoPersonalService = {
      getCedulasFuera: jest.fn().mockResolvedValue([]),
      isActivo: jest.fn().mockResolvedValue(true),
    };
    prisma = {
      folderConfig: {
        findFirst: jest.fn().mockResolvedValue({ driveFolderId: 'root-1' }),
      },
      entidad: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(entidadPublica),
        update: jest
          .fn()
          .mockImplementation(({ where, data }) =>
            Promise.resolve({ ...entidadPublica, id: where.id, ...data }),
          ),
      },
      employeeDriveFolder: {
        upsert: jest.fn().mockResolvedValue({}),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      employeeDocument: { upsert: jest.fn().mockResolvedValue({}) },
      guardiaFichaPersonal: { findUnique: jest.fn().mockResolvedValue(null) },
      asignacionGuardia: {
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      movimientoPersonalService as unknown as MovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );

    // Raíz -> [Público] -> [Banco Pichincha] -> [Juan Perez - 0912345678]
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'pub-1', name: 'Público' }]);
        if (parentId === 'pub-1')
          return Promise.resolve([{ id: 'ent-1', name: 'Banco Pichincha' }]);
        if (parentId === 'ent-1')
          return Promise.resolve([
            { id: 'g-1', name: 'Juan Perez - 0912345678' },
          ]);
        return Promise.resolve([]);
      });
    (service as any).listFilesInFolder = jest
      .fn()
      .mockResolvedValue([
        { id: 'doc-1', name: 'Cedula.pdf', mimeType: 'application/pdf' },
      ]);

    driveFilesCreate = jest.fn().mockResolvedValue({ data: { id: 'ficha-1' } });
    driveFilesUpdate = jest.fn().mockResolvedValue({});
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: { create: driveFilesCreate, update: driveFilesUpdate },
    });
  });

  it('crea la entidad automáticamente cuando la carpeta no tiene fila en BD', async () => {
    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.entidad.create).toHaveBeenCalledWith({
      data: {
        nombre: 'Banco Pichincha',
        tipo: 'PUBLICA',
        companyId: 1,
        driveFolderId: 'ent-1',
      },
    });
    expect(result.entidadesCreadas).toEqual(['Banco Pichincha']);
  });

  it('renombra una entidad ya vinculada a esa carpeta en vez de crear una nueva y dejar huérfana la anterior', async () => {
    prisma.entidad.findFirst.mockResolvedValue({
      ...entidadPublica,
      nombre: 'Banco Pichincha - Matriz',
      driveFolderId: 'ent-1',
    });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.entidad.update).toHaveBeenCalledWith({
      where: { id: entidadPublica.id },
      data: { nombre: 'Banco Pichincha' },
    });
    expect(prisma.entidad.create).not.toHaveBeenCalled();
    expect(result.entidadesRenombradas).toEqual([
      '"Banco Pichincha - Matriz" → "Banco Pichincha"',
    ]);
    expect(result.entidadesCreadas).toEqual([]);
  });

  it('ancla driveFolderId la primera vez que una entidad creada a mano coincide por nombre con una carpeta', async () => {
    // No hay match por folderId (primer findFirst) pero sí por nombre (segundo findFirst).
    prisma.entidad.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...entidadPublica, driveFolderId: null });

    await service.syncEntidadesFolder(1, 1);

    expect(prisma.entidad.update).toHaveBeenCalledWith({
      where: { id: entidadPublica.id },
      data: { driveFolderId: 'ent-1' },
    });
    expect(prisma.entidad.create).not.toHaveBeenCalled();
  });

  it('avisa (sin reanclar) si dos carpetas de Drive distintas comparten el nombre de una entidad ya anclada a otra carpeta', async () => {
    prisma.entidad.findFirst
      .mockResolvedValueOnce(null) // sin match por folderId 'ent-1'
      .mockResolvedValueOnce({
        ...entidadPublica,
        driveFolderId: 'otra-carpeta-distinta',
      });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.entidad.update).not.toHaveBeenCalled();
    expect(result.entidadesColisionNombre).toHaveLength(1);
    expect(result.entidadesColisionNombre[0]).toContain('Banco Pichincha');
  });

  // Desde 2026-12-09 la sincronización NO escribe nada en la carpeta del guardia (antes creaba datos.json).
  it('NO crea datos.json en la carpeta del guardia y lo excluye de EmployeeDocument', async () => {
    const result = await service.syncEntidadesFolder(1, 1);

    expect(driveFilesCreate).not.toHaveBeenCalled();
    expect(driveFilesUpdate).not.toHaveBeenCalled();
    expect(result.fichasPersonales).toBe(0);
    // Solo Cedula.pdf debía convertirse en EmployeeDocument, nunca la ficha.
    expect(prisma.employeeDocument.upsert).toHaveBeenCalledTimes(1);
    expect(result.documentos).toBe(1);
  });

  it('excluye candidato.json y las trazas de análisis con IA de EmployeeDocument (quedaban como "documento no identificado")', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'doc-1', name: 'Cedula.pdf', mimeType: 'application/pdf' },
      { id: 'cj-1', name: 'candidato.json', mimeType: 'application/json' },
      { id: 'ia-1', name: 'analisis-ia.json', mimeType: 'application/json' },
      {
        id: 'iap-1',
        name: 'analisis-ia-pendiente.json',
        mimeType: 'application/json',
      },
    ]);

    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.employeeDocument.upsert).toHaveBeenCalledTimes(1);
    expect(result.documentos).toBe(1);
  });

  it('si Datos_Personales.json ya existe en la carpeta, NO lo toca y sigue sin contarlo como documento', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'doc-1', name: 'Cedula.pdf', mimeType: 'application/pdf' },
      {
        id: 'ficha-existente',
        name: 'Datos_Personales.json',
        mimeType: 'application/json',
      },
    ]);

    const result = await service.syncEntidadesFolder(1, 1);

    expect(driveFilesUpdate).not.toHaveBeenCalled();
    expect(driveFilesCreate).not.toHaveBeenCalled();
    expect(result.documentos).toBe(1);
    expect(result.fichasPersonales).toBe(0);
  });

  it('la sincronización de guardias no escribe nada en Drive aunque el cliente lo permita (crear, actualizar, borrar, copiar)', async () => {
    await service.syncEntidadesFolder(1, 1);

    expect(driveFilesCreate).not.toHaveBeenCalled();
    expect(driveFilesUpdate).not.toHaveBeenCalled();
    // Y el resto del sync se completó igual.
    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalled();
  });

  it('reporta carpetas de primer nivel no reconocidas sin romper el resto', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'weird-1', name: 'Archivo Viejo' }]);
        return Promise.resolve([]);
      });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(result.carpetasNoReconocidas).toEqual(['Archivo Viejo']);
    expect(result.entidadesCreadas).toEqual([]);
  });

  it('no fragmenta la identidad de un guardia si renombran mal su carpeta (misma carpeta, cédula distinta) — mantiene la cédula original y solo avisa', async () => {
    // La carpeta 'g-1' ya estaba vinculada a la cédula real 0912345678.
    // Alguien la renombra a algo con OTRA cédula (typo) — no debe crear un
    // guardia nuevo ni cerrar la asignación del guardia real.
    prisma.employeeDriveFolder.findFirst.mockResolvedValue({
      cedula: '0912345678',
      employeeName: 'Juan Perez',
    });
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'pub-1', name: 'Público' }]);
        if (parentId === 'pub-1')
          return Promise.resolve([{ id: 'ent-1', name: 'Banco Pichincha' }]);
        if (parentId === 'ent-1')
          return Promise.resolve([
            { id: 'g-1', name: 'Juan Perez - 09999999' },
          ]);
        return Promise.resolve([]);
      });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(result.renombresIgnorados).toHaveLength(1);
    expect(result.renombresIgnorados[0]).toContain('0912345678');
    // Se sigue viendo la identidad ORIGINAL en el upsert, no la cédula nueva.
    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: '0912345678' } },
      }),
    );
    expect(prisma.employeeDriveFolder.upsert).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: '09999999' } },
      }),
    );
  });

  it('registra "Apellidos Nombres" en cualquier combinación de mayúsculas aunque todavía no haya cédula', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'pub-1', name: 'Público' }]);
        if (parentId === 'pub-1')
          return Promise.resolve([{ id: 'ent-1', name: 'Banco Pichincha' }]);
        if (parentId === 'ent-1')
          return Promise.resolve([
            { id: 'g-1', name: 'ORDOÑEZ CHILAN ELIAN DALEMBERG' },
            { id: 'g-2', name: 'hidalgo zambrano either smith' },
          ]);
        return Promise.resolve([]);
      });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(result.guardiasNoReconocidos).toEqual([]);
    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: 'ID-g-1' } },
        create: expect.objectContaining({
          employeeName: 'ORDOÑEZ CHILAN ELIAN DALEMBERG',
        }),
      }),
    );
    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: 'ID-g-2' } },
      }),
    );
    for (const call of driveFilesCreate.mock.calls) {
      const body = String(call[0]?.media?.body || '');
      expect(body).toContain('"cedula": ""');
      expect(body).not.toContain('"cedula": "ID-');
    }
    expect((service as any).cedulaDeValor('ID-ab0912345678xyz')).toBe('');
    expect((service as any).cedulaDeValor('0912345678')).toBe('0912345678');
  });

  it('no crea un guardia cuando el nombre tiene guion y no hay cédula', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'pub-1', name: 'Público' }]);
        if (parentId === 'pub-1')
          return Promise.resolve([{ id: 'ent-1', name: 'Banco Pichincha' }]);
        if (parentId === 'ent-1')
          return Promise.resolve([
            { id: 'g-1', name: 'nombre - sin formato' },
          ]);
        return Promise.resolve([]);
      });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(result.guardiasNoReconocidos).toEqual(['nombre - sin formato']);
    expect(prisma.employeeDriveFolder.upsert).not.toHaveBeenCalled();
    expect(result.asignacionesAbiertas).toBe(0);
  });

  it('no vuelve a crear un guardia cuya carpeta está marcada para no mostrarse', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'pub-1', name: 'Público' }]);
        if (parentId === 'pub-1')
          return Promise.resolve([{ id: 'ent-1', name: 'Banco Pichincha' }]);
        if (parentId === 'ent-1')
          return Promise.resolve([
            { id: 'g-1', name: 'ORDOÑEZ CHILAN ELIAN DALEMBERG' },
          ]);
        return Promise.resolve([]);
      });
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'mark-1', name: 'no-mostrar-en-lista.txt', mimeType: 'text/plain' },
    ]);

    const result = await service.syncEntidadesFolder(1, 1);

    expect(result.guardiasNoReconocidos).toEqual([]);
    expect(prisma.employeeDriveFolder.upsert).not.toHaveBeenCalled();
  });

  it('quita de la lista a un guardia fuera y manda la carpeta a la papelera de su dueño', async () => {
    movimientoPersonalService.isActivo.mockResolvedValue(false);
    (prisma.employeeDriveFolder as any).findUnique = jest
      .fn()
      .mockResolvedValue({ folderId: 'g-1', cedula: '0912345678' });
    (prisma.employeeDriveFolder as any).deleteMany = jest
      .fn()
      .mockResolvedValue({ count: 1 });
    (prisma.employeeDocument as any).deleteMany = jest
      .fn()
      .mockResolvedValue({ count: 0 });
    const filesGet = jest.fn().mockResolvedValue({
      data: {
        trashed: false,
        driveId: null,
        owners: [{ emailAddress: 'rrhh@gemeseg.com' }],
        parents: ['ent-1'],
      },
    });
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: { get: filesGet, update: driveFilesUpdate, create: driveFilesCreate },
    });
    const updateComoDueno = jest.fn().mockResolvedValue({});
    (service as any).getDriveClientComoDueno = jest.fn().mockReturnValue({
      files: { update: updateComoDueno },
    });

    await service.quitarGuardiaFueraDeLista('0912345678', 1);

    expect((service as any).getDriveClientComoDueno).toHaveBeenCalledWith(
      'rrhh@gemeseg.com',
    );
    expect(updateComoDueno).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'g-1',
        requestBody: { trashed: true },
      }),
    );
    expect(driveFilesCreate).not.toHaveBeenCalled();
    expect((prisma.employeeDriveFolder as any).deleteMany).toHaveBeenCalledWith({
      where: { companyId: 1, cedula: '0912345678' },
    });
  });

  it('si la carpeta la creó la cuenta de servicio, se la pasa al dueño de la carpeta padre y va a su papelera', async () => {
    movimientoPersonalService.isActivo.mockResolvedValue(false);
    (prisma.employeeDriveFolder as any).findUnique = jest
      .fn()
      .mockResolvedValue({ folderId: 'g-1', cedula: '0912345678' });
    (prisma.employeeDriveFolder as any).deleteMany = jest
      .fn()
      .mockResolvedValue({ count: 1 });
    (prisma.employeeDocument as any).deleteMany = jest
      .fn()
      .mockResolvedValue({ count: 0 });
    const filesGet = jest.fn().mockImplementation(({ fileId }: { fileId: string }) => {
      if (fileId === 'g-1') {
        return Promise.resolve({
          data: {
            trashed: false,
            owners: [{ emailAddress: 'drive-sync@agentes-504115.iam.gserviceaccount.com' }],
            parents: ['ent-1'],
          },
        });
      }
      return Promise.resolve({
        data: {
          owners: [{ emailAddress: 'rrhh@gemeseg.com' }],
          parents: ['root-1'],
        },
      });
    });
    const permissionsCreate = jest.fn().mockResolvedValue({});
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: { get: filesGet },
      permissions: { create: permissionsCreate },
    });
    const updateComoDueno = jest.fn().mockResolvedValue({});
    (service as any).getDriveClientComoDueno = jest.fn().mockReturnValue({
      files: { update: updateComoDueno },
    });

    await service.quitarGuardiaFueraDeLista('0912345678', 1);

    expect(permissionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'g-1',
        transferOwnership: true,
        requestBody: expect.objectContaining({
          role: 'owner',
          emailAddress: 'rrhh@gemeseg.com',
        }),
      }),
    );
    expect(updateComoDueno).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'g-1',
        requestBody: { trashed: true },
      }),
    );
  });

  it('no quita de la lista si Drive no manda la carpeta a la papelera', async () => {
    movimientoPersonalService.isActivo.mockResolvedValue(false);
    (prisma.employeeDriveFolder as any).findUnique = jest
      .fn()
      .mockResolvedValue({ folderId: 'g-1', cedula: '0912345678' });
    (prisma.employeeDriveFolder as any).deleteMany = jest.fn();
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        get: jest.fn().mockResolvedValue({
          data: {
            trashed: false,
            owners: [{ emailAddress: 'rrhh@gemeseg.com' }],
            parents: [],
          },
        }),
      },
    });
    (service as any).getDriveClientComoDueno = jest.fn().mockReturnValue({
      files: {
        update: jest.fn().mockRejectedValue(new Error('unauthorized_client')),
      },
    });

    await expect(
      service.quitarGuardiaFueraDeLista('0912345678', 1),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((prisma.employeeDriveFolder as any).deleteMany).not.toHaveBeenCalled();
  });

  it('no quita de la lista a un guardia que sigue activo', async () => {
    movimientoPersonalService.isActivo.mockResolvedValue(true);
    await expect(
      service.quitarGuardiaFueraDeLista('0912345678', 1),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('Guardias no abre ningún archivo: sin cédula en el nombre entra con clave interna, sin leer nada de la carpeta', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'pub-1', name: 'Público' }]);
        if (parentId === 'pub-1')
          return Promise.resolve([{ id: 'ent-1', name: 'GUAYAS- ZUMOCACAO' }]);
        if (parentId === 'ent-1')
          return Promise.resolve([
            { id: 'g-1', name: 'PEREZ GARCIA JUAN CARLOS' },
          ]);
        return Promise.resolve([]);
      });
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'json-1', name: 'candidato.json', mimeType: 'application/json' },
    ]);
    const driveGet = jest.fn();
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: { create: driveFilesCreate, update: driveFilesUpdate, get: driveGet },
    });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(driveGet).not.toHaveBeenCalled();
    expect(result.guardiasNoReconocidos).toEqual([]);
    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: 'ID-g-1' } },
      }),
    );
  });

  it('rechaza "Apellidos - Nombres" si no hay cédula en JSON (no inventa identidad)', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'pub-1', name: 'Público' }]);
        if (parentId === 'pub-1')
          return Promise.resolve([{ id: 'ent-1', name: 'Banco Pichincha' }]);
        if (parentId === 'ent-1')
          return Promise.resolve([
            { id: 'g-1', name: 'PEREZ GARCIA - JUAN CARLOS' },
          ]);
        return Promise.resolve([]);
      });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(result.guardiasNoReconocidos).toEqual([
      'PEREZ GARCIA - JUAN CARLOS',
    ]);
    expect(prisma.employeeDriveFolder.upsert).not.toHaveBeenCalled();
  });

  it('abre una asignación nueva normalmente para un guardia que aparece por primera vez y no está "fuera"', async () => {
    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.asignacionGuardia.create).toHaveBeenCalledWith({
      data: {
        cedula: '0912345678',
        nombreGuardia: 'Juan Perez',
        entidadId: entidadPublica.id,
        fechaInicio: expect.any(Date),
        companyId: 1,
        createdBy: 1,
      },
    });
    expect(result.asignacionesAbiertas).toBe(1);
    expect(result.guardiasFueraConCarpetaActiva).toEqual([]);
  });

  it('NO reabre la asignación de un guardia marcado "fuera" (salida completada en Movimientos de Personal) aunque su carpeta siga en Drive', async () => {
    // Nadie tiene una asignación activa todavía (asignacionGuardia.findMany -> [])
    // y Movimientos de Personal ya lo dio de baja.
    movimientoPersonalService.getCedulasFuera.mockResolvedValue(['0912345678']);

    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.asignacionGuardia.create).not.toHaveBeenCalled();
    expect(result.asignacionesAbiertas).toBe(0);
    expect(result.guardiasFueraConCarpetaActiva).toEqual(['Juan Perez']);
  });

  it('cierra la asignación vieja de un guardia "fuera" que rotó de entidad en Drive, pero no abre la nueva', async () => {
    prisma.asignacionGuardia.findMany.mockResolvedValue([
      {
        id: 99,
        cedula: '0912345678',
        entidadId: 999, // entidad distinta a la que ahora muestra Drive (id 1)
        fechaFin: null,
      },
    ]);
    movimientoPersonalService.getCedulasFuera.mockResolvedValue(['0912345678']);

    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.asignacionGuardia.update).toHaveBeenCalledWith({
      where: { id: 99 },
      data: { fechaFin: expect.any(Date) },
    });
    expect(prisma.asignacionGuardia.create).not.toHaveBeenCalled();
    expect(result.asignacionesCerradas).toBe(1);
    expect(result.asignacionesAbiertas).toBe(0);
    expect(result.guardiasFueraConCarpetaActiva).toEqual(['Juan Perez']);
  });

  it('sincroniza un guardia dentro del bucket "Sin Asignar" (identidad/documentos/ficha) sin abrirle ninguna AsignacionGuardia', async () => {
    // Raíz -> [Sin Asignar] -> [Maria Lopez - 0923456789] (sin Entidad
    // intermedia: un nivel menos de anidación que Público/Privado).
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'root-1')
          return Promise.resolve([{ id: 'sa-1', name: 'Sin Asignar' }]);
        if (parentId === 'sa-1')
          return Promise.resolve([
            { id: 'g-2', name: 'Maria Lopez - 0923456789' },
          ]);
        return Promise.resolve([]);
      });

    const result = await service.syncEntidadesFolder(1, 1);

    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: '0923456789' } },
      }),
    );
    expect(result.guardiasActualizados).toBe(1);
    expect(result.fichasPersonales).toBe(0);
    // Nunca se crea ninguna Entidad ni se abre ninguna asignación para un
    // guardia que vive directamente en "Sin Asignar".
    expect(prisma.entidad.create).not.toHaveBeenCalled();
    expect(prisma.asignacionGuardia.create).not.toHaveBeenCalled();
    expect(result.carpetasNoReconocidas).toEqual([]);
  });
});

describe('DriveService.contratarCandidato', () => {
  let service: DriveService;
  let prisma: {
    employeeDriveFolder: { findFirst: jest.Mock; findMany: jest.Mock; upsert: jest.Mock };
    folderConfig: { findFirst: jest.Mock };
    jobPosition: { findFirst: jest.Mock };
  };
  let driveFilesGet: jest.Mock;
  let driveFilesUpdate: jest.Mock;
  let driveFilesCreate: jest.Mock;
  let movimientoPersonalService: Record<string, jest.Mock>;

  beforeEach(() => {
    movimientoPersonalService = {
      crearEntrada: jest.fn().mockResolvedValue({}),
      isActivo: jest.fn().mockResolvedValue(true),
    };
    prisma = {
      employeeDriveFolder: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
      },
      folderConfig: {
        findFirst: jest.fn().mockResolvedValue({ driveFolderId: 'root-1' }),
      },
      // Por defecto la vacante del postulante es de guardias — el destino que
      // contratar tenía siempre antes de que existiera tipoContratacion.
      jobPosition: {
        findFirst: jest.fn().mockResolvedValue({
          id: 7,
          puesto: 'Guardia de Seguridad',
          driveFolderId: 'puesto-1',
          tipoContratacion: 'GUARDIA',
        }),
      },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      movimientoPersonalService as unknown as MovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );

    driveFilesGet = jest.fn().mockImplementation(({ fileId }) => {
      if (fileId === 'cand-1')
        return Promise.resolve({
          data: {
            id: 'cand-1',
            name: 'Maria Lopez - 0923456789',
            parents: ['puesto-1'],
          },
        });
      throw new Error(`unexpected fileId ${fileId}`);
    });
    driveFilesUpdate = jest.fn().mockResolvedValue({});
    driveFilesCreate = jest.fn().mockResolvedValue({ data: { id: 'sa-new' } });
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        get: driveFilesGet,
        update: driveFilesUpdate,
        create: driveFilesCreate,
      },
    });
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([]);
    (service as any).listSubFolders = jest.fn().mockResolvedValue([]);
  });

  it('rechaza una carpeta cuyo nombre no se puede leer como "Nombre - Cédula"', async () => {
    driveFilesGet.mockResolvedValue({
      data: { id: 'cand-1', name: 'carpeta rara', parents: ['puesto-1'] },
    });

    await expect(service.contratarCandidato(1, 'cand-1', 2)).rejects.toThrow(
      /cédula/i,
    );
    expect(driveFilesUpdate).not.toHaveBeenCalled();
  });

  it('contrata un guardia nombrado "Apellidos Nombres" usando la cédula de candidato.json', async () => {
    driveFilesGet.mockImplementation(({ fileId, alt }: { fileId: string; alt?: string }) => {
      if (fileId === 'cand-1' && !alt)
        return Promise.resolve({
          data: {
            id: 'cand-1',
            name: 'LOPEZ - MARIA',
            parents: ['puesto-1'],
          },
        });
      if (fileId === 'json-1' && alt === 'media')
        return Promise.resolve({
          data: JSON.stringify({
            datosFormulario: { Cédula: '0923456789', Apellidos: 'LOPEZ', Nombres: 'MARIA' },
          }),
        });
      throw new Error(`unexpected fileId ${fileId}`);
    });
    (service as any).listFilesInFolder = jest
      .fn()
      .mockResolvedValue([{ id: 'json-1', name: 'candidato.json' }]);

    const result = await service.contratarCandidato(1, 'cand-1', 2);

    expect(result.cedula).toBe('0923456789');
    // Formato estandar "Apellidos Nombres": el guion del nombre de la carpeta
    // vieja no se arrastra al nombre que queda registrado.
    expect(result.nombre).toBe('LOPEZ MARIA');
    expect(driveFilesUpdate).toHaveBeenCalled();
    // El guardia contratado queda vinculado a su carpeta con la cédula real,
    // para que Guardias lo reconozca sin abrir archivos.
    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: '0923456789' } },
        create: expect.objectContaining({
          employeeName: 'LOPEZ MARIA',
          folderId: 'cand-1',
          folderType: 'CUSTODIAS',
        }),
      }),
    );
  });

  it('rechaza si ya existe un guardia con esa cédula, sin mover ni escribir nada', async () => {
    prisma.employeeDriveFolder.findFirst.mockResolvedValue({
      cedula: '0923456789',
      employeeName: 'Maria Lopez',
    });

    await expect(service.contratarCandidato(1, 'cand-1', 2)).rejects.toThrow(
      /ya existe un guardia/i,
    );
    expect(driveFilesUpdate).not.toHaveBeenCalled();
    expect(driveFilesCreate).not.toHaveBeenCalled();
  });

  it('permite recontratar una cédula que ya existe si el guardia está marcado como "fuera" (salida completada)', async () => {
    prisma.employeeDriveFolder.findFirst.mockResolvedValue({
      cedula: '0923456789',
      employeeName: 'Maria Lopez',
    });
    movimientoPersonalService.isActivo.mockResolvedValue(false);

    const result = await service.contratarCandidato(1, 'cand-1', 2);

    expect(result.cedula).toBe('0923456789');
    expect(driveFilesUpdate).toHaveBeenCalled();
    expect(movimientoPersonalService.crearEntrada).toHaveBeenCalled();
  });

  it('crea la carpeta "Sin Asignar" si todavía no existe, mueve la carpeta del candidato ahí y marca su estado', async () => {
    const result = await service.contratarCandidato(1, 'cand-1', 2);

    expect(driveFilesCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          name: 'Sin Asignar',
          parents: ['root-1'],
          mimeType: 'application/vnd.google-apps.folder',
        }),
      }),
    );
    // candidato.json (no existía ninguno) con el estado de contratación.
    expect(driveFilesCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({ name: 'candidato.json' }),
        media: expect.objectContaining({
          body: expect.stringContaining('"estado": "CONTRATADO"'),
        }),
      }),
    );
    expect(driveFilesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'cand-1',
        addParents: 'sa-new',
        removeParents: 'puesto-1',
      }),
    );
    expect(result).toEqual({
      cedula: '0923456789',
      nombre: 'Maria Lopez',
      carpetaDestino: 'Sin Asignar',
      tipoContratacion: 'GUARDIA',
    });
  });

  it('no renombra la carpeta al contratar a un guardia (Guardias la nombra "Nombre - Cédula", que es como ya viene)', async () => {
    await service.contratarCandidato(1, 'cand-1', 2);

    const moveCall = driveFilesUpdate.mock.calls.find(
      ([arg]) => arg?.fileId === 'cand-1' && arg?.addParents,
    );
    expect(moveCall).toBeDefined();
    expect(moveCall![0].requestBody).toBeUndefined();
  });

  it('reusa la carpeta "Sin Asignar" si ya existe en vez de crear una duplicada', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockResolvedValue([{ id: 'sa-existente', name: 'Sin Asignar' }]);

    await service.contratarCandidato(1, 'cand-1', 2);

    expect(driveFilesCreate).not.toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          mimeType: 'application/vnd.google-apps.folder',
        }),
      }),
    );
    expect(driveFilesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ addParents: 'sa-existente' }),
    );
  });

  it('no trata como recontratación a otra persona que reutiliza la cédula de un guardia inactivo', async () => {
    prisma.employeeDriveFolder.findFirst.mockResolvedValue({
      cedula: '0923456789',
      employeeName: 'JUAN PEREZ',
    });
    movimientoPersonalService.isActivo.mockResolvedValue(false);

    await expect(service.contratarCandidato(1, 'cand-1', 2)).rejects.toThrow(
      /ya pertenece a "JUAN PEREZ"/i,
    );
    expect(driveFilesUpdate).not.toHaveBeenCalled();
  });

  it('si Google no deja mover la carpeta, copia el expediente y manda el original a la papelera', async () => {
    driveFilesUpdate.mockImplementation((arg: { requestBody?: { trashed?: boolean } }) => {
      if (arg?.requestBody?.trashed) return Promise.resolve({});
      return Promise.reject(new Error('The user does not have sufficient permissions for this file'));
    });
    const driveFilesCopy = jest.fn().mockResolvedValue({ data: { id: 'copia-archivo' } });
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        get: driveFilesGet,
        update: driveFilesUpdate,
        create: driveFilesCreate,
        copy: driveFilesCopy,
      },
    });

    const result = await service.contratarCandidato(1, 'cand-1', 2);

    expect(result.cedula).toBe('0923456789');
    expect(driveFilesCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          name: 'Maria Lopez - 0923456789',
          parents: ['sa-new'],
          mimeType: 'application/vnd.google-apps.folder',
        }),
      }),
    );
    expect(driveFilesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: 'cand-1',
        requestBody: { trashed: true },
      }),
    );
  });

  // Vacante ADMINISTRATIVO: otro destino y, sobre todo, otro formato de nombre
  // de carpeta ("Nombre - Puesto" en vez de "Nombre - Cédula").
  describe('cuando la vacante es ADMINISTRATIVO', () => {
    beforeEach(() => {
      prisma.jobPosition.findFirst.mockResolvedValue({
        id: 9,
        puesto: 'Contadora',
        driveFolderId: 'puesto-1',
        tipoContratacion: 'ADMINISTRATIVO',
      });
      prisma.folderConfig.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.type === 'PERSONAL_ADMIN'
            ? { driveFolderId: 'admin-root' }
            : { driveFolderId: 'root-1' },
        ),
      );
    });

    it('mueve la carpeta a Personal Administrativo y la renombra a "Apellidos Nombres", sin el puesto', async () => {
      const result = await service.contratarCandidato(1, 'cand-1', 2);

      const moveCall = driveFilesUpdate.mock.calls.find(
        ([arg]) => arg?.fileId === 'cand-1' && arg?.addParents,
      );
      expect(moveCall).toBeDefined();
      // El renombrado viaja junto al movimiento. Desde el estandar de
      // nombres, la carpeta queda solo con apellidos y nombres: ni el puesto
      // ni la cedula van en el nombre, viven en datos.json / candidato.json.
      expect(moveCall![0]).toEqual(
        expect.objectContaining({
          addParents: 'admin-root',
          removeParents: 'puesto-1',
          requestBody: { name: 'Maria Lopez' },
        }),
      );
      expect(result).toEqual({
        cedula: '0923456789',
        nombre: 'Maria Lopez',
        carpetaDestino: 'Personal Administrativo',
        tipoContratacion: 'ADMINISTRATIVO',
      });
    });

    it('no crea ni usa el bucket "Sin Asignar" de Guardias', async () => {
      await service.contratarCandidato(1, 'cand-1', 2);

      expect(driveFilesCreate).not.toHaveBeenCalledWith(
        expect.objectContaining({
          requestBody: expect.objectContaining({ name: 'Sin Asignar' }),
        }),
      );
    });

    it('deja la cédula escrita en candidato.json, ya que el nombre de la carpeta la pierde', async () => {
      await service.contratarCandidato(1, 'cand-1', 2);

      expect(driveFilesCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          requestBody: expect.objectContaining({ name: 'candidato.json' }),
          media: expect.objectContaining({
            body: expect.stringContaining('"cedula": "0923456789"'),
          }),
        }),
      );
    });

    it('bloquea sin mover nada si no hay carpeta de Personal Administrativo configurada', async () => {
      prisma.folderConfig.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.type === 'PERSONAL_ADMIN' ? null : { driveFolderId: 'root-1' },
        ),
      );

      await expect(service.contratarCandidato(1, 'cand-1', 2)).rejects.toThrow(
        /Personal Administrativo/i,
      );
      expect(driveFilesUpdate).not.toHaveBeenCalled();
      expect(driveFilesCreate).not.toHaveBeenCalled();
    });

    it('bloquea si ya existe un administrativo con ese nombre (compara sin tildes ni mayúsculas)', async () => {
      prisma.employeeDriveFolder.findMany.mockResolvedValue([
        { employeeName: 'MARÍA LOPEZ', folderType: 'PERSONAL_ADMIN' },
      ]);

      await expect(service.contratarCandidato(1, 'cand-1', 2)).rejects.toThrow(
        /ya existe un empleado administrativo/i,
      );
      expect(driveFilesUpdate).not.toHaveBeenCalled();
    });

    it('no aplica el chequeo de cédula duplicada de Guardias', async () => {
      // Esa cédula ya existe como guardia, pero contratar a un administrativo
      // no debe bloquearse por eso: son bucket e identidad distintos.
      prisma.employeeDriveFolder.findFirst.mockResolvedValue({
        cedula: '0923456789',
        employeeName: 'Maria Lopez',
      });

      await expect(service.contratarCandidato(1, 'cand-1', 2)).resolves.toEqual(
        expect.objectContaining({ carpetaDestino: 'Personal Administrativo' }),
      );
    });
  });
});

describe('DriveService.contratarCandidato — traspaso de campos personalizados', () => {
  let service: DriveService;
  let prisma: {
    employeeDriveFolder: { findFirst: jest.Mock; findMany: jest.Mock; upsert: jest.Mock };
    folderConfig: { findFirst: jest.Mock };
    jobPosition: { findFirst: jest.Mock };
    guardiaFichaPersonal: { findUnique: jest.Mock; upsert: jest.Mock };
  };
  let personalFieldDefinitionService: { findAll: jest.Mock };
  let driveFilesUpdate: jest.Mock;
  let driveFilesCreate: jest.Mock;
  let movimientoPersonalService: Record<string, jest.Mock>;

  beforeEach(() => {
    movimientoPersonalService = {
      crearEntrada: jest.fn().mockResolvedValue({}),
      isActivo: jest.fn().mockResolvedValue(true),
    };
    personalFieldDefinitionService = {
      findAll: jest.fn().mockResolvedValue([
        { id: 1, key: 'altura', label: 'Altura', required: false },
        { id: 2, key: 'talla_camisa', label: 'Talla de camisa', required: false },
      ]),
    };
    prisma = {
      employeeDriveFolder: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
      },
      folderConfig: {
        findFirst: jest.fn().mockResolvedValue({ driveFolderId: 'root-1' }),
      },
      jobPosition: {
        findFirst: jest.fn().mockResolvedValue({
          id: 7,
          puesto: 'Guardia de Seguridad',
          driveFolderId: 'puesto-1',
          tipoContratacion: 'GUARDIA',
        }),
      },
      guardiaFichaPersonal: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      movimientoPersonalService as unknown as MovimientoPersonalService,
      personalFieldDefinitionService as unknown as PersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );

    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        get: jest.fn().mockImplementation(({ fileId }) => {
          if (fileId === 'cand-1')
            return Promise.resolve({
              data: {
                id: 'cand-1',
                name: 'Maria Lopez - 0923456789',
                parents: ['puesto-1'],
              },
            });
          throw new Error(`unexpected fileId ${fileId}`);
        }),
        update: (driveFilesUpdate = jest.fn().mockResolvedValue({})),
        create: (driveFilesCreate = jest
          .fn()
          .mockResolvedValue({ data: { id: 'sa-new' } })),
      },
    });
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([]);
    (service as any).listSubFolders = jest.fn().mockResolvedValue([]);
  });

  it('rellena los campos requeridos vacíos con lo que el candidato llenó en el formulario', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'json-1', name: 'candidato.json' },
    ]);
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        get: jest.fn().mockImplementation(({ fileId, alt }) => {
          if (fileId === 'cand-1')
            return Promise.resolve({
              data: {
                id: 'cand-1',
                name: 'Maria Lopez - 0923456789',
                parents: ['puesto-1'],
              },
            });
          if (fileId === 'json-1' && alt === 'media')
            return Promise.resolve({
              data: JSON.stringify({
                datosFormulario: { Altura: '1.75', 'Talla de camisa': 'M' },
              }),
            });
          throw new Error(`unexpected fileId ${fileId}`);
        }),
        update: driveFilesUpdate,
        create: driveFilesCreate,
      },
    });

    await service.contratarCandidato(1, 'cand-1', 2);

    // Además de rellenar los campos que ya matchean (altura, talla_camisa),
    // se guarda el datosFormulario completo bajo POSTULACION_STASH_KEY para
    // rescatar campos configurados DESPUÉS de contratar (ver resolverCamposConPostulacion).
    const camposEsperados = {
      altura: '1.75',
      talla_camisa: 'M',
      __postulacion: { Altura: '1.75', 'Talla de camisa': 'M' },
    };
    expect(prisma.guardiaFichaPersonal.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          camposPersonalizados: camposEsperados,
        }),
        update: expect.objectContaining({
          camposPersonalizados: camposEsperados,
        }),
      }),
    );
  });

  it('nunca pisa un valor ya cargado a mano en la ficha, solo rellena lo que está vacío', async () => {
    prisma.guardiaFichaPersonal.findUnique.mockResolvedValue({
      camposPersonalizados: { altura: '1.80' },
    });
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'json-1', name: 'candidato.json' },
    ]);
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        get: jest.fn().mockImplementation(({ fileId, alt }) => {
          if (fileId === 'cand-1')
            return Promise.resolve({
              data: {
                id: 'cand-1',
                name: 'Maria Lopez - 0923456789',
                parents: ['puesto-1'],
              },
            });
          if (fileId === 'json-1' && alt === 'media')
            return Promise.resolve({
              data: JSON.stringify({
                datosFormulario: { Altura: '1.75', 'Talla de camisa': 'M' },
              }),
            });
          throw new Error(`unexpected fileId ${fileId}`);
        }),
        update: driveFilesUpdate,
        create: driveFilesCreate,
      },
    });

    await service.contratarCandidato(1, 'cand-1', 2);

    expect(prisma.guardiaFichaPersonal.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          // altura ya tenía valor ('1.80') y no se pisa; talla_camisa estaba
          // vacía y sí se rellena con lo que trae el formulario. El stash de
          // postulación se guarda igual, para rescatar campos configurados
          // después de contratar.
          camposPersonalizados: {
            altura: '1.80',
            talla_camisa: 'M',
            __postulacion: { Altura: '1.75', 'Talla de camisa': 'M' },
          },
        }),
      }),
    );
  });

  it('un fallo al traspasar campos nunca impide que la contratación se complete', async () => {
    prisma.guardiaFichaPersonal.findUnique.mockRejectedValue(
      new Error('DB caída'),
    );

    await expect(
      service.contratarCandidato(1, 'cand-1', 2),
    ).resolves.toEqual(expect.objectContaining({ cedula: '0923456789' }));
  });
});

describe('DriveService.syncPersonalAdminFolder', () => {
  let service: DriveService;
  let prisma: {
    folderConfig: { findFirst: jest.Mock };
    employeeDriveFolder: { upsert: jest.Mock; findFirst: jest.Mock };
    employeeDocument: { upsert: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      folderConfig: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ driveFolderId: 'root-admin-1' }),
      },
      employeeDriveFolder: {
        upsert: jest.fn().mockResolvedValue({}),
        // Ancla de identidad por folderId: null = carpeta que el sync ve por
        // primera vez.
        findFirst: jest.fn().mockResolvedValue(null),
      },
      employeeDocument: { upsert: jest.fn().mockResolvedValue({}) },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
    (service as any).listSubFolders = jest
      .fn()
      .mockResolvedValue([
        { id: 'emp-1', name: 'Juan Perez - 0912345678 - Contador' },
      ]);
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: {
        create: jest.fn().mockResolvedValue({ data: { id: 'ficha-1' } }),
        update: jest.fn().mockResolvedValue({}),
      },
    });
  });

  // Sin el formato "Apellidos Nombres" y sin cédula no hay persona que
  // registrar: se avisa y se salta. No se renombra nada en Drive.
  it('reporta y salta la carpeta cuando el nombre no es Apellidos Nombres', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockResolvedValue([{ id: 'emp-1', name: 'Juan Perez - Contador' }]);
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([]);

    const result = await service.syncPersonalAdminFolder(1, 1);

    expect(result.errors[0]).toMatch(/Apellidos Nombres/);
    expect(prisma.employeeDriveFolder.upsert).not.toHaveBeenCalled();
  });

  // Carpeta nueva con el nombre bien puesto, todavía sin cédula: entra a la
  // lista solo con el nombre y NO se escribe nada en la carpeta de Drive.
  it('no escribe nada en Drive cuando la carpeta nueva ya es Apellidos Nombres', async () => {
    const create = jest.fn().mockResolvedValue({ data: { id: 'ficha-nueva' } });
    const update = jest.fn().mockResolvedValue({});
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: { create, update },
    });
    (service as any).listSubFolders = jest
      .fn()
      .mockResolvedValue([{ id: 'emp-nueva', name: 'PEREZ GOMEZ JUAN' }]);
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([]);

    const result = await service.syncPersonalAdminFolder(1, 1);

    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: 'ID-emp-nueva' } },
        create: expect.objectContaining({ employeeName: 'PEREZ GOMEZ JUAN' }),
      }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(result.errors).toEqual([]);
    expect(result.foldersCount).toBe(1);
  });

  // El formato nuevo no lleva cedula en el nombre: se lee de la postulación del
  // contratado y la carpeta sincroniza normalmente, sin advertencia.
  it('acepta "Apellidos Nombres" leyendo la cedula de la postulación', async () => {
    (service as any).listSubFolders = jest
      .fn()
      .mockResolvedValue([{ id: 'emp-1', name: 'Perez Gomez Juan' }]);
    (service as any).listFilesInFolder = jest
      .fn()
      .mockResolvedValue([{ id: 'post-1', name: 'candidato.json' }]);
    (service as any).leerCedulaDePostulacionEnCarpeta = jest
      .fn()
      .mockResolvedValue('0912345678');

    const result = await service.syncPersonalAdminFolder(1, 1);

    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: '0912345678' } },
      }),
    );
    expect(result.errors).toEqual([]);
  });

  // Formato viejo: se sincroniza IGUAL (no se renombra nada en Drive), solo
  // se avisa para que RRHH lo corrija cuando quiera.
  it('sincroniza el formato viejo pero avisa que no sigue "Apellidos Nombres"', async () => {
    // Carpeta "Juan Perez - 0912345678 - Contador" (la del beforeEach): la
    // cedula sale del propio nombre, no hace falta leer ningun JSON.
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([]);

    const result = await service.syncPersonalAdminFolder(1, 1);

    expect(prisma.employeeDriveFolder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_cedula: { companyId: 1, cedula: '0912345678' } },
      }),
    );
    expect(result.errors.join(' ')).toMatch(/Apellidos Nombres/);
  });

  it('excluye candidato.json y las trazas de análisis con IA de EmployeeDocument (antes no excluía nada)', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'doc-1', name: 'Cedula.pdf', mimeType: 'application/pdf' },
      { id: 'cj-1', name: 'candidato.json', mimeType: 'application/json' },
      { id: 'ia-1', name: 'analisis-ia.json', mimeType: 'application/json' },
      {
        id: 'iap-1',
        name: 'analisis-ia-pendiente.json',
        mimeType: 'application/json',
      },
    ]);

    const result = await service.syncPersonalAdminFolder(1, 1);

    expect(prisma.employeeDocument.upsert).toHaveBeenCalledTimes(1);
    expect(result.documentsCount).toBe(1);
  });

  it('sigue creando EmployeeDocument para archivos reales', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'doc-1', name: 'Cedula.pdf', mimeType: 'application/pdf' },
      { id: 'doc-2', name: 'Hoja de vida.pdf', mimeType: 'application/pdf' },
    ]);

    const result = await service.syncPersonalAdminFolder(1, 1);

    expect(prisma.employeeDocument.upsert).toHaveBeenCalledTimes(2);
    expect(result.documentsCount).toBe(2);
  });
});

describe('DriveService carpetas de Drive fijas en código', () => {
  let service: DriveService;
  let prisma: {
    folderConfig: { findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      folderConfig: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
  });

  it('getConfig de Reclutamiento ignora la BD y usa el ID quemado', async () => {
    const config = await service.getConfig(1, 'RECLUTAMIENTO');
    expect(prisma.folderConfig.findFirst).not.toHaveBeenCalled();
    expect(config).toMatchObject({
      type: 'RECLUTAMIENTO',
      driveFolderId: '1VM4Ypbbs0xOBvt-TSLQqQuSrTEUp_Bru',
      hardcoded: true,
    });
    expect(config?.driveFolderLink).toContain('1VM4Ypbbs0xOBvt-TSLQqQuSrTEUp_Bru');
  });

  it('saveConfig rechaza Reclutamiento, Capacitaciones y Contratos de ventas', async () => {
    await expect(
      service.saveConfig(1, 'cualquier-id', 'RECLUTAMIENTO'),
    ).rejects.toThrow(/fijada en el código/i);
    await expect(
      service.saveConfig(1, 'cualquier-id', 'CAPACITACIONES'),
    ).rejects.toThrow(/fijada en el código/i);
    await expect(
      service.saveConfig(1, 'cualquier-id', 'VENTAS_CONTRATOS'),
    ).rejects.toThrow(/fijada en el código/i);
    expect(prisma.folderConfig.create).not.toHaveBeenCalled();
    expect(prisma.folderConfig.update).not.toHaveBeenCalled();
  });

  it('getConfig de Guardias sigue leyendo FolderConfig', async () => {
    prisma.folderConfig.findFirst.mockResolvedValue({
      driveFolderId: 'guardias-root',
      type: 'CUMPLIMIENTO',
    });
    const config = await service.getConfig(1, 'CUMPLIMIENTO');
    expect(prisma.folderConfig.findFirst).toHaveBeenCalledWith({
      where: { companyId: 1, type: 'CUMPLIMIENTO' },
    });
    expect(config).toMatchObject({ driveFolderId: 'guardias-root' });
  });
});

// Bug reportado por QA: aprobar los documentos obligatorios de un candidato
// sube la completitud a 100%, pero una resincronización posterior ("recargar"
// en la jerga de QA es el botón "Sincronizar", el ícono de refresh) la vuelve
// a 0% aunque el servidor sí conservó las aprobaciones — la cédula se computa
// igual en ambos lados, pero cuando un candidato tiene dos archivos que
// matchean el mismo casillero con el MISMO puntaje (un duplicado, algo real
// en este módulo — ver el fix de "Archivos Adicionales" para el mismo caso),
// `findMatchingFile` desempata quedándose con el PRIMERO del array que recibe
// — y `listFilesInFolder` nunca ordena esa lista, así que el orden depende de
// lo que la API de Drive decida devolver en cada llamada (no garantizado
// estable). Si Drive devuelve el orden invertido en la resincronización, el
// casillero pasa a apuntar al archivo SIN revisión, y como
// `DocumentReview.driveFileId` sigue apuntando al archivo original, la
// revisión "desaparece" para ese casillero.
describe('DriveService — estabilidad del matching de archivos duplicados', () => {
  let service: DriveService;

  beforeEach(() => {
    service = new DriveService(
      {} as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
  });

  it('reproduce el bug: findMatchingFile elige un archivo distinto para el mismo casillero solo por el orden de la lista', () => {
    // Dos archivos que matchean "Cédula" con el mismo puntaje (mismo prefijo,
    // uno es la resubida/duplicado del otro).
    const archivoOriginal = { id: 'file-original', name: 'Cedula.pdf' };
    const archivoDuplicado = { id: 'file-duplicado', name: 'Cedula (2).pdf' };

    const eligeEnOrdenA = (service as any).findMatchingFile(
      [archivoOriginal, archivoDuplicado],
      'Cédula',
    );
    const eligeEnOrdenB = (service as any).findMatchingFile(
      [archivoDuplicado, archivoOriginal],
      'Cédula',
    );

    // Antes del fix, cada orden "gana" el primero de la lista: esto
    // demuestra que la elección depende del orden y no de cuál archivo se
    // aprobó. Con la lista ordenada de forma determinística (el fix), las
    // dos llamadas deben elegir SIEMPRE el mismo archivo.
    expect(eligeEnOrdenA.id).toBe(eligeEnOrdenB.id);
  });

  it('simula la resincronización: una lista de Drive en distinto orden no debe hacer perder una aprobación ya registrada', () => {
    const archivoOriginal = { id: 'file-original', name: 'Cedula.pdf' };
    const archivoDuplicado = { id: 'file-duplicado', name: 'Cedula (2).pdf' };

    // Primer sync: Drive devuelve [original, duplicado]. RRHH aprueba el
    // archivo que el casillero resolvió en ESE momento.
    const primeraResolucion = (service as any).resolverArchivoDeRequisito(
      'Cédula',
      [archivoOriginal, archivoDuplicado],
      [],
    );
    const reviews = new Map<string, string>([
      [primeraResolucion.file.id, 'APROBADO'],
    ]);

    // Resincronización: Drive devuelve la MISMA carpeta pero en orden
    // inverso (no hay garantía de orden estable en la API sin `orderBy`).
    const segundaResolucion = (service as any).resolverArchivoDeRequisito(
      'Cédula',
      [archivoDuplicado, archivoOriginal],
      [],
    );

    const resumen = resumirExpediente(
      [
        {
          nombre: 'Cédula',
          obligatorio: true,
          driveFileId: segundaResolucion.file.id,
        },
      ],
      reviews,
    );

    // Con el fix, el casillero sigue resolviendo al MISMO archivo
    // (file-original) sin importar el orden que Drive haya devuelto, así
    // que la aprobación se sigue viendo.
    expect(segundaResolucion.file.id).toBe(primeraResolucion.file.id);
    expect(resumen.completitudPercent).toBe(100);
  });
});

// Reproduce el bug real reportado: Celular/Email (o CUALQUIER campo que RRHH
// defina en camposRequeridos, no solo los de por defecto) se veían "Falta" en
// el expediente aunque candidato.json los tuviera bien guardados. La causa no
// era nada específico de esos dos campos: era que la carpeta del postulante
// también tiene analisis-ia.json / analisis-ia-pendiente.json (los deja
// "Analizar con IA"), y un `files.find(f => f.name.endsWith('.json'))` sin
// filtrar podía agarrar cualquiera de esos en vez de candidato.json —
// dependiendo del orden en que Drive los liste, que no está garantizado. El
// fix (encontrarCandidatoJsonFile) es agnóstico al nombre del campo: por eso
// estos tests usan un campo inventado ("Talla de Uniforme") que RRHH no tenía
// configurado antes, para demostrar que no hace falta ningún caso especial
// por campo — cualquier dato que se guarde en datosFormulario queda a salvo.
describe('DriveService — encontrarCandidatoJsonFile no se deja confundir por analisis-ia.json', () => {
  let service: DriveService;

  beforeEach(() => {
    service = new DriveService(
      {} as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
  });

  it('elige candidato.json sin importar en qué orden Drive devuelva los .json de la carpeta', () => {
    const candidatoJson = { id: 'cj-1', name: 'candidato.json' };
    const analisisIaJson = { id: 'ia-1', name: 'analisis-ia.json' };
    const pendienteJson = { id: 'ia-2', name: 'analisis-ia-pendiente.json' };

    const ordenA = (service as any).encontrarCandidatoJsonFile([
      analisisIaJson,
      pendienteJson,
      candidatoJson,
    ]);
    const ordenB = (service as any).encontrarCandidatoJsonFile([
      candidatoJson,
      analisisIaJson,
      pendienteJson,
    ]);
    const ordenC = (service as any).encontrarCandidatoJsonFile([
      pendienteJson,
      candidatoJson,
      analisisIaJson,
    ]);

    expect(ordenA?.id).toBe('cj-1');
    expect(ordenB?.id).toBe('cj-1');
    expect(ordenC?.id).toBe('cj-1');
  });
});

// El reporte original era sobre la LECTURA/visualización (el expediente
// mostraba "Falta" en Celular/Email aunque candidato.json los tuviera bien
// guardados), no sobre el guardado — así que además de saveCandidatoDatos
// (arriba) hace falta probar el mismo camino que arma la lista que ve RRHH:
// syncReclutamientoCandidates. Aquí también se usa un campo inventado ("Talla
// de Uniforme") para demostrar que no depende de qué campo sea.
describe('DriveService.syncReclutamientoCandidates — lee candidato.json aunque haya analisis-ia.json en la carpeta', () => {
  let service: DriveService;
  let prisma: {
    folderConfig: { findFirst: jest.Mock };
    jobPosition: { findMany: jest.Mock };
  };
  let driveFilesGet: jest.Mock;

  beforeEach(() => {
    prisma = {
      folderConfig: {
        findFirst: jest.fn().mockResolvedValue({ driveFolderId: 'rec-root' }),
      },
      jobPosition: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 7,
            puesto: 'Guardia de Seguridad',
            camposRequeridos: [
              { nombre: 'Talla de Uniforme', tipo: 'TEXTO', obligatorio: true },
            ],
            archivosRequeridos: [],
            tipoContratacion: 'GUARDIA',
          },
        ]),
      },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );

    (service as any).getReclutamientoFolderId = jest
      .fn()
      .mockResolvedValue('rec-root');
    (service as any).listSubFolders = jest
      .fn()
      .mockImplementation((parentId: string) => {
        if (parentId === 'rec-root')
          return Promise.resolve([{ id: 'puesto-1', name: 'Guardia de Seguridad' }]);
        if (parentId === 'puesto-1')
          return Promise.resolve([
            { id: 'cand-1', name: 'Barzola Rodriguez Leidy Joselyn' },
          ]);
        return Promise.resolve([]);
      });

    driveFilesGet = jest.fn().mockImplementation(({ fileId, alt }: { fileId: string; alt?: string }) => {
      if (fileId === 'cj-1' && alt === 'media')
        return Promise.resolve({
          data: JSON.stringify({
            datosFormulario: {
              Apellidos: 'Barzola Rodríguez',
              Nombres: 'Leidy Joselyn',
              Cédula: '0999999991',
              Celular: '0979459793',
              Email: 'leidybarzola2004@gmail.com',
              'Talla de Uniforme': 'M',
            },
          }),
        });
      throw new Error(`unexpected fileId ${fileId} alt=${alt}`);
    });
    (service as any).getDriveClient = jest
      .fn()
      .mockReturnValue({ files: { get: driveFilesGet } });
  });

  it('devuelve el campo inventado y Celular/Email cuando candidato.json aparece DESPUÉS de analisis-ia.json en el listado', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'ia-1', name: 'analisis-ia.json', mimeType: 'application/json' },
      { id: 'cj-1', name: 'candidato.json', mimeType: 'application/json' },
    ]);

    const result = await service.syncReclutamientoCandidates(1);

    expect(result.candidatos).toHaveLength(1);
    const candidato = result.candidatos[0] as any;
    // Nunca se leyó analisis-ia.json como si fuera el candidato.json real.
    expect(driveFilesGet).not.toHaveBeenCalledWith(
      expect.objectContaining({ fileId: 'ia-1' }),
      expect.anything(),
    );
    expect(candidato.telefono).toBe('0979459793');
    expect(candidato.email).toBe('leidybarzola2004@gmail.com');
    expect(candidato.datosFormulario['Talla de Uniforme']).toBe('M');
  });

  it('da el mismo resultado si analisis-ia.json aparece ANTES de candidato.json en el listado', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'cj-1', name: 'candidato.json', mimeType: 'application/json' },
      { id: 'ia-1', name: 'analisis-ia.json', mimeType: 'application/json' },
    ]);

    const result = await service.syncReclutamientoCandidates(1);

    const candidato = result.candidatos[0] as any;
    expect(candidato.telefono).toBe('0979459793');
    expect(candidato.email).toBe('leidybarzola2004@gmail.com');
    expect(candidato.datosFormulario['Talla de Uniforme']).toBe('M');
  });
});

describe('DriveService.saveCandidatoDatos', () => {
  let service: DriveService;
  let prisma: {
    jobPosition: { findFirst: jest.Mock };
    employeeDriveFolder: { findFirst: jest.Mock };
  };
  let driveFilesGet: jest.Mock;
  let driveFilesUpdate: jest.Mock;
  let driveFilesCreate: jest.Mock;

  beforeEach(() => {
    prisma = {
      jobPosition: { findFirst: jest.fn().mockResolvedValue(null) },
      employeeDriveFolder: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );

    driveFilesGet = jest.fn().mockImplementation(({ fileId, alt }: { fileId: string; alt?: string }) => {
      if (fileId === 'folder-1' && !alt)
        return Promise.resolve({ data: { parents: [] } });
      if (fileId === 'cj-1' && alt === 'media')
        return Promise.resolve({
          data: JSON.stringify({
            datosFormulario: {
              Apellidos: 'Barzola Rodríguez',
              Nombres: 'Leidy Joselyn',
              Cédula: '0999999991',
              Celular: '0979459793',
              Email: 'leidybarzola2004@gmail.com',
            },
          }),
        });
      throw new Error(`unexpected fileId ${fileId} alt=${alt}`);
    });
    driveFilesUpdate = jest.fn().mockResolvedValue({});
    driveFilesCreate = jest.fn().mockResolvedValue({ data: { id: 'new-json' } });
    (service as any).getDriveClient = jest.fn().mockReturnValue({
      files: { get: driveFilesGet, update: driveFilesUpdate, create: driveFilesCreate },
    });
  });

  it('guarda un campo inventado por RRHH ("Talla de Uniforme") en candidato.json, no en analisis-ia.json, aunque este último venga primero en el listado', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'ia-1', name: 'analisis-ia.json' },
      { id: 'cj-1', name: 'candidato.json' },
    ]);

    const result = await service.saveCandidatoDatos(
      'folder-1',
      { 'Talla de Uniforme': 'M' },
      1,
    );

    // Se escribió sobre candidato.json (cj-1), nunca sobre analisis-ia.json.
    expect(driveFilesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ fileId: 'cj-1' }),
    );
    expect(driveFilesCreate).not.toHaveBeenCalled();

    // El campo nuevo se agregó SIN perder lo que ya había — ni Celular ni
    // Email (los del bug original) ni el resto.
    expect(result.datosFormulario).toEqual(
      expect.objectContaining({
        Apellidos: 'Barzola Rodríguez',
        Nombres: 'Leidy Joselyn',
        Cédula: '0999999991',
        Celular: '0979459793',
        Email: 'leidybarzola2004@gmail.com',
        'Talla de Uniforme': 'M',
      }),
    );
  });

  it('da el mismo resultado si analisis-ia.json aparece DESPUÉS de candidato.json en el listado', async () => {
    (service as any).listFilesInFolder = jest.fn().mockResolvedValue([
      { id: 'cj-1', name: 'candidato.json' },
      { id: 'ia-1', name: 'analisis-ia.json' },
    ]);

    const result = await service.saveCandidatoDatos(
      'folder-1',
      { 'Talla de Uniforme': 'M' },
      1,
    );

    expect(driveFilesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ fileId: 'cj-1' }),
    );
    expect(result.datosFormulario['Talla de Uniforme']).toBe('M');
    expect(result.datosFormulario['Celular']).toBe('0979459793');
  });
});

describe('DriveService.duplicateJobPosition', () => {
  let service: DriveService;
  let prisma: {
    jobPosition: { findFirst: jest.Mock; create: jest.Mock };
  };

  const source = {
    id: 1,
    companyId: 1,
    puesto: 'Guardia de Seguridad',
    descripcion: 'Custodia de valores',
    camposRequeridos: [{ nombre: 'Cédula', tipo: 'TEXTO', obligatorio: true }],
    archivosRequeridos: [
      { nombre: 'Cédula', extensiones: ['pdf'], obligatorio: true },
    ],
    estado: 'ABIERTA',
    tipoContratacion: 'GUARDIA',
    driveFolderId: 'folder-original',
    driveFileId: 'file-original',
    createdAt: new Date('2026-09-01'),
  };

  beforeEach(() => {
    prisma = {
      jobPosition: {
        // Primer findFirst: busca la vacante origen. Los siguientes (dentro
        // de nombrePuestoDuplicadoUnico) verifican si el nombre candidato ya
        // existe — por defecto ninguno existe, cada test lo sobreescribe.
        findFirst: jest.fn(),
        create: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: 99,
            createdAt: new Date('2026-09-29'),
            driveFolderId: null,
            driveFileId: null,
            ...data,
          }),
        ),
      },
    };
    service = new DriveService(
      prisma as unknown as PrismaService,
      noopMovimientoPersonalService,
      noopPersonalFieldDefinitionService,
      noopAdministrativeStaffFichaService,
      noopGuardiaFichaPersonalService,
    );
    // duplicateJobPosition delega en createJobPosition, que intenta hablar
    // con Drive de verdad — se mockea para que ese intento falle rápido y
    // sin ruido (el warning resultante no es lo que estos tests verifican).
    (service as any).getDriveClient = jest.fn().mockImplementation(() => {
      throw new Error('Drive no configurado en el test');
    });
  });

  it('copia descripcion/camposRequeridos/archivosRequeridos/estado/tipoContratacion de la vacante origen', async () => {
    prisma.jobPosition.findFirst
      .mockResolvedValueOnce(source) // busca la vacante origen
      .mockResolvedValueOnce(null); // "Guardia de Seguridad (copia)" está libre

    await service.duplicateJobPosition(1, 1);

    expect(prisma.jobPosition.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        descripcion: 'Custodia de valores',
        camposRequeridos: [
          { nombre: 'Cédula', tipo: 'TEXTO', obligatorio: true },
        ],
        archivosRequeridos: [
          { nombre: 'Cédula', extensiones: ['pdf'], obligatorio: true },
        ],
        estado: 'ABIERTA',
        tipoContratacion: 'GUARDIA',
      }),
    });
  });

  it('el nombre del duplicado nunca es idéntico al de la vacante origen', async () => {
    prisma.jobPosition.findFirst
      .mockResolvedValueOnce(source)
      .mockResolvedValueOnce(null);

    const result = await service.duplicateJobPosition(1, 1);

    expect(result.puesto).not.toBe(source.puesto);
    expect(result.puesto).toBe('Guardia de Seguridad (copia)');
  });

  it('si "(copia)" ya está tomado, prueba con "(copia 2)", "(copia 3)"... hasta encontrar uno libre', async () => {
    prisma.jobPosition.findFirst
      .mockResolvedValueOnce(source) // vacante origen
      .mockResolvedValueOnce({ id: 2 }) // "(copia)" ya existe
      .mockResolvedValueOnce({ id: 3 }) // "(copia 2)" ya existe
      .mockResolvedValueOnce(null); // "(copia 3)" libre

    const result = await service.duplicateJobPosition(1, 1);

    expect(result.puesto).toBe('Guardia de Seguridad (copia 3)');
    expect(prisma.jobPosition.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        puesto: 'Guardia de Seguridad (copia 3)',
      }),
    });
  });

  it('nunca copia driveFileId/driveFolderId de la vacante origen al llamado interno de creación', async () => {
    prisma.jobPosition.findFirst
      .mockResolvedValueOnce(source)
      .mockResolvedValueOnce(null);

    await service.duplicateJobPosition(1, 1);

    const dataPasada = prisma.jobPosition.create.mock.calls[0][0].data;
    expect(dataPasada.driveFileId).toBeUndefined();
    expect(dataPasada.driveFolderId).toBeUndefined();
  });

  it('rechaza una vacante que no pertenece a la empresa del usuario, sin crear nada', async () => {
    prisma.jobPosition.findFirst.mockResolvedValueOnce(null); // no matchea id+companyId

    await expect(service.duplicateJobPosition(1, 2)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.jobPosition.create).not.toHaveBeenCalled();
  });
});
