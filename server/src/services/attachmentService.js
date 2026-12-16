// Atașamentele unei cereri: încărcare și descărcare.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { models } from '../models/index.js';
import { withTransaction } from '../db.js';
import { canEdit } from '../domain/workflow.js';
import { detectFileType, sanitizeFileName } from '../domain/fileTypes.js';
import { AppError, badRequest, conflict, notFound } from '../errors.js';
import { recordAudit } from './auditService.js';
import { findVisibleRequest } from './access.js';

const { Attachment } = models;

export const MAX_ATTACHMENTS_PER_REQUEST = 10;

/** Ce vede clientul despre un atașament (fără numele de pe disc). */
export function attachmentDto(row) {
  return {
    id: row.id,
    requestId: row.requestId,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt,
  };
}

/**
 * @param {object} user
 * @param {number} requestId
 * @param {{ buffer: Buffer, originalname: string } | undefined} file  fișierul primit de multer (în memorie)
 */
export async function uploadAttachment(user, requestId, file, { ip } = {}) {
  if (!file) throw badRequest('Lipsește fișierul', [{ path: 'file', message: 'Alegeți un fișier' }]);

  const request = await findVisibleRequest(user, requestId, { ip });
  if (!canEdit(user, request)) {
    throw conflict(`Nu se mai pot adăuga atașamente în starea ${request.status}`, 'INVALID_TRANSITION');
  }

  const type = detectFileType(file.buffer);
  if (!type) throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Sunt acceptate doar fișiere PDF, PNG sau JPG');

  // Browserele trimit numele în UTF-8, dar multer îl citește ca latin1; îl refacem ca să păstrăm diacriticele.
  const originalName = sanitizeFileName(Buffer.from(file.originalname, 'latin1').toString('utf8'));
  // Numele de pe disc îl alegem noi: aleatoriu, cu extensia tipului DETECTAT.
  const storedName = `${randomUUID()}.${type.ext}`;
  const filePath = path.join(config.uploadDir, storedName);

  fs.mkdirSync(config.uploadDir, { recursive: true });
  fs.writeFileSync(filePath, file.buffer);

  try {
    return await withTransaction(async (transaction) => {
      const count = await Attachment.count({ where: { requestId }, transaction });
      if (count >= MAX_ATTACHMENTS_PER_REQUEST) {
        throw conflict(`O cerere poate avea maximum ${MAX_ATTACHMENTS_PER_REQUEST} atașamente`);
      }
      const row = await Attachment.create(
        { requestId, uploadedById: user.id, originalName, storedName, mimeType: type.mime, sizeBytes: file.buffer.length },
        { transaction },
      );
      await recordAudit(
        {
          actor: user,
          action: 'attachment.upload',
          targetType: 'request',
          targetId: requestId,
          fromStatus: request.status,
          toStatus: request.status,
          outcome: 'success',
          details: { attachmentId: row.id, originalName, mimeType: type.mime, sizeBytes: row.sizeBytes },
          ip,
        },
        { transaction },
      );
      return attachmentDto(row);
    });
  } catch (err) {
    // Tranzacția s-a anulat → ștergem și fișierul, ca să nu rămână „orfan” pe disc.
    fs.rmSync(filePath, { force: true });
    throw err;
  }
}

/** Întoarce calea fișierului și datele lui, DOAR dacă utilizatorul poate vedea cererea. */
export async function prepareDownload(user, attachmentId, { ip } = {}) {
  const row = await Attachment.findByPk(attachmentId);
  if (!row) throw notFound('Atașamentul nu există');

  // Aceeași regulă ca la cerere: dacă nu poți vedea cererea, nu poți vedea nici atașamentul (404 + audit).
  await findVisibleRequest(user, row.requestId, { ip });

  const filePath = path.join(config.uploadDir, row.storedName);
  if (!fs.existsSync(filePath)) throw notFound('Fișierul nu mai există pe server');

  await recordAudit({
    actor: user,
    action: 'attachment.download',
    targetType: 'request',
    targetId: row.requestId,
    outcome: 'success',
    details: { attachmentId: row.id, originalName: row.originalName },
    ip,
  });

  return { filePath, row };
}
