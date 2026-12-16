// Tabelul requests: cererile depuse de solicitanți.
import { DataTypes } from 'sequelize';
import { STATUSES, CATEGORIES } from '../domain/constants.js';

export function defineRequest(sequelize) {
  return sequelize.define(
    'Request',
    {
      title: { type: DataTypes.STRING(150), allowNull: false, validate: { len: [5, 150] } },
      category: { type: DataTypes.STRING(40), allowNull: false, validate: { isIn: [CATEGORIES] } },
      description: { type: DataTypes.TEXT, allowNull: false, validate: { len: [20, 5000] } },
      status: {
        type: DataTypes.STRING(30),
        allowNull: false,
        defaultValue: 'draft',
        validate: { isIn: [STATUSES] },
      },
      // Crește la fiecare schimbare. Ajută la detectarea modificărilor concurente.
      version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      submittedAt: { type: DataTypes.DATE, allowNull: true },
      decidedAt: { type: DataTypes.DATE, allowNull: true },
      // applicantId și reviewerId sunt adăugate de asocieri (models/index.js)
    },
    {
      tableName: 'requests',
      // Indexuri pe coloanele după care filtrăm și sortăm des (lista de cereri)
      indexes: [{ fields: ['status'] }, { fields: ['applicantId'] }, { fields: ['reviewerId'] }, { fields: ['createdAt'] }],
    },
  );
}
