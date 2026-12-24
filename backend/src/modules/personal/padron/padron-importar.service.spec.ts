import { PadronImportarService } from './padron-importar.service';

const CSV = ['CEDULA,NOMBRE COMPLETO', '0931007918,JUAN PEREZ MORA', '', 'MARIA AUXILIADORA,', '0931015838,ANA LOPEZ VERA'].join('\n');
const archivo = { buffer: Buffer.from(CSV), originalname: 'lista.csv' };
const actor = { companyId: 1, userId: 1 };

function servicio(sendChat: jest.Mock | null) {
  const vertex = { estaConfigurado: () => !!sendChat, sendChat };
  const definiciones = { findAll: () => Promise.resolve([]) };
  return new PadronImportarService({} as never, {} as never, vertex as never, definiciones as never);
}

describe('PadronImportarService.analizar', () => {
  it('sin IA funciona con las reglas', async () => {
    const r = await servicio(null).analizar(actor, archivo);
    expect(r.ia).toBe('no-disponible');
    expect(r.hojas[0].filas).toHaveLength(2);
    expect(r.hojas[0].grupos).toEqual(['MARIA AUXILIADORA']);
  });

  it('la IA decide las filas dudosas y nunca recibe la cédula', async () => {
    const sendChat = jest.fn((sistema: string) => Promise.resolve({ reply: sistema.includes('una sola cosa') ? '{"filas":{"4":"persona"}}' : '{"mapa":{}}' }));
    const r = await servicio(sendChat).analizar(actor, archivo);
    expect(r.hojas[0].filas).toHaveLength(3);
    const enviado = JSON.stringify(sendChat.mock.calls.map((c: unknown[]) => c[2]));
    expect(enviado).not.toContain('0931007918');
    expect(enviado).not.toContain('0931015838');
  });

  it('si la IA falla, sigue con las reglas', async () => {
    const r = await servicio(jest.fn(() => Promise.reject(new Error('caida')))).analizar(actor, archivo);
    expect(r.ia).toBe('fallo');
    expect(r.hojas[0].filas).toHaveLength(2);
  });
});

describe('PadronImportarService: el área sale del catálogo de cargos', () => {
  const CARGOS = [
    { nombre: 'Guardia', area: 'SEGURIDAD' },
    { nombre: 'Gerente', area: 'ADMINISTRATIVO' },
  ];

  function conBase(existente: Record<string, unknown> | null) {
    const escrituras: { sql: string; datos: unknown[] }[] = [];
    const prisma = {
      $queryRaw: jest.fn((partes: TemplateStringsArray, ...datos: unknown[]) => {
        const sql = partes.join('?');
        if (sql.includes('INSERT INTO "OpGuardia"')) { escrituras.push({ sql, datos }); return Promise.resolve([{ id: 9 }]); }
        if (sql.includes('FOR UPDATE')) return Promise.resolve([existente]);
        if (sql.includes('"claveRrhh" FROM') || sql.includes('"claveRrhh", "areaOrg"')) return Promise.resolve(existente ? [existente] : []);
        return Promise.resolve([]);
      }),
      $executeRaw: jest.fn((partes: TemplateStringsArray, ...datos: unknown[]) => { escrituras.push({ sql: partes.join('?'), datos }); return Promise.resolve(1); }),
      $transaction: jest.fn((f: (tx: unknown) => Promise<void>) => f(prisma)),
      guardiaFichaPersonal: { findUnique: () => Promise.resolve(null), upsert: () => Promise.resolve({}) },
      guardiaContacto: { upsert: () => Promise.resolve({}) },
    };
    const core = { listarCargos: () => Promise.resolve(CARGOS) };
    const definiciones = { findAll: () => Promise.resolve([]) };
    const svc = new PadronImportarService(prisma as never, core as never, {} as never, definiciones as never);
    return { svc, escrituras };
  }

  const fila = (cargo: string) => ({
    n: 1, fila: 2, hoja: 'Lista', incluir: true, accion: 'ACTUALIZAR_TODO' as const,
    valores: { cedula: '0931007918', apellidos: 'EJEMPLO UNO', nombres: 'PERSONA', cargo },
  });

  it.each([
    ['Gerente', 'ADMINISTRATIVO'],
    ['', 'SEGURIDAD'],
  ])('al crear con el cargo «%s» queda en %s', async (cargo, area) => {
    const { svc, escrituras } = conBase(null);
    const [revisada] = await svc.revisar(actor, [fila(cargo)]);
    expect(revisada.lista).toBe(area);
    await svc.crear(actor, [fila(cargo)]);
    expect(escrituras.find((e) => e.sql.includes('INSERT INTO "OpGuardia"'))?.datos).toContain(area);
  });

  it('al cambiar el cargo de alguien que ya existe, cambia también el área', async () => {
    const { svc, escrituras } = conBase({ id: 5, nombre: 'EJEMPLO UNO PERSONA', cedula: '0931007918', claveRrhh: '0931007918', cargo: 'Guardia', areaOrg: 'SEGURIDAD', activo: true });
    const r = await svc.crear(actor, [fila('Gerente')]);
    expect(r.actualizadas).toBe(1);
    const update = escrituras.find((e) => e.sql.includes('UPDATE "OpGuardia"'));
    expect(update?.sql).toContain('"areaOrg"');
    expect(update?.datos).toContain('ADMINISTRATIVO');
  });
});
