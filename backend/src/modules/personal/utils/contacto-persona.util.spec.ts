import { PadronService } from '../padron/padron.service';
import { GuardiaFichaPersonalService } from '../services/guardia-ficha-personal.service';
import { completarListado } from './contacto-persona.util';

// Base en memoria de una sola persona: lo que importa es que ningún guardado borre un dato que nadie cambió.
function base(inicial: { padron?: any; ficha?: any; contacto?: string }) {
  const persona = {
    id: 1, nombre: 'EJEMPLO Uno', cedula: '0900000001', cargo: 'Guardia', areaOrg: 'SEGURIDAD',
    fechaIngreso: null, ultimoEntrenamiento: null, entrenamientoVence: null,
    correo: null, telefono: null, ...inicial.padron,
  };
  let ficha: any = inicial.ficha
    ? { cedula: persona.cedula, email: null, telefono: null, ...inicial.ficha }
    : null;
  let contacto = inicial.contacto ? { email: inicial.contacto } : null;
  const aplica = (destino: any, data: any) =>
    Object.entries(data).forEach(([k, v]) => v !== undefined && (destino[k] = v));
  const prisma: any = {
    $queryRaw: jest.fn(async (sql: TemplateStringsArray) =>
      sql.join('?').includes('COALESCE("claveRrhh"') ? [{ clave: persona.cedula }] : [{ ...persona }],
    ),
    // Solo las dos escrituras de contacto; el resto de SQL del padrón no interesa aquí.
    $executeRaw: jest.fn(async (sql: TemplateStringsArray, ...v: any[]) => {
      const q = sql.join('?');
      if (q.includes('"correo" = CASE WHEN ?') && !q.includes('"nombre"')) {
        if (v[0]) persona.correo = v[1];
        if (v[2]) persona.telefono = v[3];
      } else if (q.includes('"nombre" = ?')) {
        // edición del padrón: valores intercalados (bandera, valor)
        if (v[1]) persona.telefono = v[2];
        if (v[3]) persona.correo = v[4];
      } else if (q.includes('COALESCE(NULLIF')) {
        persona.correo = persona.correo || v[0];
        persona.telefono = persona.telefono || v[1];
      }
    }),
    guardiaFichaPersonal: {
      findUnique: jest.fn(async () => (ficha ? { ...ficha } : null)),
      update: jest.fn(async ({ data }: any) => aplica(ficha, data)),
      upsert: jest.fn(async ({ create, update }: any) => {
        if (ficha) aplica(ficha, update);
        else ficha = { email: null, telefono: null, ...create };
        return { ...ficha };
      }),
    },
    administrativeStaffFicha: { findUnique: jest.fn(async () => null) },
    guardiaContacto: {
      findUnique: jest.fn(async () => contacto),
      upsert: jest.fn(async ({ create }: any) => (contacto = { email: create.email })),
      deleteMany: jest.fn(async () => (contacto = null)),
    },
  };
  const fichas = new GuardiaFichaPersonalService(
    prisma,
    { isActivo: jest.fn(async () => true) } as any,
    { findAll: jest.fn(async () => []) } as any,
  );
  const padron = new PadronService(prisma, {} as any, {} as any);
  return {
    fichas,
    padron,
    estado: () => ({
      padron: [persona.correo, persona.telefono],
      ficha: ficha && [ficha.camposPersonalizados?.email, ficha.camposPersonalizados?.telefono],
      contacto: contacto?.email ?? null,
    }),
  };
}

const actor = { userId: 1, companyId: 1 } as any;
const CED = '0900000001';
const conFicha = { camposPersonalizados: { email: 'a@ejemplo.com', telefono: '099' } };

describe('contacto único: ningún guardado borra ni pisa lo que nadie cambió', () => {
  it('desde Operaciones sin permiso de RRHH: enviar vacío cuando ya estaba vacío no toca la ficha ni Cumplimiento', async () => {
    const b = base({ ficha: conFicha, contacto: 'a@ejemplo.com' });
    await b.padron.editar(actor, 1, { correo: null, telefono: null });
    expect(b.estado()).toEqual({ padron: [null, null], ficha: ['a@ejemplo.com', '099'], contacto: 'a@ejemplo.com' });
  });

  it('quitar a propósito en el listado sí borra en todos', async () => {
    const b = base({ padron: { correo: 'a@ejemplo.com', telefono: '099' }, ficha: conFicha, contacto: 'a@ejemplo.com' });
    await b.padron.editar(actor, 1, { correo: null, telefono: '099' });
    expect(b.estado()).toEqual({ padron: [null, '099'], ficha: ['', '099'], contacto: null });
  });

  it('guardar la ficha tal como se ve no cambia nada en ningún lugar', async () => {
    const b = base({ padron: { correo: 'n@ejemplo.com' }, ficha: conFicha, contacto: 'c@ejemplo.com' });
    const antes = b.estado();
    const vista = (await b.fichas.get(1, CED)).camposPersonalizados;
    await b.fichas.upsert(1, CED, { camposPersonalizados: { ...vista } });
    expect(b.estado()).toEqual(antes);
  });

  it('quitar el correo en la ficha, aunque solo venga del respaldo, lo borra', async () => {
    const b = base({ ficha: conFicha, contacto: 'a@ejemplo.com' });
    await b.fichas.upsert(1, CED, { camposPersonalizados: { email: '', telefono: '099' } });
    expect(b.estado()).toEqual({ padron: [null, null], ficha: ['', '099'], contacto: null });
  });

  it('cambiar el teléfono en la ficha no toca el correo', async () => {
    const b = base({ padron: { correo: 'a@ejemplo.com' }, ficha: conFicha, contacto: 'a@ejemplo.com' });
    await b.fichas.upsert(1, CED, { camposPersonalizados: { email: 'a@ejemplo.com', telefono: '088' } });
    expect(b.estado()).toEqual({ padron: ['a@ejemplo.com', '088'], ficha: ['a@ejemplo.com', '088'], contacto: 'a@ejemplo.com' });
  });

  it('al contratar completa el listado solo donde está vacío', async () => {
    const b = base({ padron: { telefono: '077' } });
    await completarListado((b.padron as any).prisma, 1, CED, { correo: 'post@ejemplo.com', telefono: '066' });
    expect(b.estado().padron).toEqual(['post@ejemplo.com', '077']);
  });
});
