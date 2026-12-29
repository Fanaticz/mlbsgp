'use strict';
// Deletes a check's temp folder: require('./_rmdir')(dir). A script the check's killed server had started can still write a
// file while the folder goes, and rmSync's own retries are of the last step alone and never see the new file (ENOTEMPTY;
// it stopped two deploys on 12-29). So the whole delete is tried again. A folder left behind is said, and is not
// a failure: every check in it had passed or failed already.
const fs = require('fs');
module.exports = dir => {
  for (let i = 1; ; i++) {
    try { return fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {
      if (i === 40) return console.log(`left behind: ${dir} (${e.code})`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
};
