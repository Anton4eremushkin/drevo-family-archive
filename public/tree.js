const CARD_W = 224;
const CARD_H = 124;
const GAP_X = 58;
const GAP_Y = 100;

export function calculateLayout(persons, relationships) {
  const ids = new Set(persons.map((p) => p.id));
  const parents = relationships.filter((r) => r.type === 'parent' && ids.has(r.person_from_id) && ids.has(r.person_to_id));
  const incoming = new Map(persons.map((p) => [p.id, 0]));
  const children = new Map(persons.map((p) => [p.id, []]));
  for (const rel of parents) {
    incoming.set(rel.person_to_id, incoming.get(rel.person_to_id) + 1);
    children.get(rel.person_from_id).push(rel.person_to_id);
  }
  const levels = new Map(persons.map((p) => [p.id, 0]));
  const queue = persons.filter((p) => incoming.get(p.id) === 0).map((p) => p.id);
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    for (const child of children.get(id)) {
      levels.set(child, Math.max(levels.get(child), levels.get(id) + 1));
      incoming.set(child, incoming.get(child) - 1);
      if (incoming.get(child) === 0) queue.push(child);
    }
  }
  const groups = new Map();
  for (const person of persons) {
    const level = levels.get(person.id);
    if (!groups.has(level)) groups.set(level, []);
    groups.get(level).push(person);
  }
  const maxCount = Math.max(1, ...[...groups.values()].map((g) => g.length));
  const width = Math.max(760, maxCount * (CARD_W + GAP_X) + 100);
  const positions = new Map();
  for (const [level, group] of [...groups].sort(([a], [b]) => a - b)) {
    group.sort((a, b) => (a.birth_date || '9999').localeCompare(b.birth_date || '9999') || a.id - b.id);
    const ordered = [];
    const used = new Set();
    for (const person of group) {
      if (used.has(person.id)) continue;
      ordered.push(person); used.add(person.id);
      const spouseIds = relationships.filter((r) => r.type === 'spouse' && (r.person_from_id === person.id || r.person_to_id === person.id)).map((r) => r.person_from_id === person.id ? r.person_to_id : r.person_from_id);
      for (const spouse of group.filter((p) => spouseIds.includes(p.id) && !used.has(p.id))) { ordered.push(spouse); used.add(spouse.id); }
    }
    const rowWidth = ordered.length * CARD_W + Math.max(0, ordered.length - 1) * GAP_X;
    ordered.forEach((person, index) => positions.set(person.id, { x:(width - rowWidth) / 2 + index * (CARD_W + GAP_X), y:60 + level * (CARD_H + GAP_Y) }));
  }
  const maxLevel = Math.max(0, ...levels.values());
  return { positions, width, height:Math.max(520, 120 + (maxLevel + 1) * (CARD_H + GAP_Y)), cardWidth:CARD_W, cardHeight:CARD_H };
}

export function escapeHtml(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}

function linePath(a, b, type) {
  if (type !== 'parent') return `M ${a.x + CARD_W / 2} ${a.y + CARD_H / 2} L ${b.x + CARD_W / 2} ${b.y + CARD_H / 2}`;
  const sx = a.x + CARD_W / 2, sy = a.y + CARD_H;
  const ex = b.x + CARD_W / 2, ey = b.y;
  const middle = (sy + ey) / 2;
  return `M ${sx} ${sy} C ${sx} ${middle}, ${ex} ${middle}, ${ex} ${ey}`;
}

