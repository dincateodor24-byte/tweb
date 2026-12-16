// Reunește toate modelele și definește LEGĂTURILE dintre tabele (cheile străine).
import { sequelize, configureStorage } from '../db.js';
import { defineUser } from './user.js';
import { defineRequest } from './request.js';
import { defineAttachment } from './attachment.js';
import { defineDecision } from './decision.js';
import { defineClarificationReply } from './clarificationReply.js';
import { defineAuditLog } from './auditLog.js';
import { defineNotification } from './notification.js';
import { createTriggers } from './triggers.js';

const User = defineUser(sequelize);
const Request = defineRequest(sequelize);
const Attachment = defineAttachment(sequelize);
const Decision = defineDecision(sequelize);
const ClarificationReply = defineClarificationReply(sequelize);
const AuditLog = defineAuditLog(sequelize);
const Notification = defineNotification(sequelize);

// RESTRICT = baza de date refuză ștergerea unui rând dacă alte rânduri depind de el.
// Exemplu: nu poți șterge un utilizator care are cereri, deci istoria nu se pierde.
const restrict = { onDelete: 'RESTRICT', onUpdate: 'CASCADE' };

// Un solicitant are mai multe cereri; o cerere are un singur solicitant (obligatoriu).
User.hasMany(Request, { as: 'requests', foreignKey: { name: 'applicantId', allowNull: false }, ...restrict });
Request.belongsTo(User, { as: 'applicant', foreignKey: { name: 'applicantId', allowNull: false }, ...restrict });

// O cerere poate avea un evaluator repartizat (nul până la repartizare).
Request.belongsTo(User, { as: 'reviewer', foreignKey: { name: 'reviewerId', allowNull: true }, ...restrict });

// Atașamente, decizii, răspunsuri și notificări aparțin unei cereri.
Request.hasMany(Attachment, { as: 'attachments', foreignKey: { name: 'requestId', allowNull: false }, ...restrict });
Attachment.belongsTo(Request, { foreignKey: { name: 'requestId', allowNull: false }, ...restrict });
Attachment.belongsTo(User, { as: 'uploadedBy', foreignKey: { name: 'uploadedById', allowNull: false }, ...restrict });

Request.hasMany(Decision, { as: 'decisions', foreignKey: { name: 'requestId', allowNull: false }, ...restrict });
Decision.belongsTo(Request, { foreignKey: { name: 'requestId', allowNull: false }, ...restrict });
Decision.belongsTo(User, { as: 'reviewer', foreignKey: { name: 'reviewerId', allowNull: false }, ...restrict });

Request.hasMany(ClarificationReply, { as: 'replies', foreignKey: { name: 'requestId', allowNull: false }, ...restrict });
ClarificationReply.belongsTo(Request, { foreignKey: { name: 'requestId', allowNull: false }, ...restrict });
ClarificationReply.belongsTo(User, { as: 'author', foreignKey: { name: 'authorId', allowNull: false }, ...restrict });

Request.hasMany(Notification, { as: 'notifications', foreignKey: { name: 'requestId', allowNull: true }, ...restrict });
Notification.belongsTo(Request, { foreignKey: { name: 'requestId', allowNull: true }, ...restrict });

// Actorul unei intrări de audit (poate lipsi, de exemplu la un login eșuat).
AuditLog.belongsTo(User, { as: 'actor', foreignKey: { name: 'actorId', allowNull: true }, ...restrict });

export const models = { User, Request, Attachment, Decision, ClarificationReply, AuditLog, Notification };
export { sequelize };

/**
 * Creează tabelele și triggerele.
 * @param {{ reset?: boolean }} options reset=true șterge tot și pornește de la zero (teste, seed)
 */
export async function initDatabase({ reset = false } = {}) {
  await configureStorage();
  if (reset) {
    // La ștergere ignorăm temporar cheile străine, altfel RESTRICT ar bloca golirea tabelelor.
    await sequelize.query('PRAGMA foreign_keys = OFF');
    await sequelize.drop();
    await sequelize.query('PRAGMA foreign_keys = ON');
  }
  await sequelize.sync();
  await createTriggers(sequelize);
}
