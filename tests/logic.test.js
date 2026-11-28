// Run with:  npm test   (uses Node's built-in test runner, no extra packages needed)
const test = require('node:test');
const assert = require('node:assert/strict');

const { buildJobSearch } = require('../src/lib/jobSearch');
const { checkTransition } = require('../src/lib/statusFlow');
const { validateRegistration, validateJob } = require('../src/lib/validate');
const { matchesSignature } = require('../src/lib/fileType');
const { paginate, pageInfo } = require('../src/lib/paginate');

test('job search: no filters returns only open jobs, newest first', () => {
  const s = buildJobSearch({});
  assert.equal(s.where, "j.status = 'open'");
  assert.deepEqual(s.params, []);
  assert.match(s.orderBy, /created_at DESC/);
  assert.equal(s.limit, 10);
  assert.equal(s.offset, 0);
});

test('job search: combines filters with AND and keeps values out of the SQL text', () => {
  const s = buildJobSearch({
    q: 'node', location: 'Lahore', job_type: 'remote', experience_level: 'mid',
    salary_min: '50000', salary_max: '90000', skills: 'node, mysql', employer_id: '3',
  });
  assert.equal(s.error, undefined);
  assert.ok(!s.where.includes('node') && !s.where.includes('Lahore'), 'values must be placeholders');
  const placeholders = (s.where.match(/\?/g) || []).length;
  assert.equal(placeholders, s.params.length);
  assert.deepEqual(s.params.slice(0, 4), ['%node%', '%node%', '%node%', '%node%']);
  assert.ok(s.params.includes('remote') && s.params.includes(50000) && s.params.includes(90000));
  assert.ok(s.params.includes('%mysql%'));
});

test('job search: LIKE wildcards in user input are escaped', () => {
  const s = buildJobSearch({ q: '100%_off' });
  assert.equal(s.params[0], '%100\\%\\_off%');
});

test('job search: rejects bad enum values', () => {
  assert.match(buildJobSearch({ job_type: 'weekend' }).error, /job_type/);
  assert.match(buildJobSearch({ experience_level: 'god' }).error, /experience_level/);
});

test('job search: SQL injection attempts in sort/limit/page cannot reach the query', () => {
  const s = buildJobSearch({ sort: 'id; DROP TABLE jobs', limit: '5; DROP TABLE jobs', page: '-3' });
  assert.match(s.orderBy, /created_at DESC/);
  assert.equal(Number.isInteger(s.limit), true);
  assert.equal(Number.isInteger(s.offset), true);
  assert.equal(s.page, 1);
});

test('job search: pagination limits', () => {
  assert.equal(buildJobSearch({ limit: '999' }).limit, 50);
  const s = buildJobSearch({ page: '3', limit: '20' });
  assert.equal(s.offset, 40);
});

test('status flow: employer pipeline', () => {
  assert.ok(checkTransition('employer', 'applied', 'reviewing').ok);
  assert.ok(checkTransition('employer', 'reviewing', 'shortlisted').ok);
  assert.ok(checkTransition('employer', 'shortlisted', 'interview').ok);
  assert.ok(checkTransition('employer', 'interview', 'offered').ok);
  assert.ok(checkTransition('employer', 'applied', 'rejected').ok);
});

test('status flow: invalid moves are refused', () => {
  assert.equal(checkTransition('employer', 'applied', 'offered').ok, false);      // skipping stages
  assert.equal(checkTransition('employer', 'rejected', 'reviewing').ok, false);   // final state
  assert.equal(checkTransition('employer', 'reviewing', 'reviewing').ok, false);  // no-op
  assert.equal(checkTransition('employer', 'applied', 'withdrawn').ok, false);    // only candidates withdraw
  assert.equal(checkTransition('employer', 'applied', 'banana').ok, false);
});

test('status flow: candidates may only withdraw', () => {
  assert.ok(checkTransition('candidate', 'interview', 'withdrawn').ok);
  assert.equal(checkTransition('candidate', 'applied', 'offered').ok, false);
  assert.equal(checkTransition('candidate', 'withdrawn', 'withdrawn').ok, false);
  assert.equal(checkTransition('candidate', 'rejected', 'withdrawn').ok, false);
});

test('registration validation', () => {
  const ok = validateRegistration({ name: 'Ali Khan', email: ' ALI@Example.com ', password: 'password123', role: 'candidate' });
  assert.equal(ok.value.email, 'ali@example.com');
  assert.ok(validateRegistration({ name: 'A', email: 'a@b.co', password: 'password123', role: 'candidate' }).error);
  assert.ok(validateRegistration({ name: 'Ali', email: 'nope', password: 'password123', role: 'candidate' }).error);
  assert.ok(validateRegistration({ name: 'Ali', email: 'a@b.co', password: 'short', role: 'candidate' }).error);
  assert.ok(validateRegistration({ name: 'Ali', email: 'a@b.co', password: 'password123', role: 'admin' }).error, 'cannot self-register as admin');
  assert.ok(validateRegistration({ name: 'Boss', email: 'b@b.co', password: 'password123', role: 'employer' }).error, 'employer needs company_name');
  assert.equal(
    validateRegistration({ name: 'Boss', email: 'b@b.co', password: 'password123', role: 'employer', company_name: 'Technify' }).value.company_name,
    'Technify'
  );
});

test('job validation', () => {
  const ok = validateJob({ title: 'Node Developer', description: 'Build APIs with Express.', skills: ['node', ' mysql ', ''], salary_min: 100, salary_max: 200 });
  assert.equal(ok.value.skills, 'node,mysql');
  assert.ok(validateJob({ title: 'x', description: 'long enough description' }).error);
  assert.ok(validateJob({ title: 'Valid title', description: 'long enough description', salary_min: 500, salary_max: 100 }).error);
  assert.ok(validateJob({ title: 'Valid title', description: 'long enough description', job_type: 'nope' }).error);
  assert.deepEqual(validateJob({ status: 'closed' }, { partial: true }).value, { status: 'closed' });
  assert.ok(validateJob({ status: 'archived' }, { partial: true }).error);
});

test('resume file signatures (extension must match real content)', () => {
  assert.ok(matchesSignature('.pdf', Buffer.from('%PDF-1.7 ...')));
  assert.ok(matchesSignature('.docx', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0])));
  assert.ok(matchesSignature('.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])));
  assert.equal(matchesSignature('.pdf', Buffer.from('MZ\x90\x00 this is an exe')), false);
  assert.equal(matchesSignature('.exe', Buffer.from('MZ')), false);
  assert.equal(matchesSignature('.pdf', Buffer.alloc(0)), false);
});

test('pagination helper', () => {
  assert.deepEqual(paginate({}), { limit: 10, page: 1, offset: 0 });
  assert.deepEqual(paginate({ page: '2', limit: '5' }), { limit: 5, page: 2, offset: 5 });
  assert.equal(paginate({ limit: '1000' }).limit, 50);
  assert.deepEqual(pageInfo(1, 10, 25), { page: 1, limit: 10, total: 25, pages: 3 });
  assert.equal(pageInfo(1, 10, 0).pages, 1);
});
