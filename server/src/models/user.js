// Tabelul users: conturile aplicației.
import { DataTypes } from 'sequelize';
import { ROLES } from '../domain/constants.js';

export function defineUser(sequelize) {
  return sequelize.define(
    'User',
    {
      email: {
        type: DataTypes.STRING(254),
        allowNull: false,
        unique: true,
        validate: { isEmail: true },
        // Salvăm emailul mereu cu litere mici, ca „Ana@x.ro” și „ana@x.ro” să fie același cont.
        set(value) {
          this.setDataValue('email', String(value).trim().toLowerCase());
        },
      },
      // Nu salvăm niciodată parola în clar: doar rezultatul bcrypt (vezi pasul de autentificare).
      passwordHash: { type: DataTypes.STRING, allowNull: false },
      fullName: { type: DataTypes.STRING(120), allowNull: false, validate: { len: [2, 120] } },
      role: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'applicant',
        validate: { isIn: [ROLES] },
      },
    },
    {
      tableName: 'users',
      // Când un utilizator e transformat în JSON (de exemplu în răspunsul API), hash-ul parolei dispare.
      defaultScope: { attributes: { exclude: ['passwordHash'] } },
      scopes: { withPassword: { attributes: { include: ['passwordHash'] } } },
    },
  );
}
