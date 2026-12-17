import { loadClientTokenRegistry, clientAccountFromRequest, authorizeClientInclusion } from '../api/access';
import { accountIdHex, loadUsers, toClientAccount } from '../src/entity-data';

let failures = 0;
const expect = (condition: boolean, message: string) => {
  if (!condition) {
    failures++;
    console.error(`FAIL ${message}`);
  }
};

const token = '0123456789abcdef';
const registry = loadClientTokenRegistry(JSON.stringify({ [token]: 'AX-2026-0001' }));
expect(
  clientAccountFromRequest(
    { headers: { authorization: `Bearer ${token}` } } as never,
    registry,
  ) === 'AX-2026-0001',
  'a valid bearer token resolves only its configured account',
);
expect(
  clientAccountFromRequest(
    { headers: { authorization: 'Bearer wrong-token-value' } } as never,
    registry,
  ) === null,
  'an unknown bearer token is rejected',
);

for (const invalid of ['[]', '{bad', JSON.stringify({ short: 'AX-1' })]) {
  let rejected = false;
  try {
    loadClientTokenRegistry(invalid);
  } catch {
    rejected = true;
  }
  expect(rejected, `invalid token configuration is rejected: ${invalid}`);
}

// El parametro `tx` (verificacion por fecha) no puede saltear el chequeo por cuenta.
const authz = (qs: string, who: string | null) =>
  authorizeClientInclusion(new URLSearchParams(qs), who);
const denied = authz('account=AX-2026-0002&tx=abcd', 'AX-2026-0001');
expect(!denied.ok && denied.status === 403, 'a token for account A asking account B with ?tx= still gets 403');
const own = authz('tx=abcd', 'AX-2026-0001');
expect(own.ok && own.account === 'AX-2026-0001', 'with ?tx= and no account the answer is still the token account');
const anon = authz('account=AX-2026-0001&tx=abcd', null);
expect(!anon.ok && anon.status === 401, 'no token is rejected even with ?tx=');

const users = loadUsers();
expect(users.length === 16, 'demo book keeps exactly 16 client accounts');
expect(
  accountIdHex('AX-2026-0001') ===
    '337966da27e918cc834af59d097312cd794ff4743e2420f37599e45cd99c5873',
  'the account-id domain and encoding stay stable',
);
for (const user of users) {
  expect(user.idHex === accountIdHex(user.account), `${user.account} has a deterministic id`);
  try {
    toClientAccount(user);
  } catch {
    expect(false, `${user.account} converts to a circuit client`);
  }
}

let tamperedIdRejected = false;
try {
  toClientAccount({ ...users[0], idHex: '00'.repeat(32) });
} catch {
  tamperedIdRejected = true;
}
expect(tamperedIdRejected, 'an id that is not bound to its account is rejected');

console.log(failures === 0 ? 'Access checks: OK' : `Access checks: ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
