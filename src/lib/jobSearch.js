/**
 * Builds the SQL for GET /api/jobs from query-string filters.
 * Pure function (no database access) so it can be unit tested.
 */
const JOB_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'remote'];
const EXPERIENCE_LEVELS = ['entry', 'mid', 'senior'];

const SORTS = {
  newest: 'j.created_at DESC, j.id DESC',
  oldest: 'j.created_at ASC, j.id ASC',
  salary_high: 'j.salary_max DESC, j.id DESC',
  salary_low: 'j.salary_min ASC, j.id DESC',
};

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

const toInt = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * @param {object} q  req.query
 * @returns {{where: string, params: any[], orderBy: string, limit: number, offset: number, page: number, error?: string}}
 */
function buildJobSearch(q = {}) {
  const where = ["j.status = 'open'"];
  const params = [];

  // keyword: matches title, description, required skills or company name
  if (q.q && String(q.q).trim()) {
    const like = `%${escapeLike(String(q.q).trim())}%`;
    where.push('(j.title LIKE ? OR j.description LIKE ? OR j.skills LIKE ? OR e.company_name LIKE ?)');
    params.push(like, like, like, like);
  }

  if (q.location && String(q.location).trim()) {
    where.push('j.location LIKE ?');
    params.push(`%${escapeLike(String(q.location).trim())}%`);
  }

  if (q.job_type) {
    if (!JOB_TYPES.includes(q.job_type)) return { error: `job_type must be one of: ${JOB_TYPES.join(', ')}` };
    where.push('j.job_type = ?');
    params.push(q.job_type);
  }

  if (q.experience_level) {
    if (!EXPERIENCE_LEVELS.includes(q.experience_level)) {
      return { error: `experience_level must be one of: ${EXPERIENCE_LEVELS.join(', ')}` };
    }
    where.push('j.experience_level = ?');
    params.push(q.experience_level);
  }

  // salary: job pays at least salary_min / at most salary_max
  const minSalary = toInt(q.salary_min);
  if (minSalary !== null) {
    where.push('j.salary_max >= ?');
    params.push(minSalary);
  }
  const maxSalary = toInt(q.salary_max);
  if (maxSalary !== null) {
    where.push('j.salary_min <= ?');
    params.push(maxSalary);
  }

  // skills=node,mysql -> job must list ALL of them
  if (q.skills) {
    const skills = String(q.skills).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
    for (const s of skills) {
      where.push('j.skills LIKE ?');
      params.push(`%${escapeLike(s)}%`);
    }
  }

  const employerId = toInt(q.employer_id);
  if (employerId !== null) {
    where.push('j.employer_id = ?');
    params.push(employerId);
  }

  const orderBy = SORTS[q.sort] || SORTS.newest;
  const limit = Math.min(Math.max(toInt(q.limit) || 10, 1), 50);
  const page = Math.max(toInt(q.page) || 1, 1);

  return { where: where.join(' AND '), params, orderBy, limit, offset: (page - 1) * limit, page };
}

module.exports = { buildJobSearch, JOB_TYPES, EXPERIENCE_LEVELS };
