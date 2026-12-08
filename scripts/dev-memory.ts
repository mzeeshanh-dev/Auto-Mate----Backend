/** Local trial without Atlas: starts an in-memory MongoDB and the dev server with throwaway secrets. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';

async function main() {
  const mongo = await MongoMemoryServer.create();
  const password = `Demo-${randomBytes(9).toString('base64url')}`;
  const env = {
    ...process.env,
    MONGODB_URI: mongo.getUri('automate-dev'),
    JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
    ENCRYPTION_MASTER_KEY: randomBytes(32).toString('base64'),
    CRON_SECRET: randomBytes(24).toString('base64url'),
    ADMIN_BOOTSTRAP_EMAIL: 'admin@automate.local',
    ADMIN_BOOTSTRAP_PASSWORD: password,
  };
  console.log(`\nAdmin sign-in (this run only): admin@automate.local / ${password}\nData is lost when this process stops.\n`);
  const server = spawn('npx', ['next', 'dev', '-p', process.env.PORT ?? '3000'], { env, stdio: 'inherit', shell: true });
  server.on('exit', async (code) => { await mongo.stop(); process.exit(code ?? 0); });
}

void main();
