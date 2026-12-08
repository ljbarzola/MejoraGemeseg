import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ContractService } from './contract.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { DriveService } from './drive.service';
import * as docxMerge from '../../../common/docx-templating/docx-merge.util';
import * as documentoWord from '../../../common/docx-templating/documento-word.util';

jest.mock('fs');
jest.mock('../../../common/docx-templating/docx-merge.util');
jest.mock('../../../common/docx-templating/documento-word.util');

function makeTemplate(overrides: Partial<any> = {}) {
  return {
    id: 1,
    companyId: 1,
    name: 'Contrato a Término Indefinido',
    type: 'TERMINO_INDEFINIDO',
    docxPath: 'C:/uploads/hr-templates/1.docx',
    fields: [],
    ...overrides,
  };
}

/**
 * Tabla ContractDataDefinition en memoria, con la unique (companyId, key) de verdad: así se prueban el
 * bootstrap, las carreras y los filtros por empresa sin adivinar qué devuelve cada llamada.
 */
function makeDefsStore() {
  const filas: any[] = [];
  let siguiente = 1;
  const coincide = (f: any, where: any = {}) =>
    Object.entries(where).every(([k, v]) => f[k] === v);
  const ordenar = (arr: any[], orderBy: any) => {
    const lista = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
    return [...arr].sort((a, b) => {
      for (const o of lista) {
        const [campo, dir] = Object.entries(o)[0] as [string, string];
        if (a[campo] !== b[campo]) return (a[campo] - b[campo]) * (dir === 'desc' ? -1 : 1);
      }
      return 0;
    });
  };
  const delegate = {
    findMany: jest.fn(async (args: any = {}) => ordenar(filas.filter((f) => coincide(f, args.where)), args.orderBy)),
    findFirst: jest.fn(async (args: any = {}) => ordenar(filas.filter((f) => coincide(f, args.where)), args.orderBy)[0] ?? null),
    findUnique: jest.fn(async ({ where }: any) => {
      const { companyId, key } = where.companyId_key;
      return filas.find((f) => f.companyId === companyId && f.key === key) ?? null;
    }),
    create: jest.fn(async ({ data }: any) => {
      if (filas.some((f) => f.companyId === data.companyId && f.key === data.key)) {
        throw new Error('Unique constraint failed on (companyId, key)');
      }
      const fila = { id: siguiente++, sistemaCode: null, activo: true, order: 0, valorHabitual: null, ...data };
      filas.push(fila);
      return { ...fila };
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const fila = filas.find((f) => f.id === where.id);
      Object.assign(fila, data);
      return { ...fila };
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const afectadas = filas.filter((f) => coincide(f, where));
      afectadas.forEach((f) => Object.assign(f, data));
      return { count: afectadas.length };
    }),
    delete: jest.fn(async ({ where }: any) => {
      const i = filas.findIndex((f) => f.id === where.id);
      return filas.splice(i, 1)[0];
    }),
  };
  return { filas, delegate };
}

