import { describe, expect, it, vi } from 'vitest';
import { ModelScopeError, rerankWithModelScope } from '../src/ai/modelscope';
import type { AiCandidateProfile } from '../shared/ai-screening';

const FAKE_KEY = 'fake-modelscope-token-for-unit-test-only';
const ENV = { MODELSCOPE_API_KEY: FAKE_KEY };

const PROFILES: AiCandidateProfile[] = [
  {
    ref: 'c1',
    title: '大学物理 期末复习提纲',
    type: '笔记',
    course: '大学物理 · phys101',
    college: '物理科学与技术学院',
    tags: ['期末复习'],
    description: '力学与电磁学公式整理。',
  },
  {
    ref: 'c2',
    title: '线性代数 期末试卷',
    type: '试卷',
    course: '线性代数 · math102',
    college: '数学科学学院',
    tags: ['期末'],
    description: '历年真题。',
  },
];

function okResponse(content: string): Response {
  return new Response(JSON.stringify({ model: 'Qwen/Qwen3.8-Flash-Next', choices: [{ message: { content } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('魔搭备用通道（Worker 服务端调用）', () => {
  it('只向魔搭 API-Inference 发请求：Qwen3.8-Flash-Next、关闭思考、不强制 json_object，令牌只在 Authorization 头', async () => {
    const fetchImpl = vi.fn(async () => okResponse('{"matches":[{"ref":"c1","reason":"物理复习提纲匹配","score":93},{"ref":"c99","reason":"伪造编号"}]}'));
    const matches = await rerankWithModelScope(ENV, '大物', PROFILES, { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(matches).toEqual([{ ref: 'c1', reason: '物理复习提纲匹配', score: 93 }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api-inference.modelscope.cn/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${FAKE_KEY}`);
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    const rawBody = String(init.body);
    expect(rawBody).not.toContain(FAKE_KEY);
    const body = JSON.parse(rawBody);
    expect(body).toMatchObject({
      model: 'Qwen/Qwen3.8-Flash-Next',
      enable_thinking: false,
      temperature: 0.1,
      max_tokens: 1400,
      stream: false,
    });
    // 不照搬 GLM 专有参数，也不依赖所有魔搭模型未必支持的结构化输出字段。
    expect(body.thinking).toBeUndefined();
    expect(body.response_format).toBeUndefined();
    expect(body.tools).toBeUndefined();
    expect(body.messages[0].content).toContain('不可信');
    expect(body.messages[1].content).toContain('大物');
    expect(body.messages[1].content).toContain('大学物理 期末复习提纲');
    expect(body.messages[1].content).not.toContain(FAKE_KEY);
  });

  it('允许通过环境变量覆盖网关地址和模型；兼容数组分片 content 并严格按白名单截断', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: [{ type: 'text', text: '{"matches":[{"ref":"c2",' }, { type: 'text', text: '"reason":"线代试卷相关"}]}' }] } }],
    }), { status: 200 }));
    const matches = await rerankWithModelScope(
      { MODELSCOPE_API_KEY: FAKE_KEY, MODELSCOPE_BASE_URL: 'https://gateway.example.com/v1/' },
      '线代',
      PROFILES,
      { fetchImpl: fetchImpl as unknown as typeof fetch, model: 'Qwen/test-model' },
    );
    expect(matches).toEqual([{ ref: 'c2', reason: '线代试卷相关' }]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gateway.example.com/v1/chat/completions');
    expect(JSON.parse(String(init.body)).model).toBe('Qwen/test-model');
  });

  it('没有配置 MODELSCOPE_API_KEY 时直接报未配置，不发任何网络请求', async () => {
    const fetchImpl = vi.fn();
    await expect(rerankWithModelScope({}, '大物', PROFILES, { fetchImpl: fetchImpl as unknown as typeof fetch }))
      .rejects.toMatchObject({ name: 'ModelScopeError', code: 'NOT_CONFIGURED' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('401/403/402/409/429/5xx 映射为脱敏错误，不回传令牌、上游响应体或畸形成功', async () => {
    const cases: Array<[number, string]> = [
      [401, 'AUTH'], [403, 'AUTH'], [402, 'BALANCE'], [409, 'BALANCE'], [429, 'RATE'], [500, 'UNAVAILABLE'], [503, 'UNAVAILABLE'],
    ];
    for (const [status, code] of cases) {
      const fetchImpl = vi.fn(async () => new Response(`{"error":{"message":"upstream says bad token ${FAKE_KEY}"}}`, { status }));
      try {
        await rerankWithModelScope(ENV, '大物', PROFILES, { fetchImpl: fetchImpl as unknown as typeof fetch });
        throw new Error('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ModelScopeError);
        expect((err as ModelScopeError).code).toBe(code);
        expect(String((err as Error).message)).not.toContain(FAKE_KEY);
        expect(String((err as Error).message)).not.toContain('upstream says');
      }
    }
  });

  it('网络异常/超时/空内容/仅思考内容/坏 JSON/缺失 matches 只抛安全错误，不返回伪造结果', async () => {
    const network = vi.fn(async () => {
      throw new TypeError(`fetch failed with ${FAKE_KEY}`);
    });
    await expect(rerankWithModelScope(ENV, '大物', PROFILES, { fetchImpl: network as unknown as typeof fetch }))
      .rejects.toMatchObject({ code: 'NETWORK' });
    const aborted = vi.fn(async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    });
    await expect(rerankWithModelScope(ENV, '大物', PROFILES, { fetchImpl: aborted as unknown as typeof fetch }))
      .rejects.toMatchObject({ code: 'TIMEOUT' });

    const empty = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), { status: 200 }));
    await expect(rerankWithModelScope(ENV, '大物', PROFILES, { fetchImpl: empty as unknown as typeof fetch }))
      .rejects.toMatchObject({ code: 'EMPTY' });
    // 思考字段不是答案：正文为空时不能把 reasoning_content 当作筛选结果。
    const reasoningOnly = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '', reasoning_content: '{"matches":[{"ref":"c1","reason":"思考内容"}]}' } }],
    }), { status: 200 }));
    await expect(rerankWithModelScope(ENV, '大物', PROFILES, { fetchImpl: reasoningOnly as unknown as typeof fetch }))
      .rejects.toMatchObject({ code: 'EMPTY' });
    for (const raw of ['not json', '{"choices":[]}', '{"choices":[{"message":{"content":"not json"}}]}']) {
      const bad = vi.fn(async () => new Response(raw, { status: 200 }));
      try {
        await rerankWithModelScope(ENV, '大物', PROFILES, { fetchImpl: bad as unknown as typeof fetch });
        throw new Error('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ModelScopeError);
        expect(['EMPTY', 'FORMAT']).toContain((err as ModelScopeError).code);
        expect(String((err as Error).message)).not.toContain(FAKE_KEY);
      }
    }
  });
});