export function mountTree(container, data, { onSelect, selectedId, filter = '', view, onZoom } = {}) {
  const filtered = data.persons.filter((p) => (p.full_name || '').toLowerCase().includes(filter.trim().toLowerCase()));
  const visible = new Set(filtered.map((p) => p.id));
  const relations = data.relationships.filter((r) => visible.has(r.person_from_id) && visible.has(r.person_to_id));
  const layout = calculateLayout(filtered, relations);
  const scene = document.createElement('div');
  scene.className = 'tree-scene';
  scene.style.width = layout.width + 'px';
  scene.style.height = layout.height + 'px';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('tree-lines');
  svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = relations.map((rel) => `<path class="tree-line tree-line--${rel.type}" d="${linePath(layout.positions.get(rel.person_from_id), layout.positions.get(rel.person_to_id), rel.type)}"/>`).join('');
  scene.append(svg);
  for (const person of filtered) {
    const position = layout.positions.get(person.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'person-node' + (person.id === selectedId ? ' is-selected' : '');
    button.dataset.nodeId = person.id;
    button.setAttribute('aria-pressed', String(person.id === selectedId));
    button.style.left = position.x + 'px';
    button.style.top = position.y + 'px';
    button.style.setProperty('--person-color', person.accent_color || '#0f5a47');
    const initials = (person.first_name?.[0] || '') + (person.last_name?.[0] || '');
    const years = person.birth_date?.slice(0,4) || 'Дата неизвестна';
    const death = person.life_status === 'deceased' ? ' — ' + (person.death_date?.slice(0,4) || '?') : '';
    button.innerHTML = `<span class="person-node__avatar" aria-hidden="true">${escapeHtml(initials.toUpperCase())}</span><span class="person-node__copy"><strong>${escapeHtml(person.full_name)}</strong><small>${escapeHtml(years + death)}</small><em>${escapeHtml(person.occupation || '')}</em></span>`;
    button.onclick = () => onSelect?.(person);
    scene.append(button);
  }
  container.replaceChildren(scene);
  let scale = view?.scale || .8;
  let x = view?.x || 0;
  let y = view?.y || 0;
  const apply = () => {
    scene.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    onZoom?.(Math.round(scale * 100));
  };
  const fit = () => {
    scale = Math.min(1, (container.clientWidth - 32) / layout.width, (container.clientHeight - 32) / layout.height);
    scale = Math.max(.08, scale);
    x = (container.clientWidth - layout.width * scale) / 2;
    y = (container.clientHeight - layout.height * scale) / 2;
    apply();
  };
  const zoom = (value, mx = container.clientWidth / 2, my = container.clientHeight / 2) => {
    const previous = scale;
    scale = Math.max(.08, Math.min(2, value));
    x = mx - (mx - x) * scale / previous;
    y = my - (my - y) * scale / previous;
    apply();
  };
  if (view) apply(); else fit();
  let start = null;
  container.onpointerdown = (event) => {
    if (event.target.closest('button, a')) return;
    start = { px:event.clientX, py:event.clientY, x, y };
    container.setPointerCapture(event.pointerId);
    container.classList.add('is-dragging');
  };
  container.onpointermove = (event) => {
    if (!start) return;
    x = start.x + event.clientX - start.px;
    y = start.y + event.clientY - start.py;
    apply();
  };
  const release = () => { start = null; container.classList.remove('is-dragging'); };
  container.onpointerup = release;
  container.onpointercancel = release;
  container.onwheel = (event) => {
    event.preventDefault();
    const rect = container.getBoundingClientRect();
    zoom(scale * (event.deltaY > 0 ? .9 : 1.1), event.clientX - rect.left, event.clientY - rect.top);
  };
  container.onkeydown = (event) => {
    if (event.target !== container) return;
    const actions = { ArrowLeft:()=>{ x+=50; apply(); }, ArrowRight:()=>{ x-=50; apply(); }, ArrowUp:()=>{ y+=50; apply(); }, ArrowDown:()=>{ y-=50; apply(); }, '+':()=>zoom(scale*1.2), '=':()=>zoom(scale*1.2), '-':()=>zoom(scale/1.2), '0':fit };
    if (actions[event.key]) { event.preventDefault(); actions[event.key](); }
  };
  const resize = new ResizeObserver(() => { if (container.clientWidth) apply(); });
  resize.observe(container);
  return {
    zoomIn:()=>zoom(scale*1.2), zoomOut:()=>zoom(scale/1.2), fit,
    getView:()=>({ scale, x, y }),
    select(id) {
      scene.querySelectorAll('[data-node-id]').forEach((el) => {
        const selected = Number(el.dataset.nodeId) === id;
        el.classList.toggle('is-selected', selected);
        el.setAttribute('aria-pressed', String(selected));
      });
    },
    dispose:() => {
      resize.disconnect();
      container.onpointerdown = null;
      container.onpointermove = null;
      container.onpointerup = null;
      container.onpointercancel = null;
      container.onwheel = null;
      container.onkeydown = null;
    }
  };
}
