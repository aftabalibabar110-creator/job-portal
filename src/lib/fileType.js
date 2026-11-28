const fs = require('fs');

// Allowed resume types: extension -> expected first bytes ("magic number") of the file.
const ALLOWED = {
  '.pdf': [Buffer.from('%PDF')],
  '.docx': [Buffer.from([0x50, 0x4b, 0x03, 0x04])], // ZIP container
  '.doc': [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])], // legacy OLE container
};

/** Checks that a buffer really looks like the type its extension claims (the browser's mime type can be faked). */
function matchesSignature(ext, head) {
  const sigs = ALLOWED[ext.toLowerCase()];
  if (!sigs) return false;
  return sigs.some((sig) => head.length >= sig.length && head.subarray(0, sig.length).equals(sig));
}

function fileLooksValid(filePath, ext) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(8);
    const n = fs.readSync(fd, head, 0, 8, 0);
    return matchesSignature(ext, head.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { ALLOWED, matchesSignature, fileLooksValid };