describe('ContractService', () => {
  let service: ContractService;
  let defsStore: ReturnType<typeof makeDefsStore>;
  let driveService: {
    uploadFile: jest.Mock;
    downloadFileBuffer: jest.Mock;
    deleteFileById: jest.Mock;
  };
  let prisma: {
    contractTemplate: {
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
      findMany: jest.Mock;
    };
    contractField: { deleteMany: jest.Mock; create: jest.Mock };
    contract: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
      count: jest.Mock;
    };
    guardiaFichaPersonal: { findUnique: jest.Mock };
    personalFieldDefinition: { findMany: jest.Mock };
    contractDataDefinition: Record<string, jest.Mock>;
    $executeRaw: jest.Mock;
    asignacionGuardia: { findFirst: jest.Mock };
    company: { findUnique: jest.Mock };
    employeeDriveFolder: { findFirst: jest.Mock };
    storedFile: {
      upsert: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      deleteMany: jest.Mock;
    };
  };
  const existsSyncMock = fs.existsSync as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();

    // The constructor checks the uploads/hr-templates and uploads/hr-contracts
    // dirs on every instantiation.
    existsSyncMock.mockReturnValue(true);
    // Detector de formato falso: lo que empieza por "PK" cuenta como .docx.
    (documentoWord.detectarFormatoDocumento as jest.Mock).mockImplementation(
      async (b: Buffer) => (b[0] === 0x50 && b[1] === 0x4b ? 'docx' : null),
    );
    (fs.mkdirSync as jest.Mock).mockReturnValue(undefined);
    (fs.readFileSync as jest.Mock).mockReturnValue(Buffer.from('fake-docx'));
    (fs.writeFileSync as jest.Mock).mockReturnValue(undefined);
    (fs.unlinkSync as jest.Mock).mockReturnValue(undefined);

    defsStore = makeDefsStore();
    prisma = {
      contractTemplate: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      contractField: { deleteMany: jest.fn(), create: jest.fn() },
      contract: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
      },
      guardiaFichaPersonal: { findUnique: jest.fn() },
      personalFieldDefinition: { findMany: jest.fn().mockResolvedValue([]) },
      contractDataDefinition: defsStore.delegate,
      $executeRaw: jest.fn().mockResolvedValue(0),
      asignacionGuardia: { findFirst: jest.fn() },
      company: { findUnique: jest.fn() },
      employeeDriveFolder: { findFirst: jest.fn() },
      // La plantilla .docx vive en StoredFile (el disco de Cloud Run se borra).
      storedFile: {
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    // DriveService solo se usa para subir/bajar la copia del PDF en Drive;
    // acá se anula para que los tests no toquen la red.
    driveService = {
      uploadFile: jest.fn().mockResolvedValue({ id: 'drive-1', url: 'https://drive.google.com/file/d/drive-1/view' }),
      downloadFileBuffer: jest.fn(),
      deleteFileById: jest.fn().mockResolvedValue(undefined),
    };
    service = new ContractService(
      prisma as unknown as PrismaService,
      driveService as unknown as DriveService,
    );
  });

  describe('deleteContract', () => {
    const contrato = {
      id: 7,
      companyId: 1,
      generatedUrl: '/api/personal/contracts/file/0912345678_1700000000.pdf',
      driveFileId: 'drive-1',
    };

    it('throws when the contract belongs to another company', async () => {
      prisma.contract.findFirst.mockResolvedValue(null);

      await expect(service.deleteContract(7, 2)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.contract.findFirst).toHaveBeenCalledWith({
        where: { id: 7, companyId: 2 },
      });
      expect(prisma.contract.delete).not.toHaveBeenCalled();
    });

    it('deletes the Drive copy, the local PDF and the row', async () => {
      prisma.contract.findFirst.mockResolvedValue(contrato);
      prisma.contract.delete.mockResolvedValue(contrato);

      await service.deleteContract(7, 1);

      expect(driveService.deleteFileById).toHaveBeenCalledWith('drive-1');
      expect((fs.rmSync as jest.Mock).mock.calls[0][0]).toContain(
        '0912345678_1700000000.pdf',
      );
      expect(prisma.contract.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    });

    it('still deletes the row when the Drive file no longer exists (404)', async () => {
      prisma.contract.findFirst.mockResolvedValue(contrato);
      driveService.deleteFileById.mockRejectedValue({ code: 404 });

      await service.deleteContract(7, 1);

      expect(prisma.contract.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    });

    it('keeps the row when Drive fails for another reason', async () => {
      prisma.contract.findFirst.mockResolvedValue(contrato);
      driveService.deleteFileById.mockRejectedValue(new Error('boom'));

      await expect(service.deleteContract(7, 1)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(prisma.contract.delete).not.toHaveBeenCalled();
    });

    it('skips Drive for documents that were never uploaded', async () => {
      prisma.contract.findFirst.mockResolvedValue({ ...contrato, driveFileId: null });

      await service.deleteContract(7, 1);

      expect(driveService.deleteFileById).not.toHaveBeenCalled();
      expect(prisma.contract.delete).toHaveBeenCalled();
    });
  });

  describe('deleteTemplate', () => {
    it('throws when the template does not exist for that company', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(null);

      await expect(service.deleteTemplate(1, 1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('blocks deletion when contracts were already generated from it', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate());
      prisma.contract.count.mockResolvedValue(2);

      await expect(service.deleteTemplate(1, 1)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.contractTemplate.delete).not.toHaveBeenCalled();
    });

    it('deletes the docx from disk and the template when unused', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate());
      prisma.contract.count.mockResolvedValue(0);
      prisma.contractTemplate.delete.mockResolvedValue(makeTemplate());

      await service.deleteTemplate(1, 1);

      expect(fs.unlinkSync).toHaveBeenCalledWith(makeTemplate().docxPath);
      expect(prisma.storedFile.deleteMany).toHaveBeenCalledWith({
        where: { key: 'rrhh/templates/1.docx' },
      });
      expect(prisma.contractTemplate.delete).toHaveBeenCalledWith({
        where: { id: 1 },
      });
    });
  });

  describe('uploadDocx', () => {
    const docx = (len = 200) => {
      const b = Buffer.alloc(len, 1);
      b[0] = 0x50;
      b[1] = 0x4b;
      return b;
    };

    it('rejects when no file arrives', async () => {
      await expect(service.uploadDocx(1, 1, undefined)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects a template from another company', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(null);
      await expect(
        service.uploadDocx(1, 1, { buffer: docx() }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a file that is too small or is not a .docx (zip)', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate());
      await expect(
        service.uploadDocx(1, 1, { buffer: docx(10) }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.uploadDocx(1, 1, { buffer: Buffer.alloc(200, 7) }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.storedFile.upsert).not.toHaveBeenCalled();
    });

    it('stores the file in StoredFile, clears the Drive link and drops the previous copy', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ driveUrl: 'https://docs.google.com/document/d/x' }),
      );
      prisma.contractTemplate.update.mockResolvedValue({});

      const res = await service.uploadDocx(1, 1, { buffer: docx() });

      expect(res.success).toBe(true);
      const key = prisma.storedFile.upsert.mock.calls[0][0].where.key as string;
      expect(key).toMatch(/^rrhh\/templates\/\d+\.docx$/);
      const data = prisma.contractTemplate.update.mock.calls[0][0].data;
      expect(data.driveUrl).toBeNull();
      expect(path.basename(data.docxPath)).toMatch(/^\d+\.docx$/);
      expect(prisma.storedFile.deleteMany).toHaveBeenCalledWith({
        where: { key: 'rrhh/templates/1.docx' },
      });
    });
  });

  describe('saveFields', () => {
    it('replaces all existing fields with the submitted ones, in order', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate());
      prisma.contractField.create.mockResolvedValue({});

      await service.saveFields(1, 1, [
        { variableName: 'NOMBRE', label: 'Nombre', systemField: 'NOMBRE' },
        { variableName: 'OTRO', label: 'Otro' },
      ]);

      expect(prisma.contractField.deleteMany).toHaveBeenCalledWith({
        where: { templateId: 1 },
      });
      expect(prisma.contractField.create).toHaveBeenCalledTimes(2);
      expect(prisma.contractField.create).toHaveBeenNthCalledWith(1, {
        data: {
          templateId: 1,
          variableName: 'NOMBRE',
          label: 'Nombre',
          isRequired: true,
          systemField: 'NOMBRE',
          order: 0,
        },
      });
      expect(prisma.contractField.create).toHaveBeenNthCalledWith(2, {
        data: {
          templateId: 1,
          variableName: 'OTRO',
          label: 'Otro',
          isRequired: true,
          systemField: null,
          order: 1,
        },
      });
    });
  });

  describe('getAutofill', () => {
    it('fills fields from the ficha personal', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({
          fields: [
            {
              variableName: 'NOMBRE',
              label: 'Nombre',
              isRequired: true,
              systemField: 'NOMBRE',
            },
            {
              variableName: 'PUESTO',
              label: 'Puesto',
              isRequired: true,
              systemField: 'PUESTO',
            },
            {
              variableName: 'SALARIO',
              label: 'Salario',
              isRequired: false,
              systemField: 'SALARIO',
            },
            {
              variableName: 'OBSERVACIONES',
              label: 'Observaciones',
              isRequired: false,
              systemField: null,
            },
          ],
        }),
      );
      prisma.guardiaFichaPersonal.findUnique.mockResolvedValue({
        puestoFormal: 'Guardia de seguridad',
        salarioAcordado: 500,
        horario: '8 horas, 5 días',
      });
      prisma.asignacionGuardia.findFirst.mockResolvedValue(null);
      prisma.company.findUnique.mockResolvedValue({ name: 'Gemeseg' });

      const result = await service.getAutofill(
        1,
        1,
        '0912345678',
        'Juan Pérez',
      );

      expect(result).toEqual([
        {
          variableName: 'NOMBRE',
          label: 'Nombre',
          isRequired: true,
          systemField: 'NOMBRE',
          grupo: 'PERSONAL',
          value: 'Juan Pérez',
        },
        {
          variableName: 'PUESTO',
          label: 'Puesto',
          isRequired: true,
          systemField: 'PUESTO',
          grupo: 'LABORAL',
          value: 'Guardia de seguridad',
        },
        {
          variableName: 'SALARIO',
          label: 'Salario',
          isRequired: false,
          systemField: 'SALARIO',
          grupo: 'LABORAL',
          value: '500',
        },
        {
          variableName: 'OBSERVACIONES',
          label: 'Observaciones',
          isRequired: false,
          systemField: null,
          grupo: null,
          value: '',
        },
      ]);
    });

    it('leaves the field empty when there is no ficha personal (no secondary source since Candidate was removed)', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({
          fields: [
            {
              variableName: 'PUESTO',
              label: 'Puesto',
              isRequired: true,
              systemField: 'PUESTO',
            },
          ],
        }),
      );
      prisma.guardiaFichaPersonal.findUnique.mockResolvedValue(null);
      prisma.asignacionGuardia.findFirst.mockResolvedValue(null);
      prisma.company.findUnique.mockResolvedValue(null);

      const result = await service.getAutofill(
        1,
        1,
        '0912345678',
        'Juan Pérez',
      );

      expect(result[0].value).toBe('');
    });

    // Regresión: producción reportó PDFs con "ID-M9m4K_pW5o" impreso como
    // cédula (10/9/2026, ficha de MARIA ZAMBRANO) — un id sintético de
    // carpeta de Drive, no una cédula real. El listado de Guardias ya sabe
    // mostrar "Sin cédula" en ese caso (cedulaVisible/esCedulaSintetica);
    // el generador de contratos debe usar el mismo criterio en vez de
    // imprimir el identificador interno tal cual.
    it('shows "Sin cédula" instead of a synthetic ID- identifier for the CEDULA field', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({
          fields: [
            {
              variableName: 'CEDULA',
              label: 'Cédula',
              isRequired: true,
              systemField: 'CEDULA',
            },
          ],
        }),
      );
      prisma.guardiaFichaPersonal.findUnique.mockResolvedValue(null);
      prisma.asignacionGuardia.findFirst.mockResolvedValue(null);
      prisma.company.findUnique.mockResolvedValue(null);

      const result = await service.getAutofill(
        1,
        1,
        'ID-M9m4K_pW5o',
        'Maria Zambrano',
      );

      expect(result[0].value).toBe('Sin cédula');
    });

    // Regresión: un error de Prisma no relacionado (ej. P2022 columna
    // faltante por drift de schema/DB, como pasó en producción con
    // GuardiaFichaPersonal.camposPersonalizados) escapaba sin convertirse en
    // una HttpException y Nest lo mostraba como "Internal server error" sin
    // ningún detalle. Ahora debe salir como BadRequestException con mensaje
    // accionable, y quedar registrado en el log del servidor.
    it('turns an unexpected DB error into a clear BadRequestException instead of leaking a raw 500', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({
          fields: [{ variableName: 'NOMBRE', label: 'Nombre', isRequired: true, systemField: 'NOMBRE' }],
        }),
      );
      prisma.guardiaFichaPersonal.findUnique.mockRejectedValue(
        new Error('The column `GuardiaFichaPersonal.camposPersonalizados` does not exist in the current database.'),
      );

      await expect(
        service.getAutofill(1, 1, '0912345678', 'Maria Zambrano'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('getSystemFields', () => {
    it('devuelve cada dato con su grupo y sin marcar como personalizado', async () => {
      const campos = await service.getSystemFields(1);
      const porCodigo = Object.fromEntries(campos.map((c) => [c.code, c]));

      for (const code of [
        'NOMBRE', 'CEDULA', 'FECHA_NACIMIENTO', 'TELEFONO', 'EMAIL', 'DIRECCION',
        'CONTACTO_EMERGENCIA_NOMBRE', 'CONTACTO_EMERGENCIA_TELEFONO',
      ]) {
        expect(porCodigo[code]).toMatchObject({ grupo: 'PERSONAL', personalizado: false });
      }
      for (const code of ['PUESTO', 'ENTIDAD', 'HORARIO', 'SALARIO']) {
        expect(porCodigo[code]).toMatchObject({ grupo: 'LABORAL', personalizado: false });
      }
      for (const code of [
        'FECHA_INICIO', 'FECHA_LETRAS', 'DIA', 'MES', 'MES_LETRAS', 'ANIO',
        'CIUDAD_FIRMA', 'EMPRESA', 'EMPRESA_RUC', 'EMPRESA_REPRESENTANTE',
      ]) {
        expect(porCodigo[code]).toMatchObject({ grupo: 'CONTRATO', personalizado: false });
      }
      expect(porCodigo.FECHA_INICIO.label).toBe('Fecha de hoy (dd/mm/aaaa)');
      expect(porCodigo.CIUDAD_FIRMA.label).toBe('Ciudad de firma (de la plantilla)');
      expect(campos).toHaveLength(22);
      // Todas las opciones traen exactamente las cuatro claves del contrato de la API.
      for (const c of campos) {
        expect(Object.keys(c).sort()).toEqual(['code', 'grupo', 'label', 'personalizado']);
      }
    });

    it('añade los campos personalizados con la categoría como grupo y salta los de fábrica', async () => {
      prisma.personalFieldDefinition.findMany.mockResolvedValue([
        { key: 'telefono', label: 'Teléfono', type: 'TEXT', category: 'PERSONAL' },
        { key: 'tipo_sangre', label: 'Tipo de sangre', type: 'TEXT', category: 'PERSONAL' },
        { key: 'banco', label: 'Banco', type: 'TEXT', category: 'LABORAL' },
        { key: 'raro', label: 'Raro', type: 'TEXT', category: 'OTRA' },
      ]);

      const personalizados = (await service.getSystemFields(1)).filter((c) => c.personalizado);

      expect(personalizados).toEqual([
        { code: 'CAMPO:tipo_sangre', label: 'Tipo de sangre', grupo: 'PERSONAL', personalizado: true },
        { code: 'CAMPO:banco', label: 'Banco', grupo: 'LABORAL', personalizado: true },
        { code: 'CAMPO:raro', label: 'Raro', grupo: 'PERSONAL', personalizado: true },
      ]);
    });
  });

  describe('createTemplate / updateTemplate con ciudadFirma', () => {
    it('guarda la ciudad recortada al crear y null si viene vacía', async () => {
      prisma.contractTemplate.create.mockResolvedValue({ id: 1 });

      await service.createTemplate(
        { name: 'Contrato', type: 'TIPO', ciudadFirma: '  Guayaquil ' },
        1,
        7,
      );
      await service.createTemplate({ name: 'Contrato', type: 'TIPO', ciudadFirma: '   ' }, 1, 7);
      await service.createTemplate({ name: 'Contrato', type: 'TIPO' }, 1, 7);

      const datos = prisma.contractTemplate.create.mock.calls.map((c) => c[0].data.ciudadFirma);
      expect(datos).toEqual(['Guayaquil', null, null]);
    });

    it('al editar solo toca la ciudad si llega; vacía la deja en null', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate());
      prisma.contractTemplate.update.mockResolvedValue({});

      await service.updateTemplate(1, 1, { ciudadFirma: ' Quito ' });
      await service.updateTemplate(1, 1, { ciudadFirma: '' });
      await service.updateTemplate(1, 1, { name: 'Otro nombre' });

      const datos = prisma.contractTemplate.update.mock.calls.map((c) => c[0].data);
      expect(datos[0]).toEqual({ ciudadFirma: 'Quito' });
      expect(datos[1]).toEqual({ ciudadFirma: null });
      expect(datos[2]).toEqual({ name: 'Otro nombre' });
      expect(datos[2]).not.toHaveProperty('ciudadFirma');
    });
  });

  describe('getAutofill: datos del documento y de la empresa', () => {
    const campo = (systemField: string) => ({
      variableName: systemField,
      label: systemField,
      isRequired: false,
      systemField,
    });
    const codigosContrato = [
      'FECHA_INICIO', 'FECHA_LETRAS', 'DIA', 'MES', 'MES_LETRAS', 'ANIO',
      'CIUDAD_FIRMA', 'EMPRESA', 'EMPRESA_RUC', 'EMPRESA_REPRESENTANTE',
    ];

    afterEach(() => {
      jest.useRealTimers();
    });

    // Solo se congela la fecha: los timers y las promesas siguen siendo reales.
    function congelar(iso: string) {
      jest.useFakeTimers({
        now: new Date(iso),
        doNotFake: [
          'nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout',
          'setInterval', 'clearInterval', 'queueMicrotask',
        ],
      });
    }

    it('llena fecha, ciudad y empresa con el día de Ecuador', async () => {
      // 03:30 UTC del 9/12 = 22:30 del 8/12 en Ecuador: el servidor ya está en "mañana".
      congelar('2026-12-09T03:30:00.000Z');
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ ciudadFirma: 'Guayaquil', fields: codigosContrato.map(campo) }),
      );
      prisma.guardiaFichaPersonal.findUnique.mockResolvedValue(null);
      prisma.asignacionGuardia.findFirst.mockResolvedValue(null);
      prisma.company.findUnique.mockResolvedValue({
        name: 'Gemeseg S.A.',
        ruc: '0991234567001',
        representanteLegal: 'Ana Pérez',
      });

      const result = await service.getAutofill(1, 1, '0912345678', 'Juan Pérez');
      const valores = Object.fromEntries(result.map((r) => [r.systemField, r.value]));

      expect(valores).toEqual({
        FECHA_INICIO: '08/12/2026',
        FECHA_LETRAS: 'ocho de diciembre de dos mil veintiséis',
        DIA: '8',
        MES: '12',
        MES_LETRAS: 'diciembre',
        ANIO: '2026',
        CIUDAD_FIRMA: 'Guayaquil',
        EMPRESA: 'Gemeseg S.A.',
        EMPRESA_RUC: '0991234567001',
        EMPRESA_REPRESENTANTE: 'Ana Pérez',
      });
    });

    it('al cambiar de año usa el día de Ecuador, no el del servidor', async () => {
      // 04:59 UTC del 1/1/2027 = 23:59 del 31/12/2026 en Ecuador.
      congelar('2027-01-01T04:59:00.000Z');
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ fields: ['FECHA_INICIO', 'FECHA_LETRAS', 'ANIO'].map(campo) }),
      );
      prisma.company.findUnique.mockResolvedValue(null);

      const result = await service.getAutofill(1, 1, '', '');

      expect(result.map((r) => r.value)).toEqual([
        '31/12/2026',
        'treinta y uno de diciembre de dos mil veintiséis',
        '2026',
      ]);
    });

    it('deja en blanco ciudad, RUC y representante cuando no están configurados', async () => {
      congelar('2026-12-08T15:00:00.000Z');
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({
          ciudadFirma: null,
          fields: ['CIUDAD_FIRMA', 'EMPRESA_RUC', 'EMPRESA_REPRESENTANTE'].map(campo),
        }),
      );
      prisma.company.findUnique.mockResolvedValue({
        name: 'Gemeseg S.A.',
        ruc: null,
        representanteLegal: null,
      });

      const result = await service.getAutofill(1, 1, '', '');

      expect(result.map((r) => r.value)).toEqual(['', '', '']);
    });

    it('sin cédula (llenar a mano) no busca fichas y llena contrato, empresa y nombre', async () => {
      congelar('2026-12-08T15:00:00.000Z');
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({
          ciudadFirma: 'Quito',
          fields: [
            'NOMBRE', 'CEDULA', 'PUESTO', 'ENTIDAD', 'SALARIO', 'FECHA_NACIMIENTO',
            'FECHA_INICIO', 'CIUDAD_FIRMA', 'EMPRESA',
          ].map(campo),
        }),
      );
      prisma.company.findUnique.mockResolvedValue({ name: 'Gemeseg S.A.' });

      const result = await service.getAutofill(1, 1, undefined, 'Tercero Torres');
      const valores = Object.fromEntries(result.map((r) => [r.systemField, r.value]));

      expect(prisma.guardiaFichaPersonal.findUnique).not.toHaveBeenCalled();
      expect(prisma.asignacionGuardia.findFirst).not.toHaveBeenCalled();
      expect(valores).toEqual({
        NOMBRE: 'Tercero Torres',
        CEDULA: '',
        PUESTO: '',
        ENTIDAD: '',
        SALARIO: '',
        FECHA_NACIMIENTO: '',
        FECHA_INICIO: '08/12/2026',
        CIUDAD_FIRMA: 'Quito',
        EMPRESA: 'Gemeseg S.A.',
      });
    });

    it('trata una cédula de solo espacios como vacía', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [campo('NOMBRE')] }));
      prisma.company.findUnique.mockResolvedValue(null);

      await service.getAutofill(1, 1, '   ', 'Alguien');

      expect(prisma.guardiaFichaPersonal.findUnique).not.toHaveBeenCalled();
    });

    it('la fecha de nacimiento sale dd/mm/aaaa sin retroceder un día', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ fields: [campo('FECHA_NACIMIENTO')] }),
      );
      prisma.guardiaFichaPersonal.findUnique.mockResolvedValue({
        fechaNacimiento: new Date('1990-03-05T00:00:00.000Z'),
      });
      prisma.asignacionGuardia.findFirst.mockResolvedValue(null);
      prisma.company.findUnique.mockResolvedValue(null);

      const result = await service.getAutofill(1, 1, '0912345678', 'Juan');

      expect(result[0].value).toBe('05/03/1990');
    });
  });

  describe('generateContract', () => {
    const fieldsForGenerate = [
      { variableName: 'NOMBRE', label: 'Nombre', isRequired: true, systemField: 'NOMBRE' },
      { variableName: 'PUESTO', label: 'Puesto', isRequired: false, systemField: 'PUESTO' },
    ];

    beforeEach(() => {
      (docxMerge.detectDocxVariables as jest.Mock).mockResolvedValue([]);
      // convertDocxToPdf lanza LibreOffice headless por execFile: no puede
      // correr en un unit test (ni depender de que este instalado en la
      // maquina que corre las pruebas), asi que se sustituye por su salida.
      jest
        .spyOn(service as any, 'convertDocxToPdf')
        .mockResolvedValue(Buffer.from('fake-pdf'));
    });

    // Desde el modo manual, generar sin cedula es valido (documento para
    // alguien que no esta en el padron de guardias). Lo unico imprescindible
    // es a nombre de quien sale el documento.
    it('rejects when no name was given', async () => {
      await expect(
        service.generateContract(
          { templateId: 1, cedula: '0912345678', nombreGuardia: '   ' },
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.contractTemplate.findFirst).not.toHaveBeenCalled();
    });

    it('accepts a manual document with no cedula, naming the PDF after the person', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ fields: [] }),
      );
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(
        Buffer.from('filled-docx'),
      );
      prisma.contract.create.mockResolvedValue({ id: 9 });

      await service.generateContract(
        { templateId: 1, nombreGuardia: 'Torres Vega Maria' },
        1,
        7,
      );

      expect(prisma.contract.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ cedula: '', nombreGuardia: 'Torres Vega Maria' }),
        }),
      );
      const writtenPath = (fs.writeFileSync as jest.Mock).mock.calls[0][0] as string;
      expect(path.basename(writtenPath)).toMatch(/^TorresVegaMaria_\d+\.pdf$/);
    });

    it('rejects when the template has no downloaded document yet', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ docxPath: null }),
      );

      await expect(
        service.generateContract(
          { templateId: 1, cedula: '0912345678', nombreGuardia: 'Juan Pérez' },
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.contract.create).not.toHaveBeenCalled();
    });

    it('rejects when a required field was left blank', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ fields: fieldsForGenerate }),
      );

      await expect(
        service.generateContract(
          {
            templateId: 1,
            cedula: '0912345678',
            nombreGuardia: 'Juan Pérez',
            fieldValues: { NOMBRE: '   ', PUESTO: 'Guardia' },
          },
          1,
          7,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(docxMerge.fillDocxTemplate).not.toHaveBeenCalled();
      expect(prisma.contract.create).not.toHaveBeenCalled();
    });

    it('rejects when the filled docx still has unmapped [VARIABLE] placeholders', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ fields: fieldsForGenerate }),
      );
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(Buffer.from('filled-docx'));
      (docxMerge.detectDocxVariables as jest.Mock).mockResolvedValue(['NUEVA']);

      await expect(
        service.generateContract(
          {
            templateId: 1,
            cedula: '0912345678',
            nombreGuardia: 'Juan Pérez',
            fieldValues: { NOMBRE: 'Juan Pérez', PUESTO: 'Guardia' },
          },
          1,
          7,
        ),
      ).rejects.toThrow(/NUEVA/);
      expect(docxMerge.docxBufferToPdf).not.toHaveBeenCalled();
      expect(prisma.contract.create).not.toHaveBeenCalled();
    });

    it('only forwards values for fields the template actually declares, trimmed', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(
        makeTemplate({ fields: fieldsForGenerate }),
      );
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(Buffer.from('filled-docx'));
      prisma.contract.create.mockResolvedValue({
        id: 5,
        generatedUrl: '/api/personal/contracts/file/x.pdf',
      });

      const result = await service.generateContract(
        {
          templateId: 1,
          cedula: '0912345678',
          nombreGuardia: '  Juan Pérez  ',
          fieldValues: { NOMBRE: '  Juan Pérez  ', PUESTO: 'Guardia', NO_DECLARADO: 'colado' },
        },
        1,
        7,
      );

      expect(docxMerge.fillDocxTemplate).toHaveBeenCalledWith(Buffer.from('fake-docx'), {
        NOMBRE: 'Juan Pérez',
        PUESTO: 'Guardia',
      });
      expect(fs.writeFileSync).toHaveBeenCalled();
      expect(prisma.contract.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cedula: '0912345678',
            nombreGuardia: 'Juan Pérez',
            templateId: 1,
            fieldValues: { NOMBRE: 'Juan Pérez', PUESTO: 'Guardia' },
            status: 'READY',
            companyId: 1,
            createdBy: 7,
          }),
        }),
      );
      expect(result).toEqual({
        id: 5,
        generatedUrl: '/api/personal/contracts/file/x.pdf',
      });
    });

    it('guarda el PDF en la carpeta del guardia cuando se elige esa opción', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [] }));
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(Buffer.from('filled-docx'));
      prisma.employeeDriveFolder.findFirst.mockResolvedValue({ folderId: 'carpeta-guardia' });
      prisma.contract.create.mockResolvedValue({ id: 8 });

      await service.generateContract(
        {
          templateId: 1,
          cedula: '0912345678',
          nombreGuardia: 'Perez Ana',
          guardarEn: 'guardia',
        },
        1,
        7,
      );

      expect(driveService.uploadFile).toHaveBeenCalledWith(
        'carpeta-guardia',
        expect.any(Buffer),
        expect.stringContaining('Perez Ana'),
        'application/pdf',
      );
    });

    it('sin carpeta del guardia no genera el documento y lo dice', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [] }));
      prisma.employeeDriveFolder.findFirst.mockResolvedValue(null);

      await expect(
        service.generateContract(
          {
            templateId: 1,
            cedula: '0912345678',
            nombreGuardia: 'Perez Ana',
            guardarEn: 'guardia',
          },
          1,
          7,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.contract.create).not.toHaveBeenCalled();
    });

    it('llenar a mano siempre usa la carpeta general, aunque pidan la del guardia', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [] }));
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(Buffer.from('filled-docx'));
      prisma.contract.create.mockResolvedValue({ id: 9 });

      await service.generateContract(
        {
          templateId: 1,
          cedula: '',
          nombreGuardia: 'Tercero',
          guardarEn: 'guardia',
        },
        1,
        7,
      );

      expect(prisma.employeeDriveFolder.findFirst).not.toHaveBeenCalled();
      expect(driveService.uploadFile).toHaveBeenCalledWith(
        '1LLnPLU7UFSFvIwi-FpMNyIQDkoZI-B8s',
        expect.any(Buffer),
        expect.stringContaining('Tercero'),
        'application/pdf',
      );
    });

    it('sanitizes the cedula before using it in the PDF filename', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [] }));
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(Buffer.from('filled-docx'));
      prisma.contract.create.mockResolvedValue({ id: 1 });

      await service.generateContract(
        { templateId: 1, cedula: '../../etc/passwd', nombreGuardia: 'X' },
        1,
        7,
      );

      const writtenPath = (fs.writeFileSync as jest.Mock).mock.calls[0][0] as string;
      expect(path.basename(writtenPath)).toMatch(/^etcpasswd_\d+\.pdf$/);
      expect(writtenPath.split(path.sep).filter((seg) => seg === '..')).toHaveLength(0);
    });

    // El disco de Cloud Run es efímero: si el PDF entregado no queda en Drive,
    // desaparece con el contenedor.
    it('sube el PDF generado a la carpeta fija de Drive y guarda el enlace', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [] }));
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(Buffer.from('filled-docx'));
      prisma.contract.create.mockResolvedValue({ id: 3 });

      await service.generateContract(
        { templateId: 1, cedula: '0912345678', nombreGuardia: 'Perez Ana' },
        1,
        7,
      );

      expect(driveService.uploadFile).toHaveBeenCalledWith(
        '1LLnPLU7UFSFvIwi-FpMNyIQDkoZI-B8s',
        expect.any(Buffer),
        expect.stringContaining('Perez Ana'),
        'application/pdf',
      );
      expect(prisma.contract.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            driveFileId: 'drive-1',
            driveUrl: 'https://drive.google.com/file/d/drive-1/view',
          }),
        }),
      );
    });

    it('si Drive falla, igual entrega el documento en vez de tumbar la generación', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [] }));
      (docxMerge.fillDocxTemplate as jest.Mock).mockResolvedValue(Buffer.from('filled-docx'));
      driveService.uploadFile.mockRejectedValue(new Error('Drive caido'));
      prisma.contract.create.mockResolvedValue({ id: 4 });

      await expect(
        service.generateContract(
          { templateId: 1, cedula: '0912345678', nombreGuardia: 'Perez Ana' },
          1,
          7,
        ),
      ).resolves.toBeDefined();

      expect(prisma.contract.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ driveFileId: null, driveUrl: null }),
        }),
      );
    });

    it('wraps a merge/render failure in a BadRequestException', async () => {
      prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate({ fields: [] }));
      (docxMerge.fillDocxTemplate as jest.Mock).mockRejectedValue(
        new Error('docx corrupto'),
      );

      await expect(
        service.generateContract(
          { templateId: 1, cedula: '0912345678', nombreGuardia: 'Juan Pérez' },
          1,
          7,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.contract.create).not.toHaveBeenCalled();
    });
  });
  describe('datos del contrato por empresa', () => {
    const CODIGOS_SISTEMA = [
      'FECHA_INICIO', 'FECHA_LETRAS', 'DIA', 'MES', 'MES_LETRAS', 'ANIO',
      'CIUDAD_FIRMA', 'EMPRESA', 'EMPRESA_RUC', 'EMPRESA_REPRESENTANTE',
    ];

    describe('listarDatosContrato (bootstrap)', () => {
      it('crea los 10 del sistema la primera vez, con key en minúsculas y la etiqueta actual', async () => {
        const lista = await service.listarDatosContrato(1);

        expect(lista).toHaveLength(10);
        expect(lista.map((d) => d.codigo)).toEqual(CODIGOS_SISTEMA);
        expect(lista.map((d) => d.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(lista[0]).toEqual({
          id: expect.any(Number),
          key: 'fecha_inicio',
          label: 'Fecha de hoy (dd/mm/aaaa)',
          sistema: true,
          codigo: 'FECHA_INICIO',
          activo: true,
          order: 0,
          valorHabitual: null,
          // Los del sistema se calculan solos: sin tipo que elegir.
          tipo: null,
          opciones: null,
        });
        expect(lista.every((d) => d.sistema && d.activo)).toBe(true);
      });

      it('es idempotente: una segunda llamada no crea nada', async () => {
        await service.listarDatosContrato(1);
        defsStore.delegate.create.mockClear();

        await service.listarDatosContrato(1);

        expect(defsStore.delegate.create).not.toHaveBeenCalled();
        expect(defsStore.filas).toHaveLength(10);
      });

      it('no recrea ni reactiva uno que la empresa ocultó o renombró; solo repone el que falta', async () => {
        await service.listarDatosContrato(1);
        const dia = defsStore.filas.find((f) => f.sistemaCode === 'DIA');
        dia.activo = false;
        dia.label = 'Día del mes';
        const anio = defsStore.filas.findIndex((f) => f.sistemaCode === 'ANIO');
        defsStore.filas.splice(anio, 1);

        const lista = await service.listarDatosContrato(1);

        const trasDia = lista.find((d) => d.codigo === 'DIA');
        expect(trasDia).toMatchObject({ activo: false, label: 'Día del mes' });
        expect(lista.find((d) => d.codigo === 'ANIO')).toMatchObject({ activo: true });
        expect(lista).toHaveLength(10);
      });

      it('una carrera con otra petición (unique) no hace fallar el listado', async () => {
        defsStore.delegate.create.mockImplementationOnce(async () => {
          throw new Error('Unique constraint failed');
        });

        const lista = await service.listarDatosContrato(1);

        // El primero "lo creó la otra petición" (aquí no, así que falta), el resto se crea con normalidad.
        expect(lista).toHaveLength(9);
        // La siguiente llamada lo repone.
        expect(await service.listarDatosContrato(1)).toHaveLength(10);
      });

      it('cada empresa tiene los suyos y solo ve los suyos', async () => {
        await service.listarDatosContrato(1);
        await service.listarDatosContrato(2);

        const empresa2 = await service.listarDatosContrato(2);

        expect(defsStore.filas).toHaveLength(20);
        expect(empresa2).toHaveLength(10);
        expect(defsStore.filas.filter((f) => f.companyId === 2)).toHaveLength(10);
      });

      it('incluye los ocultos y ordena por order, id', async () => {
        await service.listarDatosContrato(1);
        const propio = await service.crearDatoContrato(1, 'Nro. de contrato');
        defsStore.filas.find((f) => f.sistemaCode === 'EMPRESA').activo = false;
        defsStore.filas.find((f) => f.id === propio!.id).order = -1;

        const lista = await service.listarDatosContrato(1);

        expect(lista.find((d) => d.codigo === 'EMPRESA')!.activo).toBe(false);
        const orders = lista.map((d) => d.order);
        expect(orders).toEqual([...orders].sort((a, b) => a - b));
        expect(lista[0].id).toBe(propio!.id);
      });
    });

    describe('crearDatoContrato', () => {
      it('crea uno propio al final, activo, con key derivada del nombre', async () => {
        const creado = await service.crearDatoContrato(1, '  Número de Contrato  ');

        expect(creado).toEqual({
          id: expect.any(Number),
          key: 'numero_de_contrato',
          label: 'Número de Contrato',
          sistema: false,
          codigo: null,
          activo: true,
          order: 10,
          valorHabitual: null,
          tipo: 'TEXTO',
          opciones: null,
        });
      });

      it('guarda el valor habitual recortado; vacío = null', async () => {
        const conValor = await service.crearDatoContrato(1, 'Jornada', '  40 horas  ');
        expect(conValor!.valorHabitual).toBe('40 horas');
        const sinValor = await service.crearDatoContrato(1, 'Plazo', '   ');
        expect(sinValor!.valorHabitual).toBeNull();
      });

      it('el texto acepta cualquier carácter y el resto de tipos revisa el valor habitual', async () => {
        const texto = await service.crearDatoContrato(1, 'Cláusula', 'N.º 5 — 40% & "otros" (ñ)', 'TEXTO');
        expect(texto!.valorHabitual).toBe('N.º 5 — 40% & "otros" (ñ)');
        await expect(service.crearDatoContrato(1, 'Sueldo', '480,50', 'DINERO')).resolves.toMatchObject({ tipo: 'DINERO' });
        await expect(service.crearDatoContrato(1, 'Sueldo 2', 'cuatrocientos', 'DINERO')).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.crearDatoContrato(1, 'Inicio', '31/02/2026', 'FECHA')).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.crearDatoContrato(1, 'Inicio', '28/02/2026', 'FECHA')).resolves.toBeDefined();
        await expect(service.crearDatoContrato(1, 'Entrada', '25:00', 'HORA')).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.crearDatoContrato(1, 'Raro', '', 'OTRO')).rejects.toBeInstanceOf(BadRequestException);
      });

      it('una lista necesita 2 opciones y su valor habitual debe ser una de ellas', async () => {
        await expect(service.crearDatoContrato(1, 'Turno', undefined, 'LISTA', ['Diurno'])).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.crearDatoContrato(1, 'Turno', 'Mixto', 'LISTA', ['Diurno', 'Nocturno'])).rejects.toBeInstanceOf(BadRequestException);
        const lista = await service.crearDatoContrato(1, 'Turno', 'Nocturno', 'LISTA', [' Diurno ', 'Nocturno', 'Diurno', '']);
        expect(lista).toMatchObject({ tipo: 'LISTA', opciones: ['Diurno', 'Nocturno'], valorHabitual: 'Nocturno' });
      });

      it('cambiar el tipo cuenta las plantillas cuyo valor ya no encaja, sin tocarlas', async () => {
        const d = await service.crearDatoContrato(1, 'Plazo');
        prisma.contractTemplate.findMany.mockResolvedValue([
          { datosContrato: { plazo: '12' } },
          { datosContrato: { plazo: 'un año' } },
          { datosContrato: {} },
        ]);
        const r = await service.actualizarDatoContrato(d!.id, 1, { tipo: 'NUMERO' });
        expect(r).toMatchObject({ tipo: 'NUMERO', plantillasQueNoEncajan: 1 });
        expect(prisma.contractTemplate.update).not.toHaveBeenCalled();
      });

      it('no deja cambiar el tipo si el valor habitual no encaja con el nuevo', async () => {
        const d = await service.crearDatoContrato(1, 'Jornada', '40 horas semanales');
        await expect(service.actualizarDatoContrato(d!.id, 1, { tipo: 'NUMERO' })).rejects.toBeInstanceOf(BadRequestException);
        // cambiando a la vez el valor habitual, sí
        await expect(service.actualizarDatoContrato(d!.id, 1, { tipo: 'NUMERO', valorHabitual: '40' })).resolves.toMatchObject({ tipo: 'NUMERO', valorHabitual: '40' });
      });

      it('la key es única: repetir el nombre añade sufijo', async () => {
        const a = await service.crearDatoContrato(1, 'Lugar');
        const b = await service.crearDatoContrato(1, 'Lugar');

        expect([a!.key, b!.key]).toEqual(['lugar', 'lugar_2']);
      });

      it('no pisa la key de un dato del sistema (por ejemplo «Día» -> dia)', async () => {
        const creado = await service.crearDatoContrato(1, 'Día');

        expect(creado!.key).toBe('dia_2');
        // y el del sistema sigue existiendo
        expect(defsStore.filas.some((f) => f.key === 'dia' && f.sistemaCode === 'DIA')).toBe(true);
      });

      it('exige nombre y máximo 100 caracteres', async () => {
        await expect(service.crearDatoContrato(1, '   ')).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.crearDatoContrato(1, 'x'.repeat(101))).rejects.toBeInstanceOf(
          BadRequestException,
        );
        await expect(service.crearDatoContrato(1, 'x'.repeat(100))).resolves.toBeDefined();
      });

      it('si la unique choca siempre devuelve un mensaje corto, sin error crudo', async () => {
        await service.listarDatosContrato(1);
        defsStore.delegate.create.mockRejectedValue(new Error('prisma: relation "X" does not exist'));

        const promesa = service.crearDatoContrato(1, 'Otro');

        await expect(promesa).rejects.toBeInstanceOf(BadRequestException);
        await expect(promesa).rejects.not.toThrow(/relation|prisma/);
      });
    });

    describe('actualizarDatoContrato', () => {
      it('renombra y oculta/muestra un dato del sistema', async () => {
        const lista = await service.listarDatosContrato(1);
        const ciudad = lista.find((d) => d.codigo === 'CIUDAD_FIRMA')!;

        const oculto = await service.actualizarDatoContrato(ciudad.id, 1, {
          label: '  Lugar de firma ',
          activo: false,
        });
        expect(oculto).toMatchObject({ label: 'Lugar de firma', activo: false, sistema: true });

        const visible = await service.actualizarDatoContrato(ciudad.id, 1, { activo: true });
        expect(visible).toMatchObject({ label: 'Lugar de firma', activo: true });
      });

      it('renombra uno propio', async () => {
        const propio = await service.crearDatoContrato(1, 'Cargo');

        const r = await service.actualizarDatoContrato(propio!.id, 1, { label: 'Cargo del firmante' });

        expect(r).toMatchObject({ label: 'Cargo del firmante', key: 'cargo', sistema: false });
      });

      it('rechaza un nombre vacío o demasiado largo y no toca nada', async () => {
        const propio = await service.crearDatoContrato(1, 'Cargo');
        defsStore.delegate.update.mockClear();

        await expect(service.actualizarDatoContrato(propio!.id, 1, { label: '  ' })).rejects.toBeInstanceOf(
          BadRequestException,
        );
        await expect(
          service.actualizarDatoContrato(propio!.id, 1, { label: 'x'.repeat(101) }),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(defsStore.delegate.update).not.toHaveBeenCalled();
      });

      it('sin cambios no escribe en la base', async () => {
        const propio = await service.crearDatoContrato(1, 'Cargo');
        defsStore.delegate.update.mockClear();

        await service.actualizarDatoContrato(propio!.id, 1, {});

        expect(defsStore.delegate.update).not.toHaveBeenCalled();
      });

      it('404 si el dato es de otra empresa o no existe', async () => {
        const propio = await service.crearDatoContrato(1, 'Cargo');

        await expect(service.actualizarDatoContrato(propio!.id, 2, { activo: false })).rejects.toBeInstanceOf(
          NotFoundException,
        );
        await expect(service.actualizarDatoContrato(9999, 1, { activo: false })).rejects.toBeInstanceOf(
          NotFoundException,
        );
      });
    });

    describe('eliminarDatoContrato', () => {
      it('elimina uno del sistema de la lista sin que vuelva a crearse solo, y se puede agregar de nuevo', async () => {
        const lista = await service.listarDatosContrato(1);
        const dia = lista.find((d) => d.codigo === 'DIA')!;

        const r = await service.eliminarDatoContrato(dia.id, 1);
        expect(r).toEqual({ success: true });
        // La fila queda inactiva (no se borra) para que el arranque no la recree.
        expect(defsStore.delegate.delete).not.toHaveBeenCalled();
        const despues = await service.listarDatosContrato(1);
        expect(despues.find((d) => d.codigo === 'DIA')!.activo).toBe(false);
        expect(despues.filter((d) => d.codigo === 'DIA')).toHaveLength(1);
        // Ya no se ofrece en «Autocompletar con».
        expect((await service.getSystemFields(1)).some((c) => c.code === 'DIA')).toBe(false);

        await service.actualizarDatoContrato(dia.id, 1, { activo: true });
        expect((await service.getSystemFields(1)).some((c) => c.code === 'DIA')).toBe(true);
      });

      it('borra uno propio y quita su valor de las plantillas de la empresa', async () => {
        const propio = await service.crearDatoContrato(1, 'Cargo');

        const r = await service.eliminarDatoContrato(propio!.id, 1);

        expect(r).toEqual({ success: true });
        expect(defsStore.filas.some((f) => f.id === propio!.id)).toBe(false);
        expect(prisma.contractTemplate.update).not.toHaveBeenCalled();
        // Un UPDATE que quita la key del JSON solo en las plantillas de esa empresa.
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
        const valores = prisma.$executeRaw.mock.calls[0].slice(1);
        expect(valores).toEqual([propio!.key, 1, propio!.key]);
      });

      it('404 si es de otra empresa', async () => {
        const propio = await service.crearDatoContrato(1, 'Cargo');

        await expect(service.eliminarDatoContrato(propio!.id, 2)).rejects.toBeInstanceOf(NotFoundException);
        expect(defsStore.delegate.delete).not.toHaveBeenCalled();
      });
    });

    describe('getSystemFields (grupo CONTRATO)', () => {
      const contrato = async () => (await service.getSystemFields(1)).filter((c) => c.grupo === 'CONTRATO');

      it('ofrece los 10 del sistema con sus códigos de siempre, en el orden de la empresa', async () => {
        const campos = await contrato();

        expect(campos.map((c) => c.code)).toEqual(CODIGOS_SISTEMA);
        expect(campos.every((c) => c.personalizado === false)).toBe(true);
      });

      it('no ofrece los ocultos y vuelven al mostrarlos', async () => {
        const lista = await service.listarDatosContrato(1);
        const dia = lista.find((d) => d.codigo === 'DIA')!;
        await service.actualizarDatoContrato(dia.id, 1, { activo: false });

        expect((await contrato()).map((c) => c.code)).not.toContain('DIA');

        await service.actualizarDatoContrato(dia.id, 1, { activo: true });
        expect((await contrato()).map((c) => c.code)).toContain('DIA');
      });

      it('usa la etiqueta renombrada pero conserva el código del sistema', async () => {
        const lista = await service.listarDatosContrato(1);
        const ciudad = lista.find((d) => d.codigo === 'CIUDAD_FIRMA')!;
        await service.actualizarDatoContrato(ciudad.id, 1, { label: 'Lugar de firma' });

        const campo = (await contrato()).find((c) => c.code === 'CIUDAD_FIRMA');

        expect(campo).toEqual({
          code: 'CIUDAD_FIRMA',
          label: 'Lugar de firma',
          grupo: 'CONTRATO',
          personalizado: false,
        });
      });

      it('los propios salen como CONTRATO:<key>, personalizados, después de los del sistema', async () => {
        await service.crearDatoContrato(1, 'Nro. de contrato');

        const campos = await contrato();

        expect(campos.at(-1)).toEqual({
          code: 'CONTRATO:nro_de_contrato',
          label: 'Nro. de contrato',
          grupo: 'CONTRATO',
          personalizado: true,
        });
        expect(campos).toHaveLength(11);
      });

      it('un propio oculto no se ofrece', async () => {
        const propio = await service.crearDatoContrato(1, 'Cargo');
        await service.actualizarDatoContrato(propio!.id, 1, { activo: false });

        expect((await contrato()).map((c) => c.code)).not.toContain('CONTRATO:cargo');
      });

      it('PERSONAL y LABORAL no cambian', async () => {
        const campos = await service.getSystemFields(1);

        expect(campos.filter((c) => c.grupo === 'PERSONAL')).toHaveLength(8);
        expect(campos.filter((c) => c.grupo === 'LABORAL')).toHaveLength(4);
      });
    });

    describe('plantillas con datosContrato', () => {
      beforeEach(async () => {
        await service.crearDatoContrato(1, 'Cargo');
        await service.crearDatoContrato(1, 'Lugar');
        await service.crearDatoContrato(2, 'De otra empresa');
        prisma.contractTemplate.create.mockResolvedValue({ id: 1 });
        prisma.contractTemplate.update.mockResolvedValue({});
        prisma.contractTemplate.findFirst.mockResolvedValue(makeTemplate());
      });

      it('al crear guarda solo keys de datos propios de la empresa, recortando los valores', async () => {
        await service.createTemplate(
          {
            name: 'Contrato',
            type: 'TIPO',
            datosContrato: {
              cargo: '  Gerente ',
              lugar: 'Quito',
              de_otra_empresa: 'no',
              fecha_inicio: 'no (es del sistema)',
              inexistente: 'no',
            },
          },
          1,
          7,
        );

        expect(prisma.contractTemplate.create.mock.calls[0][0].data.datosContrato).toEqual({
          cargo: 'Gerente',
          lugar: 'Quito',
        });
      });

      it('al editar reemplaza los valores si llegan y no los toca si no llegan', async () => {
        await service.updateTemplate(1, 1, { datosContrato: { cargo: ' Jefe ' } });
        await service.updateTemplate(1, 1, { name: 'Otro nombre' });
        await service.updateTemplate(1, 1, { datosContrato: {} });

        const datos = prisma.contractTemplate.update.mock.calls.map((c) => c[0].data);
        expect(datos[0]).toEqual({ datosContrato: { cargo: 'Jefe' } });
        expect(datos[1]).not.toHaveProperty('datosContrato');
        expect(datos[2]).toEqual({ datosContrato: {} });
      });

      it('el primer valor escrito se vuelve el valor habitual y luego no se pisa', async () => {
        await service.updateTemplate(1, 1, { datosContrato: { cargo: 'Guardia' } });
        await service.updateTemplate(1, 1, { datosContrato: { cargo: 'Supervisor' } });
        const cargo = defsStore.filas.find((f) => f.companyId === 1 && f.key === 'cargo');
        expect(cargo.valorHabitual).toBe('Guardia');
        const otra = defsStore.filas.find((f) => f.companyId === 2);
        expect(otra.valorHabitual).toBeNull();
      });

      it('al crear sin datosContrato no manda la columna (queda el default {})', async () => {
        await service.createTemplate({ name: 'Contrato', type: 'TIPO' }, 1, 7);

        expect(prisma.contractTemplate.create.mock.calls[0][0].data).not.toHaveProperty('datosContrato');
      });

      it('descarta valores que no son texto y rechaza los de más de 500 caracteres', async () => {
        await service.updateTemplate(1, 1, {
          datosContrato: { cargo: 12 as unknown as string, lugar: 'Quito' },
        });
        expect(prisma.contractTemplate.update.mock.calls[0][0].data.datosContrato).toEqual({ lugar: 'Quito' });

        await expect(
          service.updateTemplate(1, 1, { datosContrato: { cargo: 'x'.repeat(501) } }),
        ).rejects.toBeInstanceOf(BadRequestException);
        await expect(
          service.updateTemplate(1, 1, { datosContrato: { cargo: 'x'.repeat(500) } }),
        ).resolves.toBeDefined();
      });
    });

    describe('getAutofill de CONTRATO:<key>', () => {
      const campo = (systemField: string) => ({
        variableName: systemField,
        label: systemField,
        isRequired: false,
        systemField,
      });

      it('toma el valor de template.datosContrato (recortado) o vacío si no lo tiene', async () => {
        prisma.contractTemplate.findFirst.mockResolvedValue(
          makeTemplate({
            datosContrato: { cargo: '  Gerente General ' },
            fields: ['CONTRATO:cargo', 'CONTRATO:lugar'].map(campo),
          }),
        );
        prisma.company.findUnique.mockResolvedValue(null);

        const result = await service.getAutofill(1, 1, '', '');

        expect(result.map((r) => r.value)).toEqual(['Gerente General', '']);
      });

      it('los del sistema ocultos siguen calculando su valor', async () => {
        const lista = await service.listarDatosContrato(1);
        const empresa = lista.find((d) => d.codigo === 'EMPRESA')!;
        await service.actualizarDatoContrato(empresa.id, 1, { activo: false });
        prisma.contractTemplate.findFirst.mockResolvedValue(
          makeTemplate({ fields: [campo('EMPRESA'), campo('ANIO')] }),
        );
        prisma.company.findUnique.mockResolvedValue({ name: 'Gemeseg S.A.' });

        const result = await service.getAutofill(1, 1, '', '');

        expect(result[0].value).toBe('Gemeseg S.A.');
        expect(result[1].value).toMatch(/^\d{4}$/);
      });

      it('una plantilla anterior sin datosContrato sigue funcionando', async () => {
        prisma.contractTemplate.findFirst.mockResolvedValue(
          makeTemplate({ fields: [campo('CONTRATO:cargo')] }),
        );
        prisma.company.findUnique.mockResolvedValue(null);

        const result = await service.getAutofill(1, 1, '', '');

        expect(result[0].value).toBe('');
      });
    });
  });
});
