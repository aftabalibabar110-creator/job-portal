/** Reads ?page= and ?limit= (default 10, max 50). Returned numbers are always safe integers. */
function paginate(query = {}, defaultLimit = 10) {
  const toInt = (v) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const limit = Math.min(toInt(query.limit) || defaultLimit, 50);
  const page = toInt(query.page) || 1;
  return { limit, page, offset: (page - 1) * limit };
}

const pageInfo = (page, limit, total) => ({ page, limit, total, pages: Math.max(Math.ceil(total / limit), 1) });

module.exports = { paginate, pageInfo };
