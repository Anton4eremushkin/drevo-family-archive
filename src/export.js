function clean(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').replace(/@/g, '@@');
}

function gedDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  return [day && Number(day), month && months[Number(month) - 1], year].filter(Boolean).join(' ');
}

export function exportGedcom(tree) {
  const families = new Map();
  const addFamily = (parents, child) => {
    const key = [...parents].sort((a, b) => a - b).join('-');
    if (!families.has(key)) families.set(key, { id: families.size + 1, parents, children: [] });
    if (child) families.get(key).children.push(child);
  };
  for (const person of tree.persons) {
    const parents = tree.relationships.filter((r) => r.type === 'parent' && r.person_to_id === person.id).map((r) => r.person_from_id);
    if (parents.length) addFamily(parents, person.id);
  }
  for (const rel of tree.relationships.filter((r) => r.type === 'spouse')) addFamily([rel.person_from_id, rel.person_to_id]);
  const lines = ['0 HEAD', '1 SOUR ONLINE_FAMILY_TREE', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8'];
  for (const person of tree.persons) {
    lines.push(`0 @I${person.id}@ INDI`, `1 NAME ${clean([person.first_name, person.middle_name].filter(Boolean).join(' '))} /${clean(person.last_name).replaceAll('/', '')}/`);
    if (person.gender === 'male' || person.gender === 'female') lines.push(`1 SEX ${person.gender === 'male' ? 'M' : 'F'}`);
    for (const [tag, date, place] of [['BIRT', person.birth_date, person.birth_place], ['DEAT', person.death_date, person.death_place]]) {
      if (date || place) {
        lines.push('1 ' + tag);
        if (date) lines.push('2 DATE ' + gedDate(date));
        if (place) lines.push('2 PLAC ' + clean(place));
      }
    }
    if (person.biography) lines.push('1 NOTE ' + clean(person.biography));
    for (const family of families.values()) {
      if (family.parents.includes(person.id)) lines.push(`1 FAMS @F${family.id}@`);
      if (family.children.includes(person.id)) lines.push(`1 FAMC @F${family.id}@`);
    }
  }
  for (const family of families.values()) {
    lines.push(`0 @F${family.id}@ FAM`);
    const ordered = [...family.parents].sort((a, b) => {
      const rank = (id) => ({ male: 0, unknown: 1, other: 1, female: 2 })[tree.persons.find((p) => p.id === id)?.gender] ?? 1;
      return rank(a) - rank(b);
    });
    ordered.forEach((id, index) => {
      const gender = tree.persons.find((p) => p.id === id)?.gender;
      const tag = ordered.length === 1 ? (gender === 'female' ? 'WIFE' : 'HUSB') : (index ? 'WIFE' : 'HUSB');
      lines.push(`1 ${tag} @I${id}@`);
    });
    family.children.forEach((id) => lines.push(`1 CHIL @I${id}@`));
  }
  lines.push('0 TRLR');
  return lines.join('\r\n') + '\r\n';
}
