import { calculateLayout } from './tree.js?v=2';

function xml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
}

export function treeSvg(tree) {
  const layout = calculateLayout(tree.persons, tree.relationships);
  const lines = tree.relationships.map((rel) => {
    const a = layout.positions.get(rel.person_from_id);
    const b = layout.positions.get(rel.person_to_id);
    if (!a || !b) return '';
    return `<path d="M ${a.x + 107} ${a.y + 63} L ${b.x + 107} ${b.y + 63}" fill="none" stroke="${rel.type === 'spouse' ? '#b18d49' : '#789489'}" stroke-width="3" ${rel.type === 'parent' ? '' : 'stroke-dasharray="8 5"'} />`;
  }).join('');
  const nodes = tree.persons.map((person) => {
    const { x, y } = layout.positions.get(person.id);
    const name = [person.first_name, person.middle_name, person.last_name].filter(Boolean);
    return `<g transform="translate(${x} ${y})"><rect width="214" height="126" rx="12" fill="#fffdf8" stroke="#b6c9bf"/><text x="16" y="31" font-family="Arial" font-size="14" fill="#082f27">${name.map((part, i) => `<tspan x="16" dy="${i ? 21 : 0}">${xml(part.length > 23 ? part.slice(0, 22) + '…' : part)}</tspan>`).join('')}<tspan x="16" y="110" font-size="12" fill="#64706b">${xml(person.birth_date || '?')}${person.death_date ? ' — ' + xml(person.death_date) : ''}</tspan></text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${xml(tree.title)}"><rect width="100%" height="100%" fill="#eef1ed"/>${lines}${nodes}</svg>`;
}
