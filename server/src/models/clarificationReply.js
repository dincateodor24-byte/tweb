// Tabelul clarification_replies: răspunsurile solicitantului când evaluatorul cere clarificări.
import { DataTypes } from 'sequelize';
import { makeAppendOnly } from './appendOnly.js';

export function defineClarificationReply(sequelize) {
  const ClarificationReply = sequelize.define(
    'ClarificationReply',
    {
      message: { type: DataTypes.TEXT, allowNull: false, validate: { len: [5, 2000] } },
    },
    { tableName: 'clarification_replies', updatedAt: false },
  );
  makeAppendOnly(ClarificationReply);
  return ClarificationReply;
}
