const express = require('express');
const { notFound, errorHandler } = require('./middleware/errors');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/resumes', require('./routes/resumes'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/profiles'));     // /employers/me, /candidates/me
app.use('/api', require('./routes/applications')); // /jobs/:id/apply, /applications/...

app.use(notFound);
app.use(errorHandler);

module.exports = app;
