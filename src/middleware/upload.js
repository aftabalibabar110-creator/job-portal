const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const { ALLOWED } = require('../lib/fileType');
const { HttpError } = require('./errors');

fs.mkdirSync(config.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadDir),
  // Random name on disk: the user's file name is never used as a path.
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadResume = multer({
  storage,
  limits: { fileSize: config.maxResumeBytes, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED[ext]) return cb(new HttpError(400, 'Resume must be a PDF, DOC or DOCX file.'));
    cb(null, true);
  },
}).single('resume'); // form field name: "resume"

module.exports = { uploadResume };
