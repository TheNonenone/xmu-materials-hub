import type { ErrorCode } from '../../shared/types';
import { ERROR_CODES } from '../../shared/types';
import { ASSET_RE, MAX_ASSET_BYTES, SHA256_RE, TAG_RE } from '../../shared/naming';
import type { Env } from '../env';
import { getRelease, getRepo, isValidOwner, isValidRepoName, type GhAsset } from './client';

export type WarningCode = 'NAME_MISMATCH' | 'FORK_REPO' | 'DIGEST_UNAVAILABLE' | 'DEV_MOCK';

export interface VerifyWarning {
  code: WarningCode;
  message: string;
}

export interface VerifyInput {
  repoOwner: string;
  repoName: string;
  tag: string;
  assetName: string;
  assetSize: number;
  sha256: string;
}

export interface VerifyResult {
  ok: boolean;
  code?: ErrorCode;
  message?: string;
  warnings: VerifyWarning[];
  mocked?: boolean;
  asset?: {
    id: number | null;
    name: string;
    size: number;
    digest: string | null;
  };
  release?: {
    tag: string;
    html_url: string;
    draft: boolean;
    prerelease: boolean;
    asset_count: number;
  };
  repo?: {
    full_name: string;
    default_branch: string | null;
    fork: boolean;
    private: boolean;
  };
}

function failure(code: ErrorCode, message?: string, warnings: VerifyWarning[] = []): VerifyResult {
  return { ok: false, code, message: message ?? ERROR_CODES[code], warnings };
}

function normalizeDigest(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (s.startsWith('sha256:')) return s.slice(7);
  return /^[0-9a-f]{64}$/.test(s) ? s : null;
}

/**
 * DESIGN.md §6 的 8 项校验。
 * 注意：第 6 项（sha256 是否已被收录）需要查库，在 API 层做。
 */
