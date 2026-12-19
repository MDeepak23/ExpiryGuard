import { createApp } from './app.js';
export async function start(env = process.env) {
  const isDemo = env.DEMO === '1',
    port = Number(env.PORT || 3030),
    host = env.BIND_HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && isDemo) throw Error('Use private accounts for public hosting.');
  if (!isDemo && !env.MONGO_URI) throw Error('Configure MONGO_URI or run the local demo.');
  const service = await createApp({
    demo: isDemo,
    uri: env.MONGO_URI,
    dbName: env.MONGO_DB || 'expiryguard',
    file: isDemo ? './data/demo.json' : undefined,
    accounts: isDemo ? undefined : { manager: env.MANAGER_PASSWORD, staff: env.STAFF_PASSWORD },
    mlUrl: env.ML_URL,
    webOrigin: env.WEB_ORIGIN,
  });
  const server = service.app.listen(port, host, () => {
    console.log('ExpiryGuard · ' + service.db.mode + ' · http://127.0.0.1:' + port);
    if (process.platform === 'win32' && env.OPEN_BROWSER === '1')
      import('node:child_process').then(({ execFile }) =>
        execFile('explorer.exe', ['http://127.0.0.1:' + port])
      );
  });
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => server.close(() => service.close()));
  return server;
}
