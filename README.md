# Job Portal API (Express + MySQL)

Backend for a job portal: employers post jobs, candidates upload resumes and apply, employers move applications through a hiring pipeline, and everyone gets notifications. Includes an admin API for user management and statistics.

## Setup

Requirements: Node.js 18+ and a running MySQL / MariaDB server (XAMPP, WAMP, MySQL Installer, Docker...).

```bash
npm install
npm start
```

API runs at **http://localhost:4000**. On first start it creates the `job_portal` database and all tables automatically.

Defaults: MySQL user `root`, empty password. To change settings, copy `.env.example` to `.env`, edit it, and run `npm run start:env` (Node 20.6+), or set environment variables:

```bash
# Windows PowerShell
$env:DB_PASSWORD="yourpassword"; $env:JWT_SECRET="a-long-random-string"; npm start
# Linux / macOS
DB_PASSWORD=yourpassword JWT_SECRET=a-long-random-string npm start
```

To get an admin account, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before the first start. The admin is created only if none exists. Public registration can only create `candidate` or `employer` accounts.

Run the logic tests with `npm test` (no database needed).

## Project structure

```
server.js                 starts the server, creates the admin
schema.sql                tables (run automatically)
src/
  app.js                  mounts all routes
  config.js, db.js        settings, MySQL pool + transactions
  middleware/             auth (JWT + roles), upload (multer), errors
  routes/                 auth, jobs, resumes, applications, profiles, notifications, admin
  services/notify.js      creates notifications (add e-mail here later)
  lib/                    job search filters, status workflow, validation, file checks
tests/logic.test.js
```

## Database models

| Table | Purpose |
|---|---|
| `users` | Everyone who logs in; `role` = admin / employer / candidate; `is_active` flag |
| `employers` | Company profile (1 per employer user) |
| `candidates` | Job seeker profile: headline, skills, phone, location |
| `resumes` | Uploaded files per candidate, one marked default |
| `jobs` | Listings: title, description, location, type, level, salary range, skills, open/closed |
| `applications` | Candidate to job, one per pair (UNIQUE), with resume, cover letter, status |
| `application_status_history` | Every status change with note and who made it |
| `notifications` | In-app notifications per user |

## Authentication

Register or log in to get a token, then send it on protected requests:

```
Authorization: Bearer <token>
```

## Endpoints

### Auth
| Method | Path | Body / notes |
|---|---|---|
| POST | `/api/auth/register` | `{name, email, password, role: "candidate"\|"employer", company_name (employers)}` |
| POST | `/api/auth/login` | `{email, password}` returns `{user, token}` |
| GET | `/api/auth/me` | current user |

### Jobs
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/jobs` | public | search, see filters below |
| GET | `/api/jobs/:id` | public | full details + company |
| POST | `/api/jobs` | employer | `{title, description, location, job_type, experience_level, salary_min, salary_max, skills}` |
| GET | `/api/jobs/mine` | employer | own listings with application counts |
| PUT | `/api/jobs/:id` | owner / admin | send only fields to change; `status: "closed"` stops applications |
| DELETE | `/api/jobs/:id` | owner / admin | |
| GET | `/api/jobs/:id/applications` | owner / admin | applicants; filter `?status=shortlisted` |

**Search filters** for `GET /api/jobs` (all optional, combined with AND):

| Param | Meaning |
|---|---|
| `q` | keyword in title, description, skills or company name |
| `location` | partial match |
| `job_type` | `full_time`, `part_time`, `contract`, `internship`, `remote` |
| `experience_level` | `entry`, `mid`, `senior` |
| `salary_min` / `salary_max` | job's pay range overlaps your range |
| `skills` | comma list, job must list all, e.g. `node,mysql` |
| `employer_id` | jobs from one company |
| `sort` | `newest` (default), `oldest`, `salary_high`, `salary_low` |
| `page`, `limit` | pagination (limit max 50) |

Example: `/api/jobs?q=developer&location=lahore&job_type=remote&skills=node&sort=salary_high`

### Profiles
`GET/PUT /api/employers/me` (employer) and `GET/PUT /api/candidates/me` (candidate: `phone, headline, skills, location`).

### Resumes (candidate)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/resumes` | `multipart/form-data`, file field **`resume`**; PDF, DOC or DOCX, max 5 MB |
| GET | `/api/resumes` | my resumes |
| PATCH | `/api/resumes/:id/default` | set default |
| DELETE | `/api/resumes/:id` | |
| GET | `/api/resumes/:id/download` | owner, admin, or an employer who received it in an application |

