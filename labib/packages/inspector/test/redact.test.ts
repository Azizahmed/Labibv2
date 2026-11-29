import { describe, expect, it } from 'vitest';
import { REDACTED, isSecretName, makeRedactor, secretList } from '../src/redact';

describe('redaction', () => {
  const r = makeRedactor(['agent-token-1234567890', 'hunter2-vault-password', 'sk-user-saved-key-abcdef']);

  it('replaces secrets by name: properties and the { name, value } pairs ACP sends env and headers as', () => {
    const { data } = r.value({
      sessionId: 's1',
      mcpServers: [{
        name: 'appubot', command: 'node', args: ['bridge.mjs'],
        env: [{ name: 'APPUBOT_TOKEN', value: 'whatever-it-is' }, { name: 'APPUBOT_THREAD_ID', value: 'thr_1' }],
        headers: [{ name: 'Authorization', value: 'Bearer abc' }],
      }],
      env: { ANTHROPIC_API_KEY: 'x-y-z', CLAUDE_CODE_OAUTH_TOKEN: 'abc', HOME: '/home/me' },
      password: 'p', apiKey: 'k', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 }, maxTokens: 100,
    }) as { data: Record<string, any> };
    const server = data.mcpServers[0];
    expect(server.env).toEqual([{ name: 'APPUBOT_TOKEN', value: REDACTED }, { name: 'APPUBOT_THREAD_ID', value: 'thr_1' }]);
    expect(server.headers[0].value).toBe(REDACTED);
    expect(data.env).toEqual({ ANTHROPIC_API_KEY: REDACTED, CLAUDE_CODE_OAUTH_TOKEN: REDACTED, HOME: '/home/me' });
    expect(data.password).toBe(REDACTED);
    expect(data.apiKey).toBe(REDACTED);
    // counts of tokens are not secrets
    expect(data.usage).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });
    expect(data.maxTokens).toBe(100);
  });

  it('replaces the secrets the computer knows wherever they appear in text', () => {
    const { data } = r.value({ content: [{ type: 'text', text: 'cat ~/.keys → OPENAI=sk-user-saved-key-abcdef and the token agent-token-1234567890, pw hunter2-vault-password.' }] }) as { data: any };
    const text: string = data.content[0].text;
    expect(text).not.toContain('sk-user-saved-key-abcdef');
    expect(text).not.toContain('agent-token-1234567890');
    expect(text).not.toContain('hunter2-vault-password');
    expect(text.match(/\[redacted\]/g)).toHaveLength(3);
  });

  it('replaces what looks like a token, in any text', () => {
    const plain = makeRedactor();
    const cases: [string, string][] = [
      ['key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA end', 'sk-ant-api03'],
      ['ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'ghp_'],
      ['github_pat_11AAAAAAAAAAAAAAAAAAAA_bbbb', 'github_pat_'],
      ['xoxb-123456789012-abcdefghij', 'xoxb-'],
      ['AKIAABCDEFGHIJKLMNOP', 'AKIA'],
      ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'eyJhbGci'],
      ['Authorization: Bearer abc123def456ghi789', 'abc123def456'],
      ['OPENAI_API_KEY=sk-123 GITHUB_TOKEN="ghs_x1" export MY_SECRET=\'s3cr3t\'', 's3cr3t'],
      ['{"access_token": "ya29.a0AfH6SMB", "refresh_token":"1//0g"}', 'ya29'],
      ['https://example.com/cb?code=4%2F0Ad&state=ok&token=abc.def', 'abc.def'],
      ['-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----', 'b3BlbnNzaC1'],
    ];
    for (const [input, secret] of cases) {
      const out = plain.text(input);
      expect(out, input).not.toContain(secret);
      expect(out, input).toContain(REDACTED);
    }
    // what only looks a little like it stays
    expect(plain.text('Basic authentication is off; tokens: 15')).toBe('Basic authentication is off; tokens: 15');
    expect(plain.text('state=ok')).toBe('state=ok');
  });

  it('cuts long texts (a picture’s base64), long lists and deep nesting, and catches a secret across the cut', () => {
    const cut = makeRedactor(['secret-across-the-cut'], { maxString: 20, maxItems: 3, maxDepth: 3 });
    const { data, size } = cut.value({
      image: 'A'.repeat(15) + 'secret-across-the-cut' + 'B'.repeat(1000),
      list: [1, 2, 3, 4, 5],
      deep: { a: { b: { c: { d: 1 } } } },
    }) as { data: any; size: number };
    expect(data.image.startsWith('AAAAAAAAAAAAAAA')).toBe(true);
    expect(data.image).not.toContain('secret-a');
    expect(data.image).toMatch(/…\[\+\d+ chars\]$/);
    expect(data.list).toEqual([1, 2, 3, '[+2 more]']);
    expect(data.deep.a.b).toBe('[…]');
    expect(size).toBeLessThan(200);
  });

  it('copies: the message it was given is left as it was', () => {
    const msg = { params: { env: { APPUBOT_TOKEN: 'abcdef' } } };
    r.value(msg);
    expect(msg.params.env.APPUBOT_TOKEN).toBe('abcdef');
  });

  it('looks for secrets long enough not to be words, longest first, once each', () => {
    expect(secretList(['abc', 'abcdefgh', 'abcdefgh', ' longer-secret ', null, undefined])).toEqual(['longer-secret', 'abcdefgh']);
    expect(isSecretName('APPUBOT_TOKEN')).toBe(true);
    expect(isSecretName('clientSecret')).toBe(true);
    expect(isSecretName('outputTokens')).toBe(false);
    expect(isSecretName('toolCallId')).toBe(false);
  });
});
