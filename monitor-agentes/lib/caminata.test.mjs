import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rutaPorPasillo, puntoEn, largo, suavizar, avance } from '../../frontend/src/components/sistemas/oficina/dibujo/caminata.js';

const sala = (area, x, y) => ({ area, x, y, ancho: 260, alto: 180 });
const A = sala('Ventas', 16, 18);
const B = sala('Cacao', 292, 216); // otra fila y otra columna
const asientoA = { x: 60, y: 130 };
const asientoB = { x: 340, y: 330 };

test('cambio de sala: sale por la puerta, va por el pasillo y termina en el asiento', () => {
  const r = rutaPorPasillo(asientoA, A, asientoB, B);
  assert.deepEqual(r[0], asientoA);
  assert.deepEqual(r.at(-1), asientoB);
  // Tramos rectos (sin diagonales a través de las paredes).
  for (let i = 1; i < r.length; i++) assert.ok(r[i].x === r[i - 1].x || r[i].y === r[i - 1].y);
  assert.ok(r.some((p) => p.y === A.y + A.alto + 9));
  assert.ok(r.some((p) => p.y === B.y + B.alto + 9));
});

test('redirigido desde un pasillo, va al destino final sin volver al origen', () => {
  const enPasillo = { x: 200, y: A.y + A.alto + 9 };
  const r = rutaPorPasillo(enPasillo, undefined, asientoB, B);
  assert.deepEqual(r[0], enPasillo);
  assert.deepEqual(r.at(-1), asientoB);
  assert.ok(largo(r) < largo(rutaPorPasillo(asientoA, A, asientoB, B)));
});

test('puntoEn recorre de principio a fin y dice hacia dónde mira', () => {
  const r = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
  assert.deepEqual(puntoEn(r, 0.25), { x: 5, y: 0, lado: 1 });
  assert.deepEqual(puntoEn(r, 2), { x: 10, y: 10, lado: 0 });
});

test('no cruza una sala ancha: busca una calle libre entre columnas y entra por la puerta dibujada', () => {
  const ancha = { area: 'Coordinación', x: 16, y: 414, ancho: 536, alto: 180, puerta: 284 };
  const C = sala('Sistemas', 568, 216);
  const salas = [A, { ...sala('Operaciones', 292, 18) }, B, C, ancha];
  const r = rutaPorPasillo(asientoA, A, { x: 300, y: 500 }, ancha, { salas, pasillo: 15, calle: 13 });
  for (let i = 1; i < r.length; i++) {
    const [p, q] = [r[i - 1], r[i]];
    if (p.x !== q.x) continue; // solo tramos verticales fuera de la sala de origen y destino
    const cruza = salas.filter((s) => s !== A && s !== ancha).some((s) => p.x > s.x && p.x < s.x + s.ancho && Math.min(p.y, q.y) < s.y + s.alto && Math.max(p.y, q.y) > s.y);
    assert.ok(!cruza, `el tramo en x=${p.x} cruza una sala`);
  }
  assert.ok(r.some((p) => p.x === 284 && p.y === ancha.y + ancha.alto + 15), 'entra por la puerta de la sala ancha');
});

test('suavizar redondea las esquinas sin mover el inicio ni el final', () => {
  const r = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  const s = suavizar(r, 10);
  assert.deepEqual(s[0], r[0]);
  assert.deepEqual(s.at(-1), r.at(-1));
  assert.ok(s.length > r.length);
  assert.ok(largo(s) < largo(r));
});

test('avance arranca y frena suave, y llega completo', () => {
  assert.equal(avance(0).hecho, 0);
  assert.equal(avance(1).hecho, 1);
  assert.ok(avance(0.05).hecho < 0.05);
  assert.ok(Math.abs(avance(0.5).hecho - 0.5) < 1e-9);
  assert.equal(avance(0.5).ritmo, 1);
});
