#!/usr/bin/env node
/**
 * Crea la cuenta 'owner' de QA contra una instancia recién levantada de la
 * app (base vacía), igual que la crearía una persona: solicitud desde
 * /request-user y aprobación del admin (licencia activa de 30 días).
 *
 * Lo usa el job `e2e` de .github/workflows/ci.yml, que corre las suites de
 * Cypress contra una app local con Postgres propio. No sirve (ni hace falta)
 * contra producción: ahí la cuenta QA ya existe y vive en los secrets.
 *
 * Uso:
 *   BASE_URL=http://localhost:3001 \
 *   QA_USERNAME=... QA_PASSWORD=... ADMIN_USERNAME=admin ADMIN_PASSWORD=... \
 *   node cypress/scripts/create-qa-account.mjs
 */

const required = (name) => {
  const value = process.env[name];
  if (!value) {
    console.error(`Falta la variable de entorno ${name}`);
    process.exit(1);
  }
  return value;
};

const baseUrl = (process.env.BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const qaUsername = required('QA_USERNAME');
const qaPassword = required('QA_PASSWORD');
const adminUsername = required('ADMIN_USERNAME');
const adminPassword = required('ADMIN_PASSWORD');

async function api(method, path, body, token) {
  const resp = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, data };
}

async function main() {
  const created = await api('POST', '/auth/request-user', {
    username: qaUsername,
    email: `${qaUsername}@opticapp.test`,
    password: qaPassword,
    optics_name: 'Óptica QA (CI)',
  });
  if (created.status !== 201 && created.status !== 200) {
    throw new Error(`No se pudo crear la solicitud de QA (${created.status}): ${JSON.stringify(created.data)}`);
  }

  const admin = await api('POST', '/auth/login', { username: adminUsername, password: adminPassword });
  if (admin.status !== 200) {
    throw new Error(`No se pudo loguear el admin (${admin.status}): ${JSON.stringify(admin.data)}`);
  }
  const adminToken = admin.data.token;

  const requests = await api('GET', '/auth/admin/requests', undefined, adminToken);
  const list = Array.isArray(requests.data) ? requests.data : requests.data.data || requests.data.requests || [];
  const request = list.find((r) => r.username === qaUsername && r.status === 'pending');
  if (!request) {
    throw new Error(`No apareció la solicitud pendiente de ${qaUsername}: ${JSON.stringify(requests.data)}`);
  }

  const approved = await api('POST', `/auth/admin/requests/${request.id}/approve`, {}, adminToken);
  if (approved.status !== 200) {
    throw new Error(`No se pudo aprobar la solicitud (${approved.status}): ${JSON.stringify(approved.data)}`);
  }

  console.log(`Cuenta QA "${qaUsername}" creada y aprobada (licencia activa).`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
