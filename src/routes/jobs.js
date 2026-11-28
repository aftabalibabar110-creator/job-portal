const express = require('express');
const { getPool } = require('../db');
const { HttpError, wrap } = require('../middleware/errors');
const { requireAuth, requireRole, getEmployer } = require('../middleware/auth');
const { buildJobSearch } = require('../lib/jobSearch');
const { validateJob } = require('../lib/validate');
const { paginate, pageInfo } = require('../lib/paginate');
const { STATUSES } = require('../lib/statusFlow');

const router = express.Router();

const JOB_COLUMNS = `j.id, j.employer_id, e.company_name, j.title, j.location, j.job_type, j.experience_level,
  j.salary_min, j.salary_max, j.skills, j.status, j.created_at, LEFT(j.description, 300) AS summary`;

// GET /api/jobs   Public search.
// Filters: q, location, job_type, experience_level, salary_min, salary_max, skills=a,b, employer_id,
//          sort=newest|oldest|salary_high|salary_low, page, limit
router.get(
  '/',
  wrap(async (req, res) => {
    const s = buildJobSearch(req.query);
    if (s.error) throw new HttpError(400, s.error);

    const from = 'FROM jobs j JOIN employers e ON e.id = j.employer_id';
    const pool = getPool();
    const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total ${from} WHERE ${s.where}`, s.params);
    // limit/offset are validated integers (see buildJobSearch), so they are safe to inline.
    const [jobs] = await pool.execute(
      `SELECT ${JOB_COLUMNS} ${from} WHERE ${s.where} ORDER BY ${s.orderBy} LIMIT ${s.limit} OFFSET ${s.offset}`,
      s.params
    );
    res.json({ jobs, pagination: pageInfo(s.page, s.limit, total) });
  })
);

// GET /api/jobs/mine   The logged-in employer's own listings (with application counts).
router.get(
  '/mine',
  requireAuth,
  requireRole('employer'),
  wrap(async (req, res) => {
    const employer = await getEmployer(req.user.id);
    const [jobs] = await getPool().execute(
      `SELECT j.id, j.title, j.location, j.job_type, j.status, j.created_at,
              (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS application_count
       FROM jobs j WHERE j.employer_id = ? ORDER BY j.created_at DESC`,
      [employer.id]
    );
    res.json({ jobs });
  })
);

// GET /api/jobs/:id   Public job details.
router.get(
  '/:id',
  wrap(async (req, res) => {
    const [rows] = await getPool().execute(
      `SELECT j.*, e.company_name, e.website, e.description AS company_description
       FROM jobs j JOIN employers e ON e.id = j.employer_id WHERE j.id = ?`,
      [req.params.id]
    );
    if (!rows[0]) throw new HttpError(404, 'Job not found.');
    res.json({ job: rows[0] });
  })
);

// POST /api/jobs   Employer posts a job.
router.post(
  '/',
  requireAuth,
  requireRole('employer'),
  wrap(async (req, res) => {
    const { value, error } = validateJob(req.body);
    if (error) throw new HttpError(400, error);
    const employer = await getEmployer(req.user.id);

    const [r] = await getPool().execute(
      `INSERT INTO jobs (employer_id, title, description, location, job_type, experience_level, salary_min, salary_max, skills)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        employer.id,
        value.title,
        value.description,
        value.location ?? employer.location ?? null,
        value.job_type ?? 'full_time',
        value.experience_level ?? 'entry',
        value.salary_min ?? null,
        value.salary_max ?? null,
        value.skills ?? null,
      ]
    );
    const [rows] = await getPool().execute('SELECT * FROM jobs WHERE id = ?', [r.insertId]);
    res.status(201).json({ job: rows[0] });
  })
);

/** Loads a job and checks the logged-in user may manage it (its employer, or an admin). */
async function loadManageableJob(req) {
  const [rows] = await getPool().execute(
    'SELECT j.*, e.user_id AS employer_user_id FROM jobs j JOIN employers e ON e.id = j.employer_id WHERE j.id = ?',
    [req.params.id]
  );
  const job = rows[0];
  if (!job) throw new HttpError(404, 'Job not found.');
  if (req.user.role !== 'admin' && job.employer_user_id !== req.user.id) {
    throw new HttpError(403, 'You can only manage your own job listings.');
  }
  return job;
}

// PUT /api/jobs/:id   Update a listing (send only the fields to change; status "closed" stops new applications).
router.put(
  '/:id',
  requireAuth,
  requireRole('employer', 'admin'),
  wrap(async (req, res) => {
    const job = await loadManageableJob(req);
    const { value, error } = validateJob(req.body, { partial: true });
    if (error) throw new HttpError(400, error);

    const merged = { ...job, ...value };
    if (merged.salary_min != null && merged.salary_max != null && merged.salary_min > merged.salary_max) {
      throw new HttpError(400, 'salary_min cannot be greater than salary_max.');
    }
    await getPool().execute(
      `UPDATE jobs SET title = ?, description = ?, location = ?, job_type = ?, experience_level = ?,
         salary_min = ?, salary_max = ?, skills = ?, status = ? WHERE id = ?`,
      [
        merged.title, merged.description, merged.location, merged.job_type, merged.experience_level,
        merged.salary_min, merged.salary_max, merged.skills, merged.status, job.id,
      ]
    );
    const [rows] = await getPool().execute('SELECT * FROM jobs WHERE id = ?', [job.id]);
    res.json({ job: rows[0] });
  })
);

// DELETE /api/jobs/:id   (also deletes its applications)
router.delete(
  '/:id',
  requireAuth,
  requireRole('employer', 'admin'),
  wrap(async (req, res) => {
    const job = await loadManageableJob(req);
    await getPool().execute('DELETE FROM jobs WHERE id = ?', [job.id]);
    res.json({ message: 'Job deleted.' });
  })
);

// GET /api/jobs/:id/applications   Employer views applicants. Optional ?status=shortlisted
router.get(
  '/:id/applications',
  requireAuth,
  requireRole('employer', 'admin'),
  wrap(async (req, res) => {
    const job = await loadManageableJob(req);
    const where = ['a.job_id = ?'];
    const params = [job.id];
    if (req.query.status) {
      if (!STATUSES.includes(req.query.status)) throw new HttpError(400, `status must be one of: ${STATUSES.join(', ')}`);
      where.push('a.status = ?');
      params.push(req.query.status);
    }
    const { limit, page, offset } = paginate(req.query, 20);
    const pool = getPool();
    const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM applications a WHERE ${where.join(' AND ')}`, params);
    const [applications] = await pool.execute(
      `SELECT a.id, a.status, a.cover_letter, a.applied_at, a.updated_at, a.resume_id,
              u.name AS candidate_name, u.email AS candidate_email,
              c.id AS candidate_id, c.headline, c.skills, c.location, c.phone
       FROM applications a
       JOIN candidates c ON c.id = a.candidate_id
       JOIN users u ON u.id = c.user_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.applied_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    res.json({ job: { id: job.id, title: job.title }, applications, pagination: pageInfo(page, limit, total) });
  })
);

module.exports = router;
