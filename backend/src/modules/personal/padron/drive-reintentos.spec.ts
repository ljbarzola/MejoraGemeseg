import { ErrorLecturaDrive, Limitador, clasificarErrorDrive, conReintentos, esperaDeReintento } from './drive-reintentos';

const error = (status: number, extra: Record<string, unknown> = {}) => Object.assign(new Error(`HTTP ${status}`), { response: { status, headers: {}, ...extra } });

describe('drive-reintentos', () => {
  it('clasifica los errores de Drive', () => {
    expect(clasificarErrorDrive(error(429))).toMatchObject({ tipo: 'LIMITE', reintentable: true });
    expect(clasificarErrorDrive(error(503))).toMatchObject({ tipo: 'SERVIDOR', reintentable: true });
    expect(clasificarErrorDrive(error(403, { data: { error: { errors: [{ reason: 'userRateLimitExceeded' }] } } }))).toMatchObject({ tipo: 'LIMITE', reintentable: true });
    expect(clasificarErrorDrive(error(403, { data: { error: { errors: [{ reason: 'forbidden' }] } } }))).toMatchObject({ tipo: 'SIN_ACCESO', reintentable: false });
    expect(clasificarErrorDrive(error(404))).toMatchObject({ tipo: 'NO_EXISTE', reintentable: false });
    expect(clasificarErrorDrive(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toMatchObject({ tipo: 'RED', reintentable: true });
    expect(clasificarErrorDrive(new Error('otra cosa'))).toMatchObject({ tipo: 'OTRO', reintentable: false });
  });

  it('respeta Retry-After y no pasa del tope', () => {
    expect(esperaDeReintento(1, { baseMs: 1000, topeMs: 32000, azar: () => 0 }, 5000)).toBe(5000);
    expect(esperaDeReintento(10, { baseMs: 1000, topeMs: 32000, azar: () => 1 })).toBe(32000);
    expect(esperaDeReintento(2, { baseMs: 1000, topeMs: 32000, azar: () => 0 })).toBe(2000);
  });

  it('reintenta 429 con espera y termina bien', async () => {
    let n = 0;
    const esperas: number[] = [];
    const r = await conReintentos(
      async () => {
        if (++n < 3) throw error(429);
        return 'ok';
      },
      { maxIntentos: 6, baseMs: 10, topeMs: 100, esperar: async (ms) => void esperas.push(ms), azar: () => 0 },
    );
    expect(r).toBe('ok');
    expect(esperas).toEqual([10, 20]);
  });

  it('no reintenta un 403 de permisos y lo informa como sin acceso', async () => {
    let n = 0;
    await expect(
      conReintentos(
        async () => {
          n++;
          throw error(403, { data: { error: { errors: [{ reason: 'forbidden' }] } } });
        },
        { maxIntentos: 6, baseMs: 1, topeMs: 1, esperar: async () => undefined },
      ),
    ).rejects.toMatchObject({ tipo: 'SIN_ACCESO' });
    expect(n).toBe(1);
  });

  it('se rinde tras los intentos y avisa con el tipo del error', async () => {
    let n = 0;
    await expect(
      conReintentos(
        async () => {
          n++;
          throw error(503);
        },
        { maxIntentos: 3, baseMs: 1, topeMs: 1, esperar: async () => undefined },
      ),
    ).rejects.toBeInstanceOf(ErrorLecturaDrive);
    expect(n).toBe(3);
  });

  it('el limitador nunca pasa de N tareas a la vez', async () => {
    const lim = new Limitador(3);
    let activas = 0;
    let pico = 0;
    await Promise.all(
      Array.from({ length: 20 }, () =>
        lim.ejecutar(async () => {
          activas++;
          pico = Math.max(pico, activas);
          await new Promise((r) => setTimeout(r, 2));
          activas--;
        }),
      ),
    );
    expect(pico).toBe(3);
  });
});
