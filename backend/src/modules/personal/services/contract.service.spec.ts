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

describe('ContractService', () => {
  let service: ContractService;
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

    prisma = {
      contractTemplate: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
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
          value: 'Juan Pérez',
        },
        {
          variableName: 'PUESTO',
          label: 'Puesto',
          isRequired: true,
          systemField: 'PUESTO',
          value: 'Guardia de seguridad',
        },
        {
          variableName: 'SALARIO',
          label: 'Salario',
          isRequired: false,
          systemField: 'SALARIO',
          value: '500',
        },
        {
          variableName: 'OBSERVACIONES',
          label: 'Observaciones',
          isRequired: false,
          systemField: null,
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
});
