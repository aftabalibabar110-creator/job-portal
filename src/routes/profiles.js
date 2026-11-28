const express = require('express');
const { getPool } = require('../db');
const { HttpError, wrap } = require('../middleware/errors');
const { requireAuth, requireRole, getEmployer, getCandidate } = require('../middleware/auth');

const router = express.Router();
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) || null : null);

// ---- Employer company profile ----
router.get(
  '/employers/me',
  requireAuth,
  requireRole('employer'),
  wrap(async (req, res) => {
    res.json({ employer: await getEmployer(req.user.id) });
  })
);

router.put(
  '/employers/me',
  requireAuth,
  requireRole('employer'),
  wrap(async (req, res) => {
    const employer = await getEmployer(req.user.id);
    const b = req.body || {};
    const company = b.company_name !== undefined ? clean(b.company_name, 160) : employer.company_name;
    if (!company || company.length < 2) throw new HttpError(400, 'company_name must be at least 2 characters.');

    await getPool().execute(
      'UPDATE employers SET company_name = ?, website = ?, location = ?, description = ? WHERE id = ?',
      [
        company,
        b.website !== undefined ? clean(b.website, 255) : employer.website,
        b.location !== undefined ? clean(b.location, 120) : employer.location,
        b.description !== undefined ? clean(b.description, 5000) : employer.description,
        employer.id,
      ]
    );
    res.json({ employer: await getEmployer(req.user.id) });
  })
);

// ---- Candidate profile ----
router.get(
  '/candidates/me',
  requireAuth,
  requireRole('candidate'),
  wrap(async (req, res) => {
    res.json({ candidate: await getCandidate(req.user.id) });
  })
);

router.put(
  '/candidates/me',
  requireAuth,
  requireRole('candidate'),
  wrap(async (req, res) => {
    const c = await getCandidate(req.user.id);
    const b = req.body || {};
    let skills = c.skills;
    if (b.skills !== undefined) {
      const list = Array.isArray(b.skills) ? b.skills : String(b.skills || '').split(',');
      skills = list.map((s) => String(s).trim()).filter(Boolean).join(',').slice(0, 500) || null;
    }
    await getPool().execute(
      'UPDATE candidates SET phone = ?, headline = ?, skills = ?, location = ? WHERE id = ?',
      [
        b.phone !== undefined ? clean(b.phone, 30) : c.phone,
        b.headline !== undefined ? clean(b.headline, 160) : c.headline,
        skills,
        b.location !== undefined ? clean(b.location, 120) : c.location,
        c.id,
      ]
    );
    res.json({ candidate: await getCandidate(req.user.id) });
  })
);

module.exports = router;
