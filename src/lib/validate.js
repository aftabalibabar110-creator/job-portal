const { JOB_TYPES, EXPERIENCE_LEVELS } = require('./jobSearch');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const str = (v) => (typeof v === 'string' ? v.trim() : '');

/** Each validator returns { value } on success or { error } on failure. */

function validateRegistration(body = {}) {
  const name = str(body.name);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const role = body.role;

  if (name.length < 2 || name.length > 120) return { error: 'Name must be 2-120 characters.' };
  if (!EMAIL_RE.test(email) || email.length > 190) return { error: 'A valid email is required.' };
  if (password.length < 8 || password.length > 72) return { error: 'Password must be 8-72 characters.' };
  if (!['employer', 'candidate'].includes(role)) return { error: 'role must be "employer" or "candidate".' };

  const value = { name, email, password, role };
  if (role === 'employer') {
    value.company_name = str(body.company_name);
    if (value.company_name.length < 2 || value.company_name.length > 160) {
      return { error: 'company_name (2-160 characters) is required for employers.' };
    }
    value.website = str(body.website) || null;
    value.location = str(body.location) || null;
    value.description = str(body.description) || null;
  }
  return { value };
}

function validateJob(body = {}, { partial = false } = {}) {
  const out = {};
  const has = (k) => body[k] !== undefined;

  if (!partial || has('title')) {
    const title = str(body.title);
    if (title.length < 3 || title.length > 160) return { error: 'title must be 3-160 characters.' };
    out.title = title;
  }
  if (!partial || has('description')) {
    const description = str(body.description);
    if (description.length < 10 || description.length > 20000) return { error: 'description must be 10-20000 characters.' };
    out.description = description;
  }
  if (has('location')) out.location = str(body.location).slice(0, 120) || null;
  if (has('job_type')) {
    if (!JOB_TYPES.includes(body.job_type)) return { error: `job_type must be one of: ${JOB_TYPES.join(', ')}` };
    out.job_type = body.job_type;
  }
  if (has('experience_level')) {
    if (!EXPERIENCE_LEVELS.includes(body.experience_level)) {
      return { error: `experience_level must be one of: ${EXPERIENCE_LEVELS.join(', ')}` };
    }
    out.experience_level = body.experience_level;
  }
  for (const k of ['salary_min', 'salary_max']) {
    if (has(k) && body[k] !== null && body[k] !== '') {
      const n = Number(body[k]);
      if (!Number.isInteger(n) || n < 0 || n > 2000000000) return { error: `${k} must be a non-negative whole number.` };
      out[k] = n;
    } else if (has(k)) out[k] = null;
  }
  if (out.salary_min != null && out.salary_max != null && out.salary_min > out.salary_max) {
    return { error: 'salary_min cannot be greater than salary_max.' };
  }
  if (has('skills')) {
    const list = Array.isArray(body.skills) ? body.skills : String(body.skills || '').split(',');
    out.skills = list.map((s) => String(s).trim()).filter(Boolean).join(',').slice(0, 500) || null;
  }
  if (has('status')) {
    if (!['open', 'closed'].includes(body.status)) return { error: 'status must be "open" or "closed".' };
    out.status = body.status;
  }
  return { value: out };
}

module.exports = { validateRegistration, validateJob, EMAIL_RE };
