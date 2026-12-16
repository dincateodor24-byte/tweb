// Tabelul decisions: deciziile evaluatorilor (aprobare, respingere, cerere de clarificări) cu motivul lor.
// Sunt într-un tabel SEPARAT de cereri, ca editarea cererii să nu le poată atinge (invariantul I2).
import { DataTypes } from 'sequelize';
import { DECISION_TYPES } from '../domain/constants.js';
import { makeAppendOnly } from './appendOnly.js';

export function defineDecision(sequelize) {
  const Decision = sequelize.define(
    'Decision',
    {
      decision: { type: DataTypes.STRING(30), allowNull: false, validate: { isIn: [DECISION_TYPES] } },
      reason: { type: DataTypes.TEXT, allowNull: false, validate: { len: [10, 2000] } },
    },
    // updatedAt nu are sens: o decizie nu se modifică niciodată
    { tableName: 'decisions', updatedAt: false },
  );
  makeAppendOnly(Decision);
  return Decision;
}