Uploads are checked by extension **and** by the file's real contents, saved under random names, and only served through the permission check above.

### Applications
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/jobs/:id/apply` | candidate | `{resume_id?, cover_letter?}`; uses default resume if omitted; once per job |
| GET | `/api/applications/mine` | candidate | track applications; `?status=` |
| GET | `/api/applications/:id` | candidate / job's employer / admin | details + status history |
| PATCH | `/api/applications/:id/status` | see below | `{status, note?}` |

**Status workflow**

```
applied -> reviewing -> shortlisted -> interview -> offered
```
- Employers set `reviewing`, `shortlisted`, `interview`, `offered`, or `rejected` (stages can't go backwards and can't be skipped past what the workflow allows).
- Candidates can only set `withdrawn`.
- `rejected` and `withdrawn` are final.

### Notifications
| Event | Who is notified |
|---|---|
| A candidate applies | the job's employer |
| A candidate withdraws | the employer |
| Employer changes status | the candidate (includes the note) |

`GET /api/notifications?unread=true`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`.

### Admin (role `admin`)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/stats` | users by role, jobs by status, applications by status, applications per day (30 days), top 5 jobs |
| GET | `/api/admin/users` | `?role=&active=true\|false&q=&page=` |
| PATCH | `/api/admin/users/:id` | `{is_active: false}` deactivates (they're blocked immediately) |
| DELETE | `/api/admin/users/:id` | removes user and their data |

Admins can also edit or delete any job and change any application status.

## Try it with curl

```bash
# 1. employer registers and posts a job
curl -X POST localhost:4000/api/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Sara","email":"sara@acme.com","password":"password123","role":"employer","company_name":"Acme"}'
# copy the "token" from the response, then:
curl -X POST localhost:4000/api/jobs -H "Content-Type: application/json" -H "Authorization: Bearer EMPLOYER_TOKEN" \
  -d '{"title":"Node.js Developer","description":"Build REST APIs with Express and MySQL.","location":"Lahore","job_type":"full_time","skills":"node,mysql","salary_min":80000,"salary_max":150000}'

# 2. candidate registers, uploads a resume, applies
curl -X POST localhost:4000/api/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Ali","email":"ali@mail.com","password":"password123","role":"candidate"}'
curl -X POST localhost:4000/api/resumes -H "Authorization: Bearer CANDIDATE_TOKEN" -F "resume=@/path/to/cv.pdf"
curl -X POST localhost:4000/api/jobs/1/apply -H "Content-Type: application/json" -H "Authorization: Bearer CANDIDATE_TOKEN" \
  -d '{"cover_letter":"I would love to join."}'

# 3. employer reviews the application
curl -X PATCH localhost:4000/api/applications/1/status -H "Content-Type: application/json" -H "Authorization: Bearer EMPLOYER_TOKEN" \
  -d '{"status":"shortlisted","note":"Great profile"}'
```

You can also use Postman or Thunder Client with the same URLs.

## Notes for going further

- Add rate limiting on `/api/auth/login` (e.g. `express-rate-limit`) before exposing it publicly.
- Keyword search uses `LIKE`, which is fine for thousands of jobs. For very large data, switch to the `FULLTEXT` index already defined on `jobs`.
- E-mail notifications can be added inside `src/services/notify.js` (e.g. with `nodemailer`), since every notification passes through it.
