import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const environmentPath = fileURLToPath(
  new URL('../src/environments/environment.ts', import.meta.url)
);
const currentEnvironment = await readFile(environmentPath, 'utf8');

function currentValue(property, fallback) {
  const expression = new RegExp(`${property}\\s*:\\s*(['"])(.*?)\\1`);
  return currentEnvironment.match(expression)?.[2] ?? fallback;
}

function stringLiteral(value, property) {
  const expression = new RegExp(`${property}\\s*:\\s*(['"])`);
  const quote = currentEnvironment.match(expression)?.[1] ?? '"';
  const jsonLiteral = JSON.stringify(value);

  if (quote === '"') {
    return jsonLiteral;
  }

  return `'${jsonLiteral.slice(1, -1).replace(/'/g, "\\'")}'`;
}

function configuredValue(name, property, fallback) {
  return process.env[name]?.trim() || currentValue(property, fallback);
}

function hasServiceRoleKey(value) {
  if (/^sb_secret_/i.test(value)) {
    return true;
  }

  const payload = value.split('.')[1];
  if (!payload) {
    return false;
  }

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return claims.role === 'service_role';
  } catch {
    return false;
  }
}

const mapillaryToken = configuredValue(
  'MAPILLARY_TOKEN',
  'mapillaryToken',
  'YOUR_MAPILLARY_ACCESS_TOKEN'
);
const supabaseUrl = configuredValue(
  'SUPABASE_URL',
  'supabaseUrl',
  'https://ebafxydmddnfjywhbpez.supabase.co'
);
const supabaseKey = configuredValue(
  'SUPABASE_KEY',
  'supabaseKey',
  'TU_PUBLISHABLE_KEY'
);

if (hasServiceRoleKey(supabaseKey)) {
  throw new Error('SUPABASE_KEY must be a publishable/anon key, never a service-role key.');
}

const generatedEnvironment = `export const environment = {
  production: true,
  mapillaryToken: ${stringLiteral(mapillaryToken, 'mapillaryToken')},
  supabaseUrl: ${stringLiteral(supabaseUrl, 'supabaseUrl')},
  supabaseKey: ${stringLiteral(supabaseKey, 'supabaseKey')}
};
`;

await writeFile(environmentPath, generatedEnvironment, 'utf8');
console.log('Production environment file prepared.');
