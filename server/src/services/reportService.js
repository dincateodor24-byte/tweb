// Rapoarte pentru administrator.
// Numărătorile le face BAZA DE DATE cu GROUP BY: nu aducem toate cererile în memorie
// ca să le numărăm în JavaScript.
import { Op, fn, col } from 'sequelize';
import { models } from '../models/index.js';
import { STATUSES, CATEGORIES, ROLES } from '../domain/constants.js';

const { Request, User } = models;

const ACTIVE = ['in_review', 'clarification_requested'];
const DECIDED = ['approved', 'rejected'];
const HOUR_MS = 60 * 60 * 1000;

/** { draft: 0, submitted: 0, ... }: toate cheile prezente, chiar dacă nu există cereri. */
const zeros = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));

/** Rulează „SELECT câmp, COUNT(id) ... GROUP BY câmp” și întoarce { valoare: număr }. */
async function countBy(field) {
  const rows = await Request.findAll({
    attributes: [field, [fn('COUNT', col('id')), 'count']],
    group: [field],
    raw: true,
  });
  return Object.fromEntries(rows.map((r) => [r[field], Number(r.count)]));
}

async function reviewerWorkload() {
  const [reviewers, rows] = await Promise.all([
    User.findAll({ where: { role: 'reviewer' }, attributes: ['id', 'fullName'], order: [['fullName', 'ASC']] }),
    Request.findAll({
      attributes: ['reviewerId', 'status', [fn('COUNT', col('id')), 'count']],
      where: { reviewerId: { [Op.ne]: null } },
      group: ['reviewerId', 'status'],
      raw: true,
    }),
  ]);

  const load = new Map(reviewers.map((r) => [r.id, { id: r.id, fullName: r.fullName, active: 0, decided: 0 }]));
  for (const row of rows) {
    const entry = load.get(row.reviewerId);
    if (!entry) continue; // un evaluator care și-a pierdut rolul între timp
    if (ACTIVE.includes(row.status)) entry.active += Number(row.count);
    if (DECIDED.includes(row.status)) entry.decided += Number(row.count);
  }
  return [...load.values()];
}

async function decisionStats() {
  // Aducem doar cele două date ale cererilor decise, nu cererile întregi.
  const decided = await Request.findAll({
    attributes: ['status', 'submittedAt', 'decidedAt'],
    where: { status: { [Op.in]: DECIDED } },
  });

  const approved = decided.filter((r) => r.status === 'approved').length;
  const durations = decided
    .filter((r) => r.submittedAt && r.decidedAt)
    .map((r) => (r.decidedAt.getTime() - r.submittedAt.getTime()) / HOUR_MS);

  const average = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null;

  return {
    decidedCount: decided.length,
    approved,
    rejected: decided.length - approved,
    // null când nu există decizii: „nu știm” e mai corect decât 0 sau NaN
    approvalRate: decided.length ? Math.round((approved / decided.length) * 1000) / 1000 : null,
    averageHoursToDecision: average === null ? null : Math.round(average * 10) / 10,
  };
}

export async function getSummary() {
  const [byStatusRaw, byCategoryRaw, reviewers, decisions] = await Promise.all([
    countBy('status'),
    countBy('category'),
    reviewerWorkload(),
    decisionStats(),
  ]);

  const byStatus = { ...zeros(STATUSES), ...byStatusRaw };
  const byCategory = { ...zeros(CATEGORIES), ...byCategoryRaw };

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      all: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      byCategory,
    },
    pendingAssignment: byStatus.submitted,
    reviewers,
    decisions,
  };
}

/** Lista utilizatorilor pentru admin (de exemplu evaluatorii, la repartizare). */
export async function listUsers({ role, page = 1, pageSize = 50 } = {}) {
  const where = role && ROLES.includes(role) ? { role } : {};
  const { rows, count } = await User.findAndCountAll({
    where,
    // Scope-ul implicit al modelului User exclude deja passwordHash; cerem explicit doar ce trebuie.
    attributes: ['id', 'fullName', 'email', 'role', 'createdAt'],
    order: [
      ['fullName', 'ASC'],
      ['id', 'ASC'],
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return { items: rows.map((u) => u.get({ plain: true })), page, pageSize, total: count, totalPages: Math.ceil(count / pageSize) };
}
