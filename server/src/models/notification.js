// Tabelul notifications: emailurile de trimis prin serviciul extern (modelul „outbox”).
// Rândul se scrie în aceeași tranzacție cu schimbarea de stare; trimiterea efectivă are loc după.
import { DataTypes } from 'sequelize';
import { NOTIFICATION_STATUSES } from '../domain/constants.js';

export function defineNotification(sequelize) {
  return sequelize.define(
    'Notification',
    {
      recipient: { type: DataTypes.STRING(254), allowNull: false, validate: { isEmail: true } },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      body: { type: DataTypes.TEXT, allowNull: false },
      status: {
        type: DataTypes.STRING(10),
        allowNull: false,
        defaultValue: 'pending',
        validate: { isIn: [NOTIFICATION_STATUSES] },
      },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lastError: { type: DataTypes.STRING(500), allowNull: true },
      sentAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: 'notifications' },
  );
}
