// Tabelul audit_logs: „cutia neagră” a aplicației (pachetul AUD).
// Fiecare rând răspunde la: CINE (actor), CÂND (createdAt), PE CE (target), CE (action), CU CE REZULTAT (outcome).
import { DataTypes } from 'sequelize';
import { AUDIT_OUTCOMES } from '../domain/constants.js';
import { makeAppendOnly } from './appendOnly.js';

export function defineAuditLog(sequelize) {
  const AuditLog = sequelize.define(
    'AuditLog',
    {
      // actorId poate lipsi: de exemplu la un login eșuat cu un email inexistent
      actorRole: { type: DataTypes.STRING(20), allowNull: true },
      action: { type: DataTypes.STRING(60), allowNull: false },
      targetType: { type: DataTypes.STRING(30), allowNull: false },
      targetId: { type: DataTypes.INTEGER, allowNull: true },
      fromStatus: { type: DataTypes.STRING(30), allowNull: true },
      toStatus: { type: DataTypes.STRING(30), allowNull: true },
      outcome: { type: DataTypes.STRING(10), allowNull: false, validate: { isIn: [AUDIT_OUTCOMES] } },
      // Detalii suplimentare (motivul deciziei, evaluatorul ales...). NICIODATĂ parole sau token-uri.
      details: { type: DataTypes.JSON, allowNull: true },
      ip: { type: DataTypes.STRING(64), allowNull: true },
    },
    {
      tableName: 'audit_logs',
      updatedAt: false,
      indexes: [{ fields: ['targetType', 'targetId'] }, { fields: ['actorId'] }, { fields: ['createdAt'] }],
    },
  );
  makeAppendOnly(AuditLog);
  return AuditLog;
}
