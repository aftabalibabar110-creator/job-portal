/**
 * Application status workflow: who can move an application to which status.
 *
 *  applied -> reviewing -> shortlisted -> interview -> offered
 *  any open stage -> rejected (employer)  or  withdrawn (candidate)
 *  rejected / withdrawn are final.
 */
const STATUSES = ['applied', 'reviewing', 'shortlisted', 'interview', 'offered', 'rejected', 'withdrawn'];

const TRANSITIONS = {
  applied: ['reviewing', 'shortlisted', 'rejected', 'withdrawn'],
  reviewing: ['shortlisted', 'interview', 'rejected', 'withdrawn'],
  shortlisted: ['interview', 'offered', 'rejected', 'withdrawn'],
  interview: ['offered', 'rejected', 'withdrawn'],
  offered: ['rejected', 'withdrawn'],
  rejected: [],
  withdrawn: [],
};

// Employers move applications forward or reject; candidates can only withdraw.
const ROLE_TARGETS = {
  employer: ['reviewing', 'shortlisted', 'interview', 'offered', 'rejected'],
  candidate: ['withdrawn'],
  admin: STATUSES.filter((s) => s !== 'applied'),
};

/** @returns {{ok: boolean, error?: string}} */
function checkTransition(role, from, to) {
  if (!STATUSES.includes(to)) return { ok: false, error: `status must be one of: ${STATUSES.join(', ')}` };
  if (!(ROLE_TARGETS[role] || []).includes(to)) {
    return { ok: false, error: `A ${role} cannot set an application to "${to}".` };
  }
  if (from === to) return { ok: false, error: `Application is already "${to}".` };
  if (!TRANSITIONS[from] || !TRANSITIONS[from].includes(to)) {
    return { ok: false, error: `Cannot change an application from "${from}" to "${to}".` };
  }
  return { ok: true };
}

module.exports = { STATUSES, TRANSITIONS, checkTransition };
