// scripts/snapshots-check.ts — el archivo de snapshots: escribe, lee, y no
// acepta un txId que se escape del directorio.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import { saveSnapshot, loadSnapshot } from '../src/snapshots';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asfalia-snap-'));
const users = [{ account: 'A-1', name: 'x', cents: '100', idHex: 'aa', saltHex: 'bb' }];

saveSnapshot(dir, 'ab12', users);
assert.deepEqual(loadSnapshot(dir, 'ab12'), users);
assert.equal(loadSnapshot(dir, 'ffff'), null);
assert.throws(() => saveSnapshot(dir, '../evil', users), /txId/);
assert.throws(() => loadSnapshot(dir, '../evil'), /txId/);
console.log('  snapshots: OK');
