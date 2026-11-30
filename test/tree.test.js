import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLayout } from '../public/tree.js';

test('раскладка помещает ребёнка ниже родителя', () => {
  const persons = [{ id: 1, birth_date: '1950' }, { id: 2, birth_date: '1980' }];
  const layout = calculateLayout(persons, [{ person_from_id: 1, person_to_id: 2, type: 'parent' }]);
  assert.ok(layout.positions.get(2).y > layout.positions.get(1).y);
});

test('раскладка дает каждой персоне отдельную позицию', () => {
  const persons = Array.from({ length: 8 }, (_, index) => ({ id: index + 1, birth_date: `${1940 + index}` }));
  const layout = calculateLayout(persons, []);
  const positions = [...layout.positions.values()].map(({ x, y }) => `${x}:${y}`);
  assert.equal(new Set(positions).size, persons.length);
  assert.ok(layout.width >= 900);
});

test('длинная цепочка поколений и старые циклические данные обрабатываются за конечное время', () => {
  const persons=Array.from({length:500},(_,i)=>({id:i+1}));
  const relationships=persons.slice(1).map((p,i)=>({type:'parent',person_from_id:i+1,person_to_id:p.id}));
  const layout=calculateLayout(persons,relationships);
  assert.ok(layout.positions.get(500).y>layout.positions.get(499).y);
  assert.ok(layout.height>layout.positions.get(500).y+layout.cardHeight);
  const cycle=calculateLayout(persons.slice(0,2),[{type:'parent',person_from_id:1,person_to_id:2},{type:'parent',person_from_id:2,person_to_id:1}]);
  assert.equal(cycle.positions.size,2);
});
