import { planDeCarga } from './plan-cuentas-carga.util';
import type { CuentaExistente } from './plan-cuentas.util';

// Formato del archivo que se carga (columnas extra como «nivel» o «en_pantalla_plan» se ignoran).
const CSV = [
  'codigo,nombre,tipo,nivel,padre,es_grupo,es_movimiento,clase_codigo,en_pantalla_plan',
  '"1","ACTIVOS","ACTIVO","1","","true","false","","false"',
  '"1.01","ACTIVO CORRIENTE","ACTIVO","2","1","true","false","","false"',
  '"1.01.01","CAJA","ACTIVO","3","1.01","false","true","C","true"',
  '"5","GASTOS","COSTOS_GASTOS","1","","true","false","",""',
  '"5.01","SUELDOS","COSTOS_GASTOS","2","5","false","true","",""',
].join('\n');
const buf = (t: string) => Buffer.from(t, 'utf8');

const ex = (id: number, codigo: string, extra: Partial<CuentaExistente> = {}): CuentaExistente => ({
  id, codigo, nombre: codigo, tipo: 'ACTIVO', padreId: null, esGrupo: true, activa: true, clase: null, ...extra,
});

describe('planDeCarga', () => {
  it('en una empresa vacía crea todas, el padre antes que sus hijas y con su nivel', async () => {
    const p = await planDeCarga(buf(CSV), []);
    expect(p.errores).toEqual([]);
    expect(p.altas.map((a) => a.codigo)).toEqual(['1', '1.01', '1.01.01', '5', '5.01']);
    expect(p.altas.map((a) => a.nivel)).toEqual([1, 2, 3, 1, 2]);
    expect(p.altas.find((a) => a.codigo === '1.01.01')).toMatchObject({ esGrupo: false, clase: 'C', padre: '1.01', tipo: 'ACTIVO' });
    expect(p.altas.find((a) => a.codigo === '5.01')?.tipo).toBe('COSTOS_GASTOS');
    expect(p.iguales).toBe(0);
    expect(p.distintas).toEqual([]);
  });

  it('es idempotente: con todo ya cargado no crea nada', async () => {
    const primera = await planDeCarga(buf(CSV), []);
    const cargadas: CuentaExistente[] = primera.altas.map((a, i) => ({
      id: i + 1, codigo: a.codigo, nombre: a.nombre, tipo: a.tipo, padreId: null, esGrupo: a.esGrupo, activa: a.activa, clase: a.clase,
    }));
    const porCodigo = new Map(cargadas.map((c) => [c.codigo, c.id]));
    primera.altas.forEach((a, i) => { cargadas[i].padreId = a.padre ? porCodigo.get(a.padre)! : null; });
    const segunda = await planDeCarga(buf(CSV), cargadas);
    expect(segunda.altas).toEqual([]);
    expect(segunda.iguales).toBe(5);
    expect(segunda.errores).toEqual([]);
  });

  it('solo completa lo que falta: lo que ya existe con otro nombre no se toca, solo se informa', async () => {
    const existentes = [ex(10, '1', { nombre: 'MI ACTIVO PROPIO' })];
    const p = await planDeCarga(buf(CSV), existentes);
    expect(p.altas.map((a) => a.codigo)).toEqual(['1.01', '1.01.01', '5', '5.01']);
    expect(p.distintas).toHaveLength(1);
    expect(p.distintas[0].codigo).toBe('1');
    // Las nuevas cuelgan de la cuenta existente y su nivel parte de ella.
    expect(p.altas[0].nivel).toBe(2);
    expect(p.altas[1].nivel).toBe(3);
  });

  it('una fila con error se informa y no frena a las demás', async () => {
    const malo = CSV + '\n"9.99.01","HUERFANA","ACTIVO","3","9.99","false","true","",""';
    const p = await planDeCarga(buf(malo), []);
    expect(p.altas).toHaveLength(5);
    expect(p.errores).toHaveLength(1);
    expect(p.errores[0].codigo).toBe('9.99.01');
  });

  it('nunca produce cambios destructivos: el resultado solo trae altas, sin desactivar ni borrar', async () => {
    const existentes = [ex(1, '1'), ex(2, '1.01', { padreId: 1 }), ex(3, '7.77', { esGrupo: false })];
    const p = await planDeCarga(buf(CSV), existentes);
    expect(p.altas.every((a) => a.activa)).toBe(true);
    expect(p.altas.map((a) => a.codigo)).not.toContain('7.77');
  });
});
