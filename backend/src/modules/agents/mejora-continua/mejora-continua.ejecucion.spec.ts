import axios from 'axios';
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { MejoraContinuaService } from './mejora-continua.service';
import {
  ESTADOS_QUE_OCUPAN_CUPO,
  armarBriefAutomatico,
  normalizarReporte,
  ramaDePropuesta,
  transicionReporte,
} from './mejora-continua.util';

jest.mock('axios');
const axiosMock = axios as jest.Mocked<typeof axios>;

describe('ejecución automática: reglas puras', () => {
  describe('transicionReporte', () => {
    it('solo admite reportes si la propuesta está en ejecución automática', () => {
      for (const estado of ['PENDIENTE', 'PLAN_APROBADO', 'EN_CURSO', 'HECHA', 'RECHAZADA', 'NECESITA_AYUDA'] as const) {
        expect(transicionReporte(estado, 'LISTA_PARA_FUSIONAR').permitido).toBe(false);
        expect(transicionReporte(estado, 'FUSIONADA').permitido).toBe(false);
      }
    });

    it('fusionada pasa a HECHA, fallo a NECESITA_AYUDA y el resto no cambia el estado', () => {
      expect(transicionReporte('EN_CURSO_AUTO', 'FUSIONADA')).toEqual({ permitido: true, siguiente: null });
      expect(transicionReporte('EN_CURSO_AUTO', 'VERIFICADA')).toEqual({ permitido: true, siguiente: 'HECHA' });
      expect(transicionReporte('EN_CURSO_AUTO', 'FALLO')).toEqual({ permitido: true, siguiente: 'NECESITA_AYUDA' });
      expect(transicionReporte('EN_CURSO_AUTO', 'PR_ABIERTO')).toEqual({ permitido: true, siguiente: null });
      expect(transicionReporte('EN_CURSO_AUTO', 'LISTA_PARA_FUSIONAR')).toEqual({ permitido: true, siguiente: null });
    });
  });

  describe('normalizarReporte', () => {
    it('rechaza eventos desconocidos y URLs que no son de GitHub', () => {
      expect(normalizarReporte({ evento: 'APROBAR' }).ok).toBe(false);
      expect(normalizarReporte({ evento: 'PR_ABIERTO', prUrl: 'https://malo.example/pull/1' }).ok).toBe(false);
    });

    it('un fallo exige su motivo', () => {
      expect(normalizarReporte({ evento: 'FALLO' }).ok).toBe(false);
      expect(normalizarReporte({ evento: 'fallo', motivo: 'Fallaron los tests' }).ok).toBe(true);
    });

    it('acepta la URL de un PR de GitHub y limpia los motivos de riesgo', () => {
      const r = normalizarReporte({
        evento: 'LISTA_PARA_FUSIONAR',
        prUrl: 'https://github.com/ljbarzola/MejoraGemeseg/pull/120',
        riesgoAlto: true,
        motivosRiesgo: ['Toca la base de datos', '', 5],
      });
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.value.riesgoAlto).toBe(true);
        expect(r.value.motivosRiesgo).toEqual(['Toca la base de datos']);
      }
    });
  });

  describe('ramaDePropuesta', () => {
    it('lleva el id de la propuesta y un nombre sin tildes ni símbolos', () => {
      expect(ramaDePropuesta(12, 'Recordatorio de cobros (Facturación)')).toBe(
        'claude/mejora-12-recordatorio-de-cobros-facturacion',
      );
    });
    it('corta el nombre a 40 letras sin dejar un guion al final', () => {
      const rama = ramaDePropuesta(12, 'Recordatorio automático de cobros (Facturación)');
      expect(rama).toBe('claude/mejora-12-recordatorio-automatico-de-cobros-factur');
      expect(rama.endsWith('-')).toBe(false);
    });
    it('funciona con un título que no deja letras', () => {
      expect(ramaDePropuesta(3, '¡¡¡')).toBe('claude/mejora-3');
    });
  });

  it('una propuesta atascada libera su cupo; la que trabaja sola lo ocupa', () => {
    expect(ESTADOS_QUE_OCUPAN_CUPO).toContain('EN_CURSO_AUTO');
    expect(ESTADOS_QUE_OCUPAN_CUPO).not.toContain('NECESITA_AYUDA');
  });

  it('el brief automático nombra la rama y no incluye ninguna clave', () => {
    const brief = armarBriefAutomatico({
      id: 7,
      tipo: 'IDEA_NUEVA',
      titulo: 'Probar algo',
      semana: '2026-W50',
      queSeAutomatiza: null,
      decisionHumana: null,
      plan: ['Abres la pantalla → pulsas → ves el resultado'],
      impacto: 'ALTO',
      esfuerzo: 'BAJO',
      riesgo: 'BAJO',
      lineaBlanca: false,
      evidencia: 'AGENTS.md',
      dependeDe: null,
      comentarioCambios: null,
    });
    expect(brief).toContain('claude/mejora-7-probar-algo');
    expect(brief).toContain('[Mejora #7] Probar algo');
    expect(brief).toContain('prompt-implementar.md');
    expect(brief.toLowerCase()).not.toContain('x-mejora-key');
  });
});

