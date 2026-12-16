// Loads .env.test BEFORE the app reads its config (tests use the flowly_test database).
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env.test'), override: true, quiet: true });
