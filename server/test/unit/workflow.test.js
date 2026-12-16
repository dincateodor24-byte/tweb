// Teste de UNITATE pentru mașina de stări (M2, pasul 2).
// „Unitate” = testăm o singură funcție, fără bază de date și fără server.
// Folosim obiecte simple în loc de utilizatori și cereri reale.
import { describe, it, expect } from 'vitest';
import { checkTransition, canEdit, allowedActions, TRANSITIONS } from '../../src/domain/workflow.js';
import { STATUSES } from '../../src/domain/constants.js';

// Personajele din teste
const ana = { id: 1, role: 'applicant' }; // proprietara cererii
const mihai = { id: 2, role: 'applicant' }; // alt solicitant
const eva = { id: 3, role: 'reviewer' }; // evaluatoarea repartizată
const radu = { id: 4, role: 'reviewer' }; // alt evaluator, nerepartizat
const admin = { id: 5, role: 'admin' };

const cerere = (status) => ({ id: 100, applicantId: ana.id, reviewerId: eva.id, status });

describe('Tranziții valide (tabelul din docs/architecture.md)', () => {
  it.each([
    ['submit', 'draft', ana, 'submitted'],
    ['assign', 'submitted', admin, 'in_review'],
    ['reassign', 'in_review', admin, 'in_review'],
    ['reassign', 'clarification_requested', admin, 'clarification_requested'],
    ['request_clarification', 'in_review', eva, 'clarification_requested'],
    ['respond_clarification', 'clarification_requested', ana, 'in_review'],
    ['approve', 'in_review', eva, 'approved'],
    ['reject', 'in_review', eva, 'rejected'],
  ])('%s din %s de către %o → %s', (action, status, user, expected) => {
    const result = checkTransition({ action, user, request: cerere(status) });
    expect(result).toEqual({ ok: true, from: status, to: expected });
  });
});

describe('Rol greșit → FORBIDDEN (403)', () => {
  it.each([
    ['approve', 'in_review', ana], // solicitantul încearcă să-și aprobe singur cererea
    ['reject', 'in_review', admin], // nici adminul nu decide în locul evaluatorului
    ['assign', 'submitted', eva], // evaluatorul nu se poate repartiza singur
    ['assign', 'submitted', ana],
    ['submit', 'draft', admin], // adminul nu depune în numele solicitantului
    ['respond_clarification', 'clarification_requested', eva],
  ])('%s din %s de către %o', (action, status, user) => {
    const result = checkTransition({ action, user, request: cerere(status) });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('FORBIDDEN');
  });
});

describe('Cererea nu e a ta → NOT_FOUND (404, nu dezvăluim că există)', () => {
  it('alt solicitant nu poate depune cererea Anei', () => {
    const result = checkTransition({ action: 'submit', user: mihai, request: cerere('draft') });
    expect(result).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('un evaluator nerepartizat nu poate aproba', () => {
    const result = checkTransition({ action: 'approve', user: radu, request: cerere('in_review') });
    expect(result).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('alt solicitant nu poate răspunde la clarificări', () => {
    const result = checkTransition({ action: 'respond_clarification', user: mihai, request: cerere('clarification_requested') });
    expect(result).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('verificarea „e a ta?” vine înaintea verificării stării', () => {
    // Radu nu e repartizat, iar cererea e și în starea greșită: trebuie să primească 404, nu 409.
    const result = checkTransition({ action: 'approve', user: radu, request: cerere('draft') });
    expect(result.code).toBe('NOT_FOUND');
  });
});

describe('Stare care nu permite acțiunea → INVALID_TRANSITION (409)', () => {
  it.each([
    ['approve', 'draft'],
    ['approve', 'submitted'],
    ['approve', 'clarification_requested'],
    ['approve', 'approved'], // aprobare dublă
    ['reject', 'approved'],
    ['request_clarification', 'clarification_requested'],
  ])('evaluatorul: %s din %s', (action, status) => {
    const result = checkTransition({ action, user: eva, request: cerere(status) });
    expect(result).toMatchObject({ ok: false, code: 'INVALID_TRANSITION' });
  });

  it.each([['submitted'], ['in_review'], ['approved']])('depunere repetată din %s', (status) => {
    const result = checkTransition({ action: 'submit', user: ana, request: cerere(status) });
    expect(result.code).toBe('INVALID_TRANSITION');
  });

  it('repartizare din draft (cererea încă nu a fost depusă)', () => {
    const result = checkTransition({ action: 'assign', user: admin, request: cerere('draft') });
    expect(result.code).toBe('INVALID_TRANSITION');
  });

  it('mesajul de eroare spune starea curentă', () => {
    const result = checkTransition({ action: 'approve', user: eva, request: cerere('approved') });
    expect(result.message).toContain('approved');
  });
});

describe('Stările finale', () => {
  it.each([['approved'], ['rejected']])('din %s nu mai există nicio tranziție, pentru nimeni', (status) => {
    for (const action of Object.keys(TRANSITIONS)) {
      for (const user of [ana, eva, admin]) {
        expect(checkTransition({ action, user, request: cerere(status) }).ok).toBe(false);
      }
    }
  });
});

describe('Acțiune necunoscută', () => {
  it('întoarce UNKNOWN_ACTION', () => {
    const result = checkTransition({ action: 'sterge_tot', user: admin, request: cerere('draft') });
    expect(result).toMatchObject({ ok: false, code: 'UNKNOWN_ACTION' });
  });
});

describe('Tabelul de tranziții e consistent', () => {
  it('folosește doar stări care există', () => {
    for (const rule of Object.values(TRANSITIONS)) {
      for (const from of rule.from) expect(STATUSES).toContain(from);
      if (rule.to !== 'same') expect(STATUSES).toContain(rule.to);
    }
  });

  it('nu poate fi modificat în timpul rulării', () => {
    expect(Object.isFrozen(TRANSITIONS)).toBe(true);
    expect(Object.isFrozen(TRANSITIONS.approve)).toBe(true);
  });
});

describe('canEdit: cine poate edita conținutul cererii', () => {
  it.each([
    ['draft', ana, true],
    ['clarification_requested', ana, true],
    ['submitted', ana, false], // după depunere conținutul e înghețat
    ['in_review', ana, false],
    ['approved', ana, false],
    ['draft', mihai, false], // nu e a lui
    ['draft', admin, false], // nici adminul nu editează conținutul
    ['clarification_requested', eva, false],
  ])('în %s, %o → %s', (status, user, expected) => {
    expect(canEdit(user, cerere(status))).toBe(expected);
  });
});

describe('allowedActions: ce butoane vede fiecare (folosit de interfață)', () => {
  it('Ana, cu ciorna ei: doar submit', () => {
    expect(allowedActions(ana, cerere('draft'))).toEqual(['submit']);
  });

  it('Eva, cu cererea în evaluare: cele 3 decizii', () => {
    expect(allowedActions(eva, cerere('in_review')).sort()).toEqual(['approve', 'reject', 'request_clarification']);
  });

  it('adminul, cu o cerere depusă: assign', () => {
    expect(allowedActions(admin, cerere('submitted'))).toEqual(['assign']);
  });

  it('Radu, nerepartizat: nimic', () => {
    expect(allowedActions(radu, cerere('in_review'))).toEqual([]);
  });

  it('o cerere aprobată: nimic, pentru nimeni', () => {
    expect(allowedActions(eva, cerere('approved'))).toEqual([]);
    expect(allowedActions(admin, cerere('approved'))).toEqual([]);
  });
});