describe('MejoraContinuaService: ejecución automática', () => {
  const filaBase = {
    id: 5,
    semana: '2026-W50',
    tipo: 'IDEA_NUEVA',
    titulo: 'Una mejora',
    queSeAutomatiza: null,
    decisionHumana: null,
    plan: ['Paso uno'],
    impacto: null,
    esfuerzo: null,
    riesgo: null,
    lineaBlanca: false,
    evidencia: 'AGENTS.md',
    dependeDe: null,
    comentarioCambios: null,
    motivo: null,
    historial: [],
    ejecucion: {},
    companyId: 1,
    estado: 'PENDIENTE',
  };
  let fila: Record<string, unknown>;
  let cupoOcupado: number;
  let cambiadasPorUpdate: number;
  let updates: { sql: string; args: unknown[] }[];

  const prisma = {
    $queryRawUnsafe: jest.fn((sql: string) => {
      if (sql.includes('COUNT(*)')) return Promise.resolve([{ n: cupoOcupado }]);
      return Promise.resolve([fila]);
    }),
    $executeRawUnsafe: jest.fn((sql: string, ...args: unknown[]) => {
      updates.push({ sql, args });
      return Promise.resolve(sql.includes(`WHERE "id" = $1 AND "estado"`) ? cambiadasPorUpdate : 1);
    }),
  };
  const runs = { registrar: jest.fn().mockResolvedValue(undefined) };
  const notificaciones = { create: jest.fn().mockResolvedValue(undefined) };
  const mail = { sendMail: jest.fn() };
  const permisos = { getUsersWithExplicitSectionWrite: jest.fn().mockResolvedValue([]) };
  const decisor = { id: 9, nombre: 'Leidy' };

  const nuevoServicio = () =>
    new MejoraContinuaService(
      prisma as never,
      runs as never,
      notificaciones as never,
      mail as never,
      permisos as never,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    fila = { ...filaBase };
    cupoOcupado = 0;
    cambiadasPorUpdate = 1;
    updates = [];
    process.env.MEJORA_CONTINUA_RUTINA_ID = 'trig_prueba';
    process.env.MEJORA_CONTINUA_RUTINA_TOKEN = 'sk-ant-oat01-prueba';
    (axios.isAxiosError as unknown as jest.Mock) = jest.fn().mockReturnValue(false);
  });

  afterEach(() => {
    delete process.env.MEJORA_CONTINUA_RUTINA_ID;
    delete process.env.MEJORA_CONTINUA_RUTINA_TOKEN;
  });

  it('aprobar desde la pantalla dispara la rutina una sola vez y guarda el enlace de la sesión', async () => {
    axiosMock.post.mockResolvedValue({
      data: { claude_code_session_id: 'sesion_1', claude_code_session_url: 'https://claude.ai/code/sesion_1' },
    });
    await nuevoServicio().decidir(5, 'APROBAR', {}, decisor, undefined, { ejecutar: true });
    expect(axiosMock.post).toHaveBeenCalledTimes(1);
    const [url, cuerpo, config] = axiosMock.post.mock.calls[0] as [string, { text: string }, { headers: Record<string, string> }];
    expect(url).toBe('https://api.anthropic.com/v1/claude_code/routines/trig_prueba/fire');
    expect(cuerpo.text).toContain('claude/mejora-5-una-mejora');
    expect(config.headers.Authorization).toBe('Bearer sk-ant-oat01-prueba');
    const guardado = updates.find((u) => u.sql.includes('"ejecucion" = $2::jsonb, "updatedAt"'));
    expect(JSON.parse(guardado!.args[1] as string).sesionUrl).toBe('https://claude.ai/code/sesion_1');
  });

  it('si otro clic ya cambió el estado, no dispara la rutina', async () => {
    cambiadasPorUpdate = 0;
    await expect(
      nuevoServicio().decidir(5, 'APROBAR', {}, decisor, undefined, { ejecutar: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('sin la rutina conectada, aprobar solo deja el plan aprobado (como antes)', async () => {
    delete process.env.MEJORA_CONTINUA_RUTINA_TOKEN;
    await nuevoServicio().decidir(5, 'APROBAR', {}, decisor, undefined, { ejecutar: true });
    expect(axiosMock.post).not.toHaveBeenCalled();
    expect(updates[0].args[1]).toBe('PLAN_APROBADO');
  });

  it('una decisión sin «ejecutar» (desde una sesión de Claude) nunca dispara la rutina', async () => {
    await nuevoServicio().decidir(5, 'APROBAR', {}, decisor);
    expect(axiosMock.post).not.toHaveBeenCalled();
    expect(updates[0].args[1]).toBe('PLAN_APROBADO');
  });

  it('respeta el tope de 2 propuestas a la vez', async () => {
    cupoOcupado = 2;
    await expect(
      nuevoServicio().decidir(5, 'APROBAR', {}, decisor, undefined, { ejecutar: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('si el disparador falla, queda en NECESITA_AYUDA con un motivo corto (sin texto crudo)', async () => {
    axiosMock.post.mockRejectedValue(new Error('ECONNRESET 10.0.0.1:443 detalle interno'));
    await nuevoServicio().decidir(5, 'APROBAR', {}, decisor, undefined, { ejecutar: true });
    const fallo = updates.find((u) => u.sql.includes(`"estado" = 'NECESITA_AYUDA'`));
    expect(fallo).toBeDefined();
    const motivo = JSON.parse(fallo!.args[1] as string).motivoFallo as string;
    expect(motivo).toContain('No se pudo iniciar');
    expect(motivo).not.toContain('ECONNRESET');
  });

  describe('reportar', () => {
    it('una propuesta que nadie aprobó con el botón no da permiso de fusionar', async () => {
      fila = { ...filaBase, estado: 'PLAN_APROBADO' };
      await expect(
        nuevoServicio().reportar(5, { evento: 'LISTA_PARA_FUSIONAR' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('LISTA_PARA_FUSIONAR da permiso solo en ejecución automática', async () => {
      fila = { ...filaBase, estado: 'EN_CURSO_AUTO' };
      const r = await nuevoServicio().reportar(5, {
        evento: 'LISTA_PARA_FUSIONAR',
        prUrl: 'https://github.com/ljbarzola/MejoraGemeseg/pull/9',
      });
      expect(r).toEqual({ id: 5, estado: 'EN_CURSO_AUTO', puedeFusionar: true });
    });

    it('FUSIONADA sigue en ejecución: falta revisar producción', async () => {
      fila = { ...filaBase, estado: 'EN_CURSO_AUTO' };
      const r = await nuevoServicio().reportar(5, { evento: 'FUSIONADA' });
      expect(r.estado).toBe('EN_CURSO_AUTO');
      expect(runs.registrar).not.toHaveBeenCalled();
    });

    it('VERIFICADA antes de fusionar se rechaza', async () => {
      fila = { ...filaBase, estado: 'EN_CURSO_AUTO' };
      await expect(nuevoServicio().reportar(5, { evento: 'VERIFICADA' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('FALLO pasa a NECESITA_AYUDA', async () => {
      fila = { ...filaBase, estado: 'EN_CURSO_AUTO' };
      const r = await nuevoServicio().reportar(5, { evento: 'FALLO', motivo: 'Fallaron los tests' });
      expect(r.estado).toBe('NECESITA_AYUDA');
    });

    it('si el estado cambió justo antes de guardar, responde 403 y no fusiona', async () => {
      fila = { ...filaBase, estado: 'EN_CURSO_AUTO' };
      cambiadasPorUpdate = 0;
      prisma.$executeRawUnsafe.mockImplementationOnce(() => Promise.resolve(0));
      await expect(
        nuevoServicio().reportar(5, { evento: 'LISTA_PARA_FUSIONAR' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
