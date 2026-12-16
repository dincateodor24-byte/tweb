// Protecție „append-only” la nivelul codului: modelul poate doar ADĂUGA rânduri.
// E prima linie de apărare; a doua sunt triggerele SQLite (models/triggers.js),
// care blochează modificarea chiar și prin SQL direct.

export function makeAppendOnly(model) {
  const refuse = () => {
    throw new Error(`${model.tableName} este append-only: înregistrările nu pot fi modificate sau șterse`);
  };
  model.addHook('beforeUpdate', refuse);
  model.addHook('beforeDestroy', refuse);
  model.addHook('beforeBulkUpdate', refuse);
  model.addHook('beforeBulkDestroy', refuse);
}
