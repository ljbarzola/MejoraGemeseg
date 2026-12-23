import {
  asegurarSeccionCacaoPagos,
  MIGRACION_CACAO_PAGOS,
  SQL_EMPRESAS_CACAO_PAGOS,
  SQL_PERMISOS_CACAO_PAGOS,
  SQL_PERMISOS_CACAO_PAGOS_SIN_FILA,
} from './cacao-pagos-seccion.schema';

function montar(filasMarcadas: number) {
  const ejecutadas: { sql: string; valores: unknown[] }[] = [];
  const ejecutor = {
    $executeRawUnsafe: jest.fn((sql: string, ...valores: unknown[]) => {
      ejecutadas.push({ sql, valores });
      return Promise.resolve(sql.includes('INSERT INTO "MigracionDatos"') ? filasMarcadas : 0);
    }),
    $transaction: jest.fn(),
  };
  ejecutor.$transaction.mockImplementation((fn: (tx: typeof ejecutor) => Promise<boolean>) => fn(ejecutor));
  return { ejecutor, ejecutadas };
}

describe('asegurarSeccionCacaoPagos', () => {
  it('la primera vez enciende CACAO_PAGOS y copia el nivel de CACAO a cada persona', async () => {
    const { ejecutor, ejecutadas } = montar(1);
    await expect(asegurarSeccionCacaoPagos(ejecutor)).resolves.toBe(true);
    const sqls = ejecutadas.map((e) => e.sql);
    expect(sqls).toContain(SQL_EMPRESAS_CACAO_PAGOS);
    expect(sqls).toContain(SQL_PERMISOS_CACAO_PAGOS);
    expect(sqls).toContain(SQL_PERMISOS_CACAO_PAGOS_SIN_FILA);
    const marca = ejecutadas.find((e) => e.sql.includes('INSERT INTO "MigracionDatos"'));
    expect(marca?.valores).toEqual([MIGRACION_CACAO_PAGOS]);
  });

  it('si ya se hizo, no toca nada más', async () => {
    const { ejecutor, ejecutadas } = montar(0);
    await expect(asegurarSeccionCacaoPagos(ejecutor)).resolves.toBe(false);
    expect(ejecutadas.map((e) => e.sql)).not.toContain(SQL_PERMISOS_CACAO_PAGOS);
  });

  it('solo inserta filas nuevas: nunca modifica ni borra', () => {
    for (const sql of [SQL_EMPRESAS_CACAO_PAGOS, SQL_PERMISOS_CACAO_PAGOS, SQL_PERMISOS_CACAO_PAGOS_SIN_FILA]) {
      expect(sql).toMatch(/ON CONFLICT .* DO NOTHING/);
      expect(sql).not.toMatch(/UPDATE|DELETE/i);
    }
  });
});
