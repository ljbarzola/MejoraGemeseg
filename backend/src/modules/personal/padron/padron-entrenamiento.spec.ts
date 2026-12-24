import { PadronPerfilService } from './padron-perfil.service';
import { cuentaEntrenamientoPorDefecto } from './padron.util';

describe('Cuenta para entrenamiento', () => {
  it('valores iniciales por cargo; los desconocidos siguen a su área', () => {
    for (const c of ['Guardia', 'Supervisor', 'Custodio', 'Jefe de operaciones']) {
      expect(cuentaEntrenamientoPorDefecto(c, 'ADMINISTRATIVO')).toBe(true);
    }
    for (const c of ['Administrativo', 'GERENCIA', ' Coordinador ']) {
      expect(cuentaEntrenamientoPorDefecto(c, 'SEGURIDAD')).toBe(false);
    }
    expect(cuentaEntrenamientoPorDefecto('Escolta', 'SEGURIDAD')).toBe(true);
    expect(cuentaEntrenamientoPorDefecto('Contador', 'ADMINISTRATIVO')).toBe(false);
    expect(cuentaEntrenamientoPorDefecto(null, 'SEGURIDAD')).toBe(true);
    expect(cuentaEntrenamientoPorDefecto('', 'ADMINISTRATIVO')).toBe(false);
  });

  it('las tarjetas de entrenamiento y niveles no incluyen a quien no cuenta (ni como «Sin dato»)', async () => {
    const persona = (id: number, cargo: string, cuentaEntrenamiento: boolean, entrenamientoVence: string | null) => ({
      id, nombre: `EJEMPLO ${id}`, cedula: null, clave: `ID-P${id}`, cargo, areaOrg: 'ADMINISTRATIVO', cuentaEntrenamiento,
      entrenamientoVence, nivelI: null, nivelII: null, activo: true, puestos: [], asignacion: null, provincia: null,
      fechaIngreso: '2025-01-01', fechaSalida: null, motivoSalidaId: null,
    });
    const personas = [
      persona(1, 'Gerencia', false, '2020-01-01'),
      persona(2, 'Administrativo', false, null),
      persona(3, 'Jefe de operaciones', true, null),
      persona(4, 'Supervisor', true, '2020-01-01'),
    ];
    const prisma = { asignacionGuardia: { findMany: async () => [] }, $queryRaw: async () => [] };
    const service = new PadronPerfilService(prisma as never, { listar: async () => ({ personas }) } as never, { listarMotivos: async () => [] } as never);
    const r = await service.perfil(1, {});
    const tarjeta = (k: string) => r.tarjetas.find((t) => t.clave === k)!;

    expect(tarjeta('entrenamiento')).toMatchObject({ total: 2, filas: [{ etiqueta: 'Vencido', cantidad: 1 }, { etiqueta: 'Sin dato', cantidad: 1 }] });
    expect(tarjeta('niveles')).toMatchObject({ total: 2, filas: [{ etiqueta: 'Sin dato', cantidad: 2 }] });
    // El resto de cifras no cambia.
    expect(tarjeta('cargo').total).toBe(4);
    expect(r.resumen.personas).toBe(4);
    expect(r.resumen.entrenamientoVencido).toBe(1);
    expect(r.personas.find((p) => p.id === 1)).toMatchObject({ entrenamiento: 'No aplica', entrenamientoVence: null });
  });
});
