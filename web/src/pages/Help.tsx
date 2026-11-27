import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../lib/hooks';
import { Card } from '../ui';

export default function Help() {
  useDocumentTitle('使用帮助');
  return (
    <div style={{ maxWidth: 820 }}>
      <div className="page-head">
        <div>
          <h1>使用帮助</h1>
          <p className="sub">三分钟学会用传灯。</p>
        </div>
        <Link className="btn btn-ghost btn-sm" to="/guide">
          提交须知
        </Link>
      </div>

      <Card>
        <h2 className="help-h2" style={{ marginTop: 0 }}>1. 找资料</h2>
        <div className="help-step"><b>①</b><span>用学校邮箱登录（不用注册）。</span></div>
        <div className="help-step"><b>②</b><span>搜索课程代码或课程名，点开资料。</span></div>
        <div className="help-step"><b>③</b><span>点「下载」跳到分享者的文件链接；喜欢就点个 ♥。</span></div>
        <p className="tiny muted">下载有每日/每月额度，详情页会显示剩余次数；上传资料通过审核会增加额度。</p>
        <img className="help-img" src="/help/site-home.png" alt="首页示意图" loading="lazy" />
      </Card>

      <Card className="mt-2">
        <h2 className="help-h2" style={{ marginTop: 0 }}>2. 上传资料</h2>
        <div className="help-step"><b>①</b><span>先把文件放到你能拿到链接的地方（推荐 GitHub Release，下面有工具）。</span></div>
        <div className="help-step"><b>②</b><span>登录后点「上传」，把链接一行一个粘进方框（可以直接粘贴上传助手批量复制的结果，最多 100 个）。</span></div>
        <div className="help-step"><b>③</b><span>选类型（笔记 / 试卷 / 课件 / 集合），课程、学院、简介、预览图可填可不填，提交等审核。</span></div>
        <p className="tiny muted">审核员可能修正标题、类型、课程等信息；修改会通过站内「信息」通知你。</p>
        <img className="help-img" src="/help/site-upload.png" alt="上传页示意图" loading="lazy" />
      </Card>

      <Card className="mt-2">
        <h2 className="help-h2" style={{ marginTop: 0 }}>3. GitHub 注册与准备</h2>
        <div className="help-step"><b>①</b><span>打开 <a href="https://github.com/signup" target="_blank" rel="noreferrer noopener">github.com/signup</a>，用邮箱注册并验证。</span></div>
        <div className="help-step"><b>②</b><span>记住用户名（就是仓库地址里 github.com/<b>你的名字</b> 这一段）。</span></div>
        <div className="help-step"><b>③</b><span>需要用上传助手时，再按工具里的提示创建一个只读/写入 Contents 的 fine-grained token。</span></div>
        <img className="help-img" src="/help/github-signup.svg" alt="GitHub 注册示意图" loading="lazy" />
      </Card>

      <Card className="mt-2">
        <h2 className="help-h2" style={{ marginTop: 0 }}>4. 上传助手（Windows）</h2>
        <div className="help-step"><b>①</b><span>解压 `传灯上传助手.zip`，双击 `传灯上传助手.exe`；「使用说明.md」放在旁边，软件右上角可打开。</span></div>
        <div className="help-step"><b>②</b><span>粘贴 GitHub 令牌 → 点「连接 GitHub」；再点「创建/检查仓库」。顶部两条状态都变绿就准备好了。</span></div>
        <div className="help-step"><b>③</b><span>点「选择文件…（可多选）」→ 等全部就绪 → 点右侧「上传到 GitHub」→ 单个文件可直接复制链接；多个文件在上传记录里点「批量复制」，一次复制全部链接（一行一个）。</span></div>
        <p className="tiny muted">版本名默认 v1.0、标题默认「传灯文件上传」；文件名上传时自动用当前时间（精确到秒），批量时末尾加 -1、-2，中文原文件名不再使用。上传记录里的「标记」默认「未标记」，提交到网站后可自己标记；「批量复制」窗口支持复制全部 / 选中 / 未标记的链接。删除只删本机记录。</p>
        <img className="help-img" src="/help/uploader.png" alt="上传助手界面" loading="lazy" />
        <p className="small muted mt-2">
          详细图文说明：见项目里的 <span className="mono">docs/help/</span>（网站使用 / GitHub 注册 / 上传助手）。
        </p>
      </Card>

      <Card className="mt-2">
        <h2 className="help-h2" style={{ marginTop: 0 }}>5. 提建议 / 联系站长</h2>
        <p>页面右下角有「提建议」按钮，登录后可以直接提交；也可以加站长 QQ <b>2697911980</b>。</p>
      </Card>
    </div>
  );
}
