import { start } from '../api/server.js';
start({ ...process.env, DEMO: '1', MONGO_URI: '' }).catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
