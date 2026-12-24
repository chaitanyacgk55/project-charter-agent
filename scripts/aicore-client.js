// scripts/aicore-client.js
// Thin client for SAP Generative AI Hub (SAP AI Core). Reads credentials from env
// vars (locally from .env via dotenv; on Kyma from the project-charter-secrets
// Secret mounted into the pod). Invokes the Claude deployment used by the
// growActive tool suite (AICORE_DEPLOYMENT_ID / AICORE_RESOURCE_GROUP).

let cachedToken = null;
let tokenExpiry = 0;

async function getToken() {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;

  const authUrl = process.env.AICORE_AUTH_URL;
  const clientId = process.env.AICORE_CLIENT_ID;
  const clientSecret = process.env.AICORE_CLIENT_SECRET;

  if (!authUrl || !clientId || !clientSecret) {
    throw new Error(
      'AI Core credentials missing. Check AICORE_AUTH_URL, AICORE_CLIENT_ID, AICORE_CLIENT_SECRET in your .env (local) or Kubernetes Secret (Kyma).'
    );
  }

  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`${authUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`AI Core auth failed: HTTP ${res.status} — ${text.slice(0, 500)}`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiry = Date.now() + (data.expires_in - 60) * 1000; // refresh 1 min before expiry
  return cachedToken;
}

// Invoke the Claude deployment. system + userMessage are plain strings.
// Returns { text, usage, model } so callers can audit-log tokens + model.
async function invokeClaude({ system, userMessage, maxTokens = 16000 }) {
  const baseUrl = process.env.AICORE_BASE_URL;
  const deploymentId = process.env.AICORE_DEPLOYMENT_ID;
  const resourceGroup = process.env.AICORE_RESOURCE_GROUP || 'default';

  if (!baseUrl || !deploymentId) {
    throw new Error('AI Core deployment not configured (AICORE_BASE_URL / AICORE_DEPLOYMENT_ID).');
  }

  const token = await getToken();
  const url = `${baseUrl}/v2/inference/deployments/${deploymentId}/invoke`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'AI-Resource-Group': resourceGroup,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: userMessage }],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    const diag =
      `AI Core inference failed: HTTP ${res.status}\n` +
      `  URL:            ${url}\n` +
      `  resourceGroup:  ${resourceGroup}\n` +
      `  deploymentId:   ${deploymentId}\n` +
      `  response:       ${text.slice(0, 800)}`;
    throw new Error(diag);
  }

  const data = await res.json();
  const textBlock = (data.content || []).find(b => b.type === 'text');
  if (!textBlock) {
    throw new Error('No text block in Claude response: ' + JSON.stringify(data).slice(0, 500));
  }
  return { text: textBlock.text, usage: data.usage || null, model: data.model || null };
}

module.exports = { invokeClaude };
