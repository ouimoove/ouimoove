// The invented family shown by "See an example". Lives in memory only.
const p = (name, by, o = {}) => ({ name, by, parents: [], partners: [], at: 0, ...o })
export const EXAMPLE_ME = 'dd01'
export const example = (t) => ({
  aa01: p('Afi Mensah', 1938, { sex: 'f', gone: true, dy: 2016, maiden: 'Afi Lawson', from: 'Aného, Togo', lives: 'Lomé, Togo', work: t('Couturière', 'Seamstress'), story: t('Elle a habillé la moitié du quartier et gardé le bon tissu pour les siens.', 'She dressed half the neighbourhood and kept the good cloth for her own.'), partners: ['aa02'] }),
  aa02: p('Kossi Mensah', 1934, { sex: 'm', gone: true, dy: 2009, from: 'Kpalimé, Togo', lives: 'Lomé, Togo', work: t('Instituteur', 'Teacher') }),
  bb01: p('Yawa Agbeko', 1941, { sex: 'f', nick: 'Maman Yawa', from: 'Ho, Ghana', lives: 'Kpalimé, Togo', bd: 9, bm: 2, work: t('Commerçante à la retraite', 'Retired trader'), facts: [t('Gagne toujours à l’awalé', 'Still wins every game of oware'), t('A 14 filleuls', 'Has 14 godchildren')], partners: ['bb02'] }),
  bb02: p('Komla Agbeko', 1937, { sex: 'm', gone: true, dy: 2018, lives: 'Kpalimé, Togo' }),
  cc01: p('Edem Mensah', 1964, { sex: 'm', parents: ['aa01', 'aa02'], lives: 'Lomé, Togo', bd: 3, bm: 1, work: t('Menuisier', 'Carpenter') }),
  cc02: p('Akouvi Mensah', 1967, { sex: 'f', parents: ['bb01', 'bb02'], partners: ['cc01'], maiden: 'Akouvi Agbeko', from: 'Kpalimé, Togo', lives: 'Lomé, Togo', bd: 28, bm: 12, work: t('Directrice d’école', 'School principal') }),
  cc03: p('Dzifa Attiogbé', 1961, { sex: 'f', parents: ['aa01', 'aa02'], lives: 'Accra, Ghana', bd: 17, bm: 5 }),
  cc04: p('Selom Attiogbé', 1958, { sex: 'm', partners: ['cc03'], lives: 'Accra, Ghana' }),
  cc05: p('Kodjo Agbeko', 1971, { sex: 'm', parents: ['bb01', 'bb02'], lives: 'Kpalimé, Togo', bd: 22, bm: 8 }),
  dd01: p('Esi Mensah', 1992, { sex: 'f', parents: ['cc01', 'cc02'], lives: 'Paris, France', bd: 14, bm: 3, work: t('Biologiste marine', 'Marine biologist'), story: t('Elle a grandi sur la plage de Lomé et n’a jamais vraiment quitté l’eau.', 'Grew up on the beach in Lomé and never really left the water.'), facts: [t('Parle quatre langues', 'Speaks four languages')] }),
  dd02: p('Yao Mensah', 1995, { sex: 'm', parents: ['cc01', 'cc02'], lives: 'Lomé, Togo', bd: 30, bm: 6 }),
  dd03: p('Enam Attiogbé', 1989, { sex: 'm', parents: ['cc03', 'cc04'], lives: 'Accra, Ghana', bd: 2, bm: 10 }),
  dd04: p('Marc Dubois', 1990, { sex: 'm', partners: ['dd01'], lives: 'Paris, France', bd: 11, bm: 7 }),
  dd05: p('Elinam Agbeko', 2000, { sex: 'f', parents: ['cc05'], lives: 'Cotonou, Bénin', bd: 19, bm: 4 }),
  ee01: p('Clara Dubois', 2019, { sex: 'f', parents: ['dd01', 'dd04'], lives: 'Paris, France', bd: 6, bm: 1 }),
  ee02: p('Koffi Dubois', 2022, { sex: 'm', parents: ['dd01', 'dd04'], lives: 'Paris, France', bd: 25, bm: 9 }),
})
