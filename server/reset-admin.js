import dotenv from 'dotenv';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { emitKeypressEvents } from 'node:readline';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
dotenv.config({ path: path.join(root, '.env') });

if (!process.stdin.isTTY) {
  console.error('Run this command in an interactive terminal.');
  process.exit(1);
}

const db = new Database(path.join(here, 'digiscale.sqlite'));
const terminal = createInterface({ input: process.stdin, output: process.stdout });
const ask = (prompt) => new Promise((resolve) => terminal.question(prompt, resolve));

function askHidden(prompt) {
  return new Promise((resolve) => {
    const input = process.stdin;
    process.stdout.write(prompt);
    emitKeypressEvents(input);
    input.setRawMode(true);
    input.resume();
    let value = '';
    function onKeypress(character, key) {
      if (key?.ctrl && key.name === 'c') {
        input.setRawMode(false);
        input.off('keypress', onKeypress);
        terminal.close();
        process.exit(130);
      }
      if (key?.name === 'return' || key?.name === 'enter') {
        input.setRawMode(false);
        input.off('keypress', onKeypress);
        process.stdout.write('\n');
        resolve(value);
      } else if (key?.name === 'backspace') {
        value = value.slice(0, -1);
      } else if (!key?.ctrl && !key?.meta && character) {
        value += character;
      }
    }
    input.on('keypress', onKeypress);
  });
}

try {
  const defaultEmail = process.env.ADMIN_EMAIL || '';
  const emailInput = await ask(`Admin email${defaultEmail ? ` [${defaultEmail}]` : ''}: `);
  const email = (emailInput.trim() || defaultEmail).toLowerCase();
  if (!email) throw new Error('Admin email is required.');

  const password = await askHidden('New password (input hidden): ');
  if (password.length < 12) throw new Error('Use a password with at least 12 characters.');
  const confirmation = await askHidden('Confirm password: ');
  if (password !== confirmation) throw new Error('Passwords do not match.');

  db.prepare(`INSERT INTO admins(email, password_hash) VALUES(?, ?)
    ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash`)
    .run(email, bcrypt.hashSync(password, 12));
  console.log(`Admin credentials updated for ${email}. Certificate records were kept.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  terminal.close();
  db.close();
}
