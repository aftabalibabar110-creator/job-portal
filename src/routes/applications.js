const express = require('express');
const { getPool, withTransaction } = require('../db');
const { HttpError, wrap } = require('../middleware/errors');
const { requireAuth, requireRole, getCandidate } = require('../middleware/auth');
const { checkTransition, STATUSES } = require('../lib/statusFlow');
const { paginate, pageInfo } = require('../lib/paginate');
const { notify } = require('../services/notify');

const router = express.Router();

// POST /api/jobs/:id/apply   body: { resume_id?, cover_letter? }  (uses your default resume if resume_id is omitted)
router.post(
  '/jobs/:id/apply',
  requireAuth,
  requireRole('candidate'),
  wrap(async (req, res) => {
    const candidate = await getCandidate(req.user.id);
    const pool = getPool();

    const [jobs] = await pool.execute(
      'SELECT j.id, j.title, j.status, e.user_id AS employer_user_id FROM jobs j JOIN employers e ON e.id = j.employer_id WHERE j.id = ?',
      [req.params.id]
    );
    const job = jobs[0];
    if (!job) throw new HttpError(404, 'Job not found.');
    if (job.status !== 'open') throw new HttpError(400, 'This job is no longer accepting applications.');

    // pick the resume: the one requested, or the default one
    let resume;
    if (req.body?.resume_id !== undefined && req.body.resume_id !== null) {
      const [r] = await pool.execute('SELECT id FROM resumes WHERE id = ? AND candidate_id = ?', [req.body.resume_id, candidate.id]);
      resume = r[0];
      if (!resume) throw new HttpError(400, 'That resume does not belong to you.');
    } else {
      const [r] = await pool.execute('SELECT id FROM resumes WHERE candidate_id = ? AND is_default = 1 LIMIT 1', [candidate.id]);
      resume = r[0];
      if (!resume) throw new HttpError(400, 'Upload a resume first (POST /api/resumes), then apply.');
    }

    const coverLetter = typeof req.body?.cover_letter === 'string' ? req.body.cover_letter.trim().slice(0, 5000) || null : null;

    const applicationId = await withTransaction(async (conn) => {
      let result;
      try {
        [result] = await conn.execute(
          'INSERT INTO applications (job_id, candidate_id, resume_id, cover_letter) VALUES (?, ?, ?, ?)',
          [job.id, candidate.id, resume.id, coverLetter]
        );
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'You have already applied to this job.');
        throw err;
      }
      await conn.execute(
        'INSERT INTO application_status_history (application_id, status, note, changed_by) VALUES (?, ?, ?, ?)',
        [result.insertId, 'applied', 'Application submitted', req.user.id]
      );
      // employer notification
      await notify(
        job.employer_user_id,
        'new_application',
        `${req.user.name} applied for "${job.title}".`,
        `/api/applications/${result.insertId}`,
        conn
      );
      return result.insertId;
    });

    res.status(201).json({ application: { id: applicationId, job_id: job.id, resume_id: resume.id, status: 'applied' } });
  })
);

// GET /api/applications/mine   Candidate tracks their applications. Optional ?status=
router.get(
  '/applications/mine',
  requireAuth,
  requireRole('candidate'),
  wrap(async (req, res) => {
    const candidate = await getCandidate(req.user.id);
    const where = ['a.candidate_id = ?'];
    const params = [candidate.id];
    if (req.query.status) {
      if (!STATUSES.includes(req.query.status)) throw new HttpError(400, `status must be one of: ${STATUSES.join(', ')}`);
      where.push('a.status = ?');
      params.push(req.query.status);
    }
    const { limit, page, offset } = paginate(req.query, 20);
    const pool = getPool();
    const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM applications a WHERE ${where.join(' AND ')}`, params);
    const [applications] = await pool.execute(
      `SELECT a.id, a.status, a.applied_at, a.updated_at, j.id AS job_id, j.title, j.location, e.company_name
       FROM applications a JOIN jobs j ON j.id = a.job_id JOIN employers e ON e.id = j.employer_id
       WHERE ${where.join(' AND ')} ORDER BY a.applied_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    res.json({ applications, pagination: pageInfo(page, limit, total) });
  })
);

/** Loads an application with both parties' user ids, and checks the logged-in user is allowed to see it. */
async function loadApplication(req) {
  const [rows] = await getPool().execute(
    `SELECT a.*, j.title AS job_title, e.user_id AS employer_user_id, e.company_name,
            c.user_id AS candidate_user_id, u.name AS candidate_name
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     JOIN employers e ON e.id = j.employer_id
     JOIN candidates c ON c.id = a.candidate_id
     JOIN users u ON u.id = c.user_id
     WHERE a.id = ?`,
    [req.params.id]
  );
  const app = rows[0];
  if (!app) throw new HttpError(404, 'Application not found.');
  const { role, id } = req.user;
  const allowed = role === 'admin' || (role === 'employer' && app.employer_user_id === id) || (role === 'candidate' && app.candidate_user_id === id);
  if (!allowed) throw new HttpError(404, 'Application not found.'); // 404 so other people's ids aren't revealed
  return app;
}

// GET /api/applications/:id   Details + full status history (candidate, the job's employer, or admin)
router.get(
  '/applications/:id',
  requireAuth,
  wrap(async (req, res) => {
    const app = await loadApplication(req);
    const [history] = await getPool().execute(
      'SELECT status, note, changed_at FROM application_status_history WHERE application_id = ? ORDER BY changed_at, id',
      [app.id]
    );
    res.json({
      application: {
        id: app.id, job_id: app.job_id, job_title: app.job_title, company_name: app.company_name,
        candidate_name: app.candidate_name, resume_id: app.resume_id, cover_letter: app.cover_letter,
        status: app.status, applied_at: app.applied_at, updated_at: app.updated_at,
      },
      history,
    });
  })
);

// PATCH /api/applications/:id/status   body: { status, note? }
// Employer: reviewing | shortlisted | interview | offered | rejected     Candidate: withdrawn
router.patch(
  '/applications/:id/status',
  requireAuth,
  requireRole('employer', 'candidate', 'admin'),
  wrap(async (req, res) => {
    const app = await loadApplication(req);
    const to = req.body?.status;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) || null : null;

    const check = checkTransition(req.user.role, app.status, to);
    if (!check.ok) throw new HttpError(400, check.error);

    await withTransaction(async (conn) => {
      // "AND status = ?" guards against two people changing it at the same moment
      const [r] = await conn.execute('UPDATE applications SET status = ? WHERE id = ? AND status = ?', [to, app.id, app.status]);
      if (r.affectedRows === 0) throw new HttpError(409, 'The application was just changed by someone else. Reload and try again.');

      await conn.execute(
        'INSERT INTO application_status_history (application_id, status, note, changed_by) VALUES (?, ?, ?, ?)',
        [app.id, to, note, req.user.id]
      );

      if (req.user.role === 'candidate') {
        await notify(app.employer_user_id, 'application_withdrawn', `${app.candidate_name} withdrew their application for "${app.job_title}".`, `/api/applications/${app.id}`, conn);
      } else {
        const text = `Your application for "${app.job_title}" at ${app.company_name} is now: ${to}.${note ? ' Note: ' + note : ''}`;
        await notify(app.candidate_user_id, 'status_update', text, `/api/applications/${app.id}`, conn);
      }
    });

    res.json({ application: { id: app.id, status: to } });
  })
);

module.exports = router;
