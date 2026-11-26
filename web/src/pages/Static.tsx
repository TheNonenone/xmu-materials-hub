import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../lib/hooks';
import { Card, Empty } from '../ui';
import { MATERIAL_TYPES } from '../../../shared/types';

export function Guide() {
  useDocumentTitle('提交须知');
  return (
    <div className="prose">
      <h1 style={{ fontSize: 28 }}>提交须知</h1>
      <p className="muted mt-1">提交之前，请把这些看完。它们不是形式条款，是本站能继续存在的前提。</p>

      <Card className="mt-3">
        <h2 className="mt-0">提交前请确认</h2>
        <ol>
          <li>文件将上传到<strong>你自己的 GitHub 账号</strong>，本站不保存任何文件。</li>
          <li>文件名请使用页面生成的规范名称，不要用中文或空格。</li>
          <li>请如实选择<strong>来源类型</strong>——说不清来源的资料，本站无法收录。</li>
          <li>
            <strong>绝对不要上传</strong>：任何正在售卖的资料、从他人店铺或网站爬取的内容、整本教材扫描件、含他人个人信息的材料。
          </li>
          <li>提交后需经两位审核员通过才会公开，通常 48 小时内完成。</li>
          <li>你可以随时在 GitHub 上删除或更新这份资料，本站会在巡检时同步状态。</li>
          <li>若资料权利人对收录有异议，本站将<strong>先行下架</strong>再沟通——如有异议请通过 <Link to="/rights">/rights</Link> 提交。</li>
        </ol>
      </Card>

      <h2>收什么</h2>
      <p>本站只收<strong>笔记</strong>，以及一类经老师明确授权的课件。</p>
      <div className="table-wrap mt-2">
        <table className="data">
          <thead>
            <tr>
              <th>类型</th>
              <th>定义</th>
              <th>合规要求</th>
            </tr>
          </thead>
          <tbody>
            {MATERIAL_TYPES.map((t) => (
              <tr key={t.value}>
                <td className="nowrap">
                  <strong>{t.label}</strong>
                </td>
                <td>{t.definition}</td>
                <td>{t.forbid ?? '无特殊限制（纯原创）'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>不收什么</h2>
      <ul>
        <li>整本教材、教材 PDF、教材扫描件、教辅（「某教材课后题全解」）</li>
        <li>完整试卷原件、逐题转录的题海</li>
        <li>任何<strong>正在被售卖</strong>的资料：校内付费店铺、付费题库、付费网盘、付费社群</li>
        <li>未经老师授权的课件</li>
        <li>从他人网站、店铺、小程序、公众号爬取或转存的内容</li>
        <li>含他人姓名、学号、成绩等个人信息的材料</li>
      </ul>

      <h2>一条统一的判断标准</h2>
      <blockquote>把引用别人的部分遮住，剩下的还够不够称得上一份笔记？够 → 可以收。不够 → 那是搬运，不是笔记。</blockquote>

      <h2>提交者承诺</h2>
      <p>提交时必须逐条勾选，系统会记录时间戳与 IP：</p>
      <ol>
        <li>本人对该资料拥有著作权，或已取得权利人的明确授权；</li>
        <li>该资料不含任何正在售卖的内容、他人隐私或违法信息；</li>
        <li>该资料未从他人网站、店铺或小程序爬取、转存；</li>
        <li>因本人提交引发的任何权利纠纷，由本人承担全部责任，并赔偿本站因此遭受的损失。</li>
      </ol>

      <h2>教师课件怎么收</h2>
      <div className="table-wrap mt-2">
        <table className="data">
          <thead>
            <tr>
              <th>步骤</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>老师明确同意（群里说过、邮件、当面都可以）</td>
            </tr>
            <tr>
              <td>2</td>
              <td>管理员把「课程 + 教师」录入授权白名单</td>
            </tr>
            <tr>
              <td>3</td>
              <td>该课程的课件才可以提交，详情页标注「已获授课教师授权」</td>
            </tr>
            <tr>
              <td>4</td>
              <td>老师随时可以撤回，撤回即该老师该课程的课件立即下架</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2">没有授权，课件一律不收录。这条没有例外。</p>

      <p className="mt-3">
        <Link className="btn btn-primary" to="/submit">
          我明白了，开始提交
        </Link>
      </p>
    </div>
  );
}

export function Disclaimer() {
  useDocumentTitle('免责声明');
  return (
    <div className="prose">
      <h1 style={{ fontSize: 28 }}>免责声明</h1>
      <Card className="mt-3">
        <p>
          本站不存储、不上传、不中转任何资料文件。所有资料均由用户自行托管于其 GitHub 仓库，本站仅提供索引与分类信息。
        </p>
        <p className="mt-2">
          站内每份资料均要求提交者声明来源并作出权利承诺，但<strong>本站无法独立核实每一份资料的权属</strong>。
          如您认为站内内容侵犯了您的权利，请通过「权利人通道 <Link to="/rights">/rights</Link>」提交，无需注册。
          <strong>我们会在收到通知后立即下架该条目</strong>，并在 24 小时内响应、48 小时内处置完毕。
        </p>
        <p className="mt-2">本站仅面向厦门大学在校学生，不收取任何费用，站内资料不得用于商业用途。</p>
      </Card>

      <h2>数据与隐私</h2>
      <ul>
        <li>仅收集：学校邮箱、学号（从邮箱前缀解析，<strong>仅服务端</strong>）、GitHub 用户名、提交记录。</li>
        <li>学号、IP 等不进入任何公开字段：仓库名统一为 <code>xmu-materials</code>，公开页面只展示 GitHub 用户名。</li>
        <li>不收集：手机号、真实姓名、身份证、位置。</li>
        <li>日志留存 180 天。</li>
        <li>用户可申请注销，注销后邮箱与学号做哈希处理，保留审核记录用于追溯。</li>
      </ul>

      <h2>本站不做什么</h2>
      <table className="data mt-2">
        <tbody>
          <tr>
            <td className="nowrap">不存储、不中转任何文件</td>
            <td>文件由分享者托管；我们不承担存储与传播责任</td>
          </tr>
          <tr>
            <td className="nowrap">不做在线预览</td>
            <td>GitHub 的 Release 资产不支持跨域读取</td>
          </tr>
          <tr>
            <td className="nowrap">不做全文检索</td>
            <td>文件不在我们手上，只检索元数据</td>
          </tr>
          <tr>
            <td className="nowrap">不代理下载</td>
            <td>一代理，我们就从「索引者」变成「传播者」</td>
          </tr>
          <tr>
            <td className="nowrap">不做聊天、评论、私信</td>
            <td>交互式内容会把合规等级抬高一档</td>
          </tr>
          <tr>
            <td className="nowrap">不自动抓取、不自动收录</td>
            <td>所有条目都来自用户主动提交</td>
          </tr>
        </tbody>
      </table>

      <h2>第一条红线</h2>
      <p>
        传灯只收录「本来就应该免费存在」的东西。判断标准只有一个：
        <strong>这份内容，有没有人靠它赚钱？</strong>
        如果有，无论它在法律上多公开，一律不收。
      </p>
      <p className="mt-2">
        这不是洁癖。真正让一个学生项目死掉的，往往不是败诉，而是有人去联系了辅导员。
      </p>
    </div>
  );
}

export function NotFound() {
  useDocumentTitle('页面不存在');
  return (
    <Empty
      title="页面不存在"
      hint="链接可能过期，或者你打开的页面不该存在。"
      action={
        <Link className="btn btn-primary" to="/">
          回首页
        </Link>
      }
    />
  );
}
