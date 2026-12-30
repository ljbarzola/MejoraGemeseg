import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluar } from './riesgo-alto.mjs';

test('un cambio de pantalla sin nada sensible no es de riesgo alto', () => {
  const r = evaluar(['frontend/src/pages/sistemas/MejoraContinuaPage.tsx'], '+const a = 1;\n');
  assert.equal(r.riesgoAlto, false);
  assert.equal(r.tocaCompuertas, false);
});

test('una columna nueva o el esquema de base de datos es riesgo alto', () => {
  const r = evaluar(['backend/prisma/schema.prisma', 'backend/src/prisma/user-phone.schema.ts'], '');
  assert.equal(r.riesgoAlto, true);
  assert.ok(r.motivos.some((m) => m.includes('esquema')));
});

test('detecta borrados y correos en las líneas nuevas, no en las quitadas', () => {
  const diff = ['--- a/x.ts', '+++ b/x.ts', '-this.mail.sendMail(a)', '+await prisma.x.deleteMany({})', '+this.mail.sendMail(b)'].join('\n');
  const r = evaluar(['backend/src/modules/x/x.service.ts'], diff);
  assert.ok(r.motivos.some((m) => m.includes('deleteMany')));
  assert.ok(r.motivos.some((m) => m.includes('correos')));
});

test('tocar .github marca que el PR cambia las reglas que lo aprueban', () => {
  const r = evaluar(['.github/workflows/compuertas.yml'], '');
  assert.equal(r.tocaCompuertas, true);
});
