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
          <p className="sub">一分钟学会用传灯。</p>
        </div>
        <Link className="btn btn-ghost btn-sm" to="/guide">
          提交须知
        </Link>
      </div>

      <Card>
        <h2 className="help-h2" style={{ marginTop: 0 }}>1. 找资料</h2>
        <div className="help-step"><b>①</b><span>用学校邮箱注册。</span></div>
        <div className="help-step"><b>②</b><span>搜索资料名/学院名，点开资料。</span></div>
        <div className="help-step"><b>③</b><span>点「下载/跳转」；喜欢就点个 ♥。</span></div>
      </Card>

      <Card className="mt-2">
        <h2 className="help-h2" style={{ marginTop: 0 }}>
          2. 上传资料
          <Link className="btn btn-ghost btn-sm" to="/submit">
            跳转至上传
          </Link>
        </h2>
        <div className="help-step"><b>①</b><span>先把文件放到你能拿到链接的地方。</span></div>
        <div className="help-step"><b>②</b><span>可以是各种链接。建议是github release,如果你不知道如何操作，可以看3.上传助手</span></div>
        <div className="help-step"><b>③</b><span>点「上传」，按照上传页的指导进行操作</span></div>
        <p className="tiny muted">审核员可能修正标题、类型、课程等信息；修改会通过站内「信息」通知你。</p>
      </Card>

      <Card className="mt-2">
        <h2 className="help-h2" style={{ marginTop: 0 }}>3. 上传助手（Windows）<Link className="btn btn-ghost btn-sm" to="/submit">
            跳转至上传
          </Link></h2>
        <div className="help-step"><b>①</b><span>下载链接在上传页</span></div>
        <div className="help-step"><b>②</b><span>解压 `传灯上传助手.zip`，双击 `传灯上传助手.exe`；</span></div>
      <div className="help-step"><b>③</b><span>具体使用详见「使用说明.md/pdf」</span></div>
       
      </Card>

      <Card className="mt-2">
        <h2 className="help-h2" style={{ marginTop: 0 }}>4. 提建议 / 联系站长</h2>
        <p>页脚有「提建议」入口，登录后可以直接提交；也可以加站长 QQ <b>2697911980</b>。</p>
      </Card>
    </div>
  );
}
