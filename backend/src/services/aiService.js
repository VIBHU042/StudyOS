// Optional AI Study Coach via FreeLLMAPI (https://github.com/tashfeenahmed/freellmapi)
// OpenAI-compatible POST ${FREELLMAPI_BASE_URL}/chat/completions with Authorization: Bearer <key>
const env = require('../config/env');
const { badRequest } = require('../utils/errors');

function getAiStatus() {
  return {
    configured: Boolean(env.freeLlmApiKey && env.freeLlmBaseUrl),
    baseUrl: env.freeLlmBaseUrl,
    model: env.freeLlmModel || 'auto',
    provider: 'FreeLLMAPI (OpenAI-compatible)'
  };
}

async function askFreeLlm({ systemPrompt, userPrompt, model }) {
  if (!env.freeLlmApiKey) {
    throw badRequest('AI Study Coach is not configured. Set FREELLMAPI_API_KEY in your backend .env (from https://github.com/tashfeenahmed/freellmapi).');
  }
  const url = `${env.freeLlmBaseUrl}/chat/completions`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.freeLlmApiKey}`
    },
    body: JSON.stringify({
      model: model || env.freeLlmModel || 'auto',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.4,
      max_tokens: 700
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw badRequest(`FreeLLMAPI returned HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content || '';
  return {
    reply: content.trim(),
    model: data?.model || model || env.freeLlmModel || 'auto',
    routedVia: resp.headers.get('x-routed-via') || null
  };
}

module.exports = { getAiStatus, askFreeLlm };
