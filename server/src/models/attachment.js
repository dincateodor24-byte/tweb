// Tabelul attachments: fișierele încărcate la o cerere.
// Fișierul propriu-zis stă pe disc (folderul uploads/), aici ținem doar informațiile despre el.
import { DataTypes } from 'sequelize';
import { ALLOWED_MIME_TYPES } from '../domain/constants.js';

export function defineAttachment(sequelize) {
  return sequelize.define(
    'Attachment',
    {
      // Numele trimis de utilizator, folosit doar la afișare și descărcare
      originalName: { type: DataTypes.STRING(255), allowNull: false },
      // Numele generat de server pe disc (aleatoriu), ca nimeni să nu poată ghici sau suprascrie fișiere
      storedName: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      mimeType: { type: DataTypes.STRING(100), allowNull: false, validate: { isIn: [ALLOWED_MIME_TYPES] } },
      sizeBytes: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
    },
    { tableName: 'attachments' },
  );
}
