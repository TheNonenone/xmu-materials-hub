import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import {
  WORKER_AI_DAILY_NEURON_BUDGET,
  WorkerAiError,
  estimateEmbeddingReservation,
  estimateWorkerChatReservation,
  rerankWithWorkersAi,
  workerChatNeuronCost,
} from '../src/ai/workers-ai';
import type { AiCandidateProfile } from '../shared/ai-screening';

const PROFILE: AiCandidateProfile = {
  ref: 'c1',
  title: '计算机网络与通信期中试卷及部分答案解析资料包',
  type: '试卷',
  course: '计算机网络 · cl1joas',
  college: '信息学院',
  tags: ['计算机网络', '期中试卷', '答案解析'],
  description: '计算机网络与通信课程的期中复习材料。',
};

function fakeEnv(options: { allowBudget?: boolean; failAi?: boolean } = {}) {
  const sqlLog: string[] = [];
  const binds: unknown[][] = [];
  const run = vi.fn(async () => {
    if (options.failAi) throw new Error('upstream unavailable');
    return {
      choices: [{
        message: {
          content: '{"matches":[{"ref":"c99","reason":"伪造编号"},{"ref":"c1","reason":"计算机网络与通信期中试卷符合需求"}]}',
        },
      }],
      usage: { prompt_tokens: 10_000, completion_tokens: 300 },
    };
  });
  const DB = {
    prepare(sql: string) {
      sqlLog.push(sql);
      return {
        bind(...args: unknown[]) {
          return {
            async run() {
              binds.push(args);
              if (sql.includes('reserved_neurons + spent_neurons +')) {
                return { meta: { changes: options.allowBudget === false ? 0 : 1 } };
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  return { env: { DB, AI: { run } } as unknown as Env, run, sqlLog, binds };
}

describe('Workers AI 免费通道的预算与精排', () => {
  it('Neurons 费用按 GLM-4.7-Flash 免费额度价目计算，预留额覆盖输入与最大输出', () => {
    const messages = [{ role: 'user', content: '计网 期末'.repeat(100) }];
    const reserve = estimateWorkerChatReservation(messages, 1_400);
    expect(reserve).toBeGreaterThan(workerChatNeuronCost(1_000, 1_400));
    expect(workerChatNeuronCost(10_000, 300)).toBe(66);
    expect(estimateEmbeddingReservation(['计算机网络期中复习资料'])).toBeGreaterThan(0);
    expect(WORKER_AI_DAILY_NEURON_BUDGET).toBeLessThan(10_000);
  });

  it('服务端用 env.AI 调 GLM-4.7-Flash：关闭思考、JSON 模式、只采纳白名单，且先原子预留再结算', async () => {
    const { env, run, sqlLog } = fakeEnv();
    const matches = await rerankWithWorkersAi(env, '计网', [PROFILE]);
    expect(matches).toEqual([{ ref: 'c1', reason: '计算机网络与通信期中试卷符合需求' }]);
    expect(run).toHaveBeenCalledTimes(1);
    const [model, input] = run.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(model).toBe('@cf/zai-org/glm-4.7-flash');
    expect(input.response_format).toEqual({ type: 'json_object' });
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(input.stream).toBe(false);
    expect(input.max_tokens).toBe(1_400);
    const raw = JSON.stringify(input);
    expect(raw).not.toContain('worker-ai-byok-key');
    expect(raw).toContain('queryAliases');
    expect(raw).toContain('计算机网络');
    expect(sqlLog.some((sql) => sql.includes('reserved_neurons = reserved_neurons +'))).toBe(true);
    expect(sqlLog.some((sql) => sql.includes('reserved_neurons = MAX(0'))).toBe(true);
    // 实际 usage：10,000 输入 + 300 输出 = 66 Neurons。
    expect(sqlLog.filter((sql) => sql.includes('reserved_neurons = MAX(0'))).toHaveLength(1);
  });

  it('日预算不足时在调用模型前直接停用，不请求 Workers AI、不产生未计量调用', async () => {
    const { env, run, sqlLog } = fakeEnv({ allowBudget: false });
    await expect(rerankWithWorkersAi(env, '高数', [PROFILE])).rejects.toMatchObject({
      name: 'WorkerAiError',
      code: 'QUOTA',
    });
    expect(run).not.toHaveBeenCalled();
    expect(sqlLog.some((sql) => sql.includes('reserved_neurons = MAX(0'))).toBe(false);
  });

  it('未绑定 AI 或上游失败只抛安全错误，不泄露上游内容；失败时保守占用预留额度', async () => {
    const missing = { DB: {} } as unknown as Env;
    await expect(rerankWithWorkersAi(missing, '高数', [PROFILE])).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    const { env, sqlLog } = fakeEnv({ failAi: true });
    try {
      await rerankWithWorkersAi(env, '高数', [PROFILE]);
      throw new Error('should fail');
    } catch (err) {
      expect(err).toBeInstanceOf(WorkerAiError);
      expect((err as WorkerAiError).code).toBe('UNAVAILABLE');
      expect((err as Error).message).not.toContain('upstream unavailable');
    }
    expect(sqlLog.filter((sql) => sql.includes('reserved_neurons = MAX(0'))).toHaveLength(1);
  });
});
