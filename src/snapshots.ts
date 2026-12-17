// src/snapshots.ts — las cuentas congeladas de cada emision, por txId.
// PRIVADO: vive al lado de los libros, nunca en el sitio publico
// (check:public lo tiene que seguir frenando).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DemoUser } from './entity-data';

const TX = /^[0-9a-fA-F]+$/;
const file = (dir: string, txId: string) => {
  if (!TX.test(txId)) throw new Error(`txId invalido: ${txId}`);
  return path.join(dir, `${txId}.json`);
};

export function saveSnapshot(dir: string, txId: string, users: DemoUser[]): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file(dir, txId), JSON.stringify(users));
}

export function loadSnapshot(dir: string, txId: string): DemoUser[] | null {
  const f = file(dir, txId);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
