// Încărcarea (sub /api/requests/:id/attachments) și descărcarea (/api/attachments/:id) de fișiere.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { uploadAttachment, prepareDownload } from '../services/attachmentService.js';

const idParams = z.object({ id: z.coerce.number().int().positive('Id invalid') });

// multer citește fișierul în memorie (maximum maxUploadBytes, un singur fișier).
// Nu îl scriem direct pe disc: întâi îi verificăm conținutul în attachmentService.
export const uploadSingleFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
}).single('file');

/** Handler pentru POST /api/requests/:id/attachments (montat în routes/requests.js). */
export async function handleUpload(req, res) {
  const attachment = await uploadAttachment(req.user, req.valid.params.id, req.file, { ip: req.ip });
  res.status(201).json({ attachment });
}

export function attachmentsRouter() {
  const router = Router();
  router.use(authenticate);

  router.get('/:id', validate(idParams, 'params'), async (req, res) => {
    const { row } = await prepareDownload(req.user, req.valid.params.id, { ip: req.ip });
    // „attachment” = browserul descarcă fișierul, nu îl deschide în pagină (fără risc de script executat).
    // root = folderul de încărcări: Express refuză orice cale care ar ieși din el.
    res.download(row.storedName, row.originalName, {
      root: config.uploadDir,
      headers: { 'Content-Type': row.mimeType },
    });
  });

  return router;
}