export async function verifyRelease(
  env: Env,
  input: VerifyInput,
  opts: { mock: boolean },
): Promise<VerifyResult> {
  const warnings: VerifyWarning[] = [];

  // ---- 本地格式校验：先挡掉明显不合格的输入，省一次 GitHub 调用 ----
  if (!isValidOwner(input.repoOwner) || !isValidRepoName(input.repoName)) {
    return failure('REPO_NOT_FOUND', '仓库名不合法，GitHub 用户名/仓库名只允许字母、数字、连字符与点');
  }
  if (!TAG_RE.test(input.tag)) {
    return failure('NAME_INVALID', `tag 需形如 math101-2024f-notes-v1，当前是 ${input.tag}`);
  }
  if (!ASSET_RE.test(input.assetName)) {
    return failure('NAME_INVALID', '资产名只能包含小写字母、数字、连字符、点，且以扩展名结尾');
  }
  if (!SHA256_RE.test(input.sha256)) {
    return failure('BAD_REQUEST', 'sha256 需为 64 位小写十六进制');
  }
  if (!Number.isSafeInteger(input.assetSize) || input.assetSize <= 0 || input.assetSize > MAX_ASSET_BYTES) {
    return failure('BAD_REQUEST', '文件大小不合法（上限 2GiB）');
  }

  if (opts.mock) {
    return {
      ok: true,
      mocked: true,
      warnings: [
        {
          code: 'DEV_MOCK',
          message: '本地开发模式：本次校验未访问 GitHub，结果仅为走通流程。',
        },
      ],
      asset: { id: null, name: input.assetName, size: input.assetSize, digest: `sha256:${input.sha256}` },
      release: {
        tag: input.tag,
        html_url: `https://github.com/${input.repoOwner}/${input.repoName}/releases/tag/${input.tag}`,
        draft: false,
        prerelease: false,
        asset_count: 1,
      },
      repo: {
        full_name: `${input.repoOwner}/${input.repoName}`,
        default_branch: 'main',
        fork: false,
        private: false,
      },
    };
  }

  const [releaseRes, repoRes] = await Promise.all([
    getRelease(env, input.repoOwner, input.repoName, input.tag),
    getRepo(env, input.repoOwner, input.repoName),
  ]);

  if (!repoRes.ok) {
    if (repoRes.kind === 'not_found') {
      return failure('REPO_NOT_FOUND', '找不到这个仓库：请确认仓库是公开的，且用户名与仓库名拼写正确');
    }
    if (repoRes.kind === 'no_token') {
      return failure('INTERNAL', '服务端未配置 GITHUB_PAT，无法访问 GitHub');
    }
    return failure('UPSTREAM_ERROR', '读取仓库信息失败，请稍后重试');
  }
  if (!repoRes.data.default_branch) {
    return failure('REPO_NOT_FOUND', '这个仓库还没有默认分支，请先在 GitHub 上提交一个文件');
  }
  if (repoRes.data.fork) {
    warnings.push({ code: 'FORK_REPO', message: '这个仓库是 fork 来的，请确认内容权属。' });
  }
  if (repoRes.data.private) {
    return failure('REPO_NOT_FOUND', '仓库是私有的，本站只能校验公开仓库。');
  }

  if (!releaseRes.ok) {
    if (releaseRes.kind === 'not_found') {
      return failure(
        'RELEASE_NOT_FOUND',
        '找不到这个 tag。请检查拼写，并确认在 GitHub 上点的是 Publish release（不是保存草稿）。',
        warnings,
      );
    }
    if (releaseRes.kind === 'no_token') {
      return failure('INTERNAL', '服务端未配置 GITHUB_PAT，无法访问 GitHub');
    }
    if (releaseRes.kind === 'rate_limited') {
      return failure('UPSTREAM_ERROR', 'GitHub 接口限流了，请过几分钟再试。');
    }
    return failure('UPSTREAM_ERROR', '读取 Release 失败，请稍后重试。');
  }

  const release = releaseRes.data;
  if (release.draft) {
    return failure('RELEASE_NOT_FOUND', '这个 Release 还是草稿。在 GitHub 上点 Publish release 之后再来校验。', warnings);
  }
  if (!Array.isArray(release.assets) || release.assets.length === 0) {
    return failure('NO_ASSETS', undefined, warnings);
  }

  // 第 3 项：资产名匹配。不匹配是「警告」，因为用户可以改名后重传。
  let asset: GhAsset | undefined = release.assets.find((a) => a.name === input.assetName);
  if (!asset) {
    const ci = input.assetName.toLowerCase();
    asset = release.assets.find((a) => a.name.toLowerCase() === ci);
  }
  if (!asset) {
    asset = release.assets[0];
    warnings.push({
      code: 'NAME_MISMATCH',
      message: `Release 里的文件名是 ${asset?.name ?? '(空)'}，与规范名 ${input.assetName} 不同。可以改名后重传，也可以提交给审核员人工确认。`,
    });
  }

  if (!asset) {
    return failure('NO_ASSETS', undefined, warnings);
  }

  // 第 4 项：大小精确匹配
  if (asset.size !== input.assetSize) {
    return failure(
      'SIZE_MISMATCH',
      `GitHub 上文件是 ${asset.size} 字节，本地是 ${input.assetSize} 字节。可能拖错了文件。`,
      warnings,
    );
  }

  // 第 5 项：SHA-256。拿不到 digest 时降级为警告。
  const digest = normalizeDigest(asset.digest);
  if (!digest) {
    warnings.push({
      code: 'DIGEST_UNAVAILABLE',
      message: 'GitHub 没有返回这份文件的内容哈希（digest），已用大小 + 本地哈希作为凭证，审核页会标注「哈希未由 GitHub 背书」。',
    });
  } else if (digest !== input.sha256) {
    return failure('DIGEST_MISMATCH', undefined, warnings);
  }

  if (release.prerelease) {
    warnings.push({ code: 'NAME_MISMATCH', message: '这个 Release 被标记为 pre-release，不影响收录。' });
  }

  return {
    ok: true,
    warnings,
    asset: { id: asset.id, name: asset.name, size: asset.size, digest: digest ? `sha256:${digest}` : null },
    release: {
      tag: release.tag_name,
      html_url: release.html_url,
      draft: release.draft,
      prerelease: release.prerelease,
      asset_count: release.assets.length,
    },
    repo: {
      full_name: repoRes.data.full_name,
      default_branch: repoRes.data.default_branch,
      fork: repoRes.data.fork,
      private: repoRes.data.private,
    },
  };
}
