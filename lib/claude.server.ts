import { providerError } from './tools.server';

export type ClaudeBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string | object[]; is_error?: boolean }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

export type ClaudeMessage = { role: 'assistant' | 'user'; content: string | ClaudeBlock[] | object[] };

export async function claude(system: string, messages: ClaudeMessage[], tools?: object[], maximum = 2600) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('The Claude editing agent requires ANTHROPIC_API_KEY on the server.');
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-6',
      max_tokens: maximum, system, messages, ...(tools ? { tools } : {}),
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw providerError(response, 'Claude');
  return await response.json() as { content: ClaudeBlock[]; stop_reason: string };
}

export function textFrom(blocks: ClaudeBlock[]) {
  return blocks.filter((part) => part.type === 'text').map((part) => part.text).join('\n').trim();
}
