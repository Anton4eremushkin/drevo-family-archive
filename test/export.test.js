import test from 'node:test';
import assert from 'node:assert/strict';
import { exportGedcom } from '../src/export.js';
import { treeSvg } from '../public/export.js';

test('экспорты сохраняют персон и экранируют XML', () => {
  const tree = { title: 'Семья <Тест>', persons: [
    { id: 1, first_name: 'Анна <&"', last_name: 'Тест', birth_date: '1941-11-27' },
    { id: 2, first_name: 'Сын', last_name: 'Тест', birth_date: '1964' }
  ], relationships: [{ type: 'parent', person_from_id: 1, person_to_id: 2 }] };
  const ged = exportGedcom(tree);
  assert.match(ged, /27 NOV 1941/);
  assert.match(ged, /1 CHIL @I2@/);
  assert.match(ged, /1 FAMC @F1@/);
  assert.match(ged, /0 TRLR/);
  const svg = treeSvg(tree);
  assert.match(svg, /&lt;&amp;&quot;/);
  assert.doesNotMatch(svg, /Анна <&/);
});
