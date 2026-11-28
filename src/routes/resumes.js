const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('../config');
const { getPool, withTransaction } = require('../db');
const { HttpError, wrap } = require('../middleware/errors');
const { requireAuth, requireRole, getCandidate, getEmployer } = require('../middleware/auth');
const { uploadResume } = require('../middleware/upload');
const { fileLooksValid } = require('../lib/fileType');

const router = express.Router();

const filePath = (storedName) => path.join(config.uploadDir, path.basename(storedName));
const removeFile = (p) => fs.promises.unlink(p).catch(() => {});

const PUBLIC_FIELDS = 'id, original_name, mime_type, size_bytes, is_default, uploaded_at';

// POST /api/resumes   (multipart/form-data, file field "resume")
router.post(
  '/',
  requireAuth,
  requireRole('candidate'),
  (req, res, next) => uploadResume(req, res, next), // multer
  wrap(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Attach a file in the "resume" field.');
    const ext = path.extname(req.file.originalname).toLowerCase();

    // The file's real contents must match its extension.
    if (!fileLooksValid(req.file.path, ext)) {
      await removeFile(req.file.path);
      throw new HttpError(400, 'That file does not look like a valid PDF, DOC or DOCX.');
    }

    try {
      const candidate = await getCandidate(req.user.id);
      const resumeId = await withTransaction(async (conn) => {
        const [[{ n }]] = await conn.execute('SELECT COUNT(*) AS n FROM resumes WHERE candidate_id = ?', [candidate.id]);
        const [r] = await conn.execute(
          'INSERT INTO resumes (candidate_id, original_name, stored_name, mime_type, size_bytes, is_default) VALUES (?, ?, ?, ?, ?, ?)',
          [
            candidate.id,
            path.basename(req.file.originalname).slice(0, 255),
            req.file.filename,
            req.file.mimetype.slice(0, 100),
            req.file.size,
            n === 0 ? 1 : 0, // first resume becomes the default
          ]
        );
        return r.insertId;
      });
      const [rows] = await getPool().execute(`SELECT ${PUBLIC_FIELDS} FROM resumes WHERE id = ?`, [resumeId]);
      res.status(201).json({ resume: rows[0] });
    } catch (err) {
      await removeFile(req.file.path); // don't leave orphan files if the database insert failed
      throw err;
    }
  })
);

// GET /api/resumes   (my resumes)
router.get(
  '/',
  requireAuth,
  requireRole('candidate'),
  wrap(async (req, res) => {
    const candidate = await getCandidate(req.user.id);
    const [rows] = await getPool().execute(
      `SELECT ${PUBLIC_FIELDS} FROM resumes WHERE candidate_id = ? ORDER BY is_default DESC, uploaded_at DESC`,
      [candidate.id]
    );
    res.json({ resumes: rows });
  })
);

// PATCH /api/resumes/:id/default
router.patch(
  '/:id/default',
  requireAuth,
  requireRole('candidate'),
  wrap(async (req, res) => {
    const candidate = await getCandidate(req.user.id);
    const [rows] = await getPool().execute('SELECT id FROM resumes WHERE id = ? AND candidate_id = ?', [
      req.params.id,
      candidate.id,
    ]);
    if (!rows[0]) throw new HttpError(404, 'Resume not found.');
    await withTransaction(async (conn) => {
      await conn.execute('UPDATE resumes SET is_default = 0 WHERE candidate_id = ?', [candidate.id]);
      await conn.execute('UPDATE resumes SET is_default = 1 WHERE id = ?', [rows[0].id]);
    });
    res.json({ message: 'Default resume updated.' });
  })
);

// DELETE /api/resumes/:id
router.delete(
  '/:id',
  requireAuth,
  requireRole('candidate'),
  wrap(async (req, res) => {
    const candidate = await getCandidate(req.user.id);
    const [rows] = await getPool().execute('SELECT id, stored_name, is_default FROM resumes WHERE id = ? AND candidate_id = ?', [
      req.params.id,
      candidate.id,
    ]);
    const resume = rows[0];
    if (!resume) throw new HttpError(404, 'Resume not found.');

    await withTransaction(async (conn) => {
      await conn.execute('DELETE FROM resumes WHERE id = ?', [resume.id]);
      if (resume.is_default) {
        // promote the newest remaining resume to default
        await conn.execute(
          'UPDATE resumes SET is_default = 1 WHERE candidate_id = ? ORDER BY uploaded_at DESC LIMIT 1',
          [candidate.id]
        );
      }
    });
    await removeFile(filePath(resume.stored_name));
    res.json({ message: 'Resume deleted.' });
  })
);

// GET /api/resumes/:id/download
// Allowed: the owner, an admin, or an employer who received this resume in an application to one of their jobs.
router.get(
  '/:id/download',
  requireAuth,
  wrap(async (req, res) => {
    const [rows] = await getPool().execute(
      'SELECT r.id, r.candidate_id, r.original_name, r.stored_name, r.mime_type, c.user_id AS owner_user_id FROM resumes r JOIN candidates c ON c.id = r.candidate_id WHERE r.id = ?',
      [req.params.id]
    );
    const resume = rows[0];
    if (!resume) throw new HttpError(404, 'Resume not found.');

    let allowed = req.user.role === 'admin' || resume.owner_user_id === req.user.id;
    if (!allowed && req.user.role === 'employer') {
      const employer = await getEmployer(req.user.id);
      const [hit] = await getPool().execute(
        'SELECT 1 FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.resume_id = ? AND j.employer_id = ? LIMIT 1',
        [resume.id, employer.id]
      );
      allowed = hit.length > 0;
    }
    if (!allowed) throw new HttpError(403, 'You do not have access to this resume.');

    res.download(filePath(resume.stored_name), resume.original_name, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Resume file is missing on the server.' });
    });
  })
);

module.exports = router;
