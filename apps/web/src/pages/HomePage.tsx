import { FolderOpen, Sparkles, Waypoints } from "lucide-react";
import { Link } from "react-router";

interface Entry {
  to: string;
  title: string;
  desc: string;
  /** 链接可访问名与左侧导航区分开，避免与导航项重名 */
  cta: string;
  icon: typeof Sparkles;
  ready: boolean;
}

const ENTRIES: Entry[] = [
  {
    to: "/gen",
    title: "AI 生成",
    desc: "文生图 / 图生图，模型注册表驱动，异步任务状态机 + 轮询到终态",
    cta: "开始创作",
    icon: Sparkles,
    ready: true,
  },
  {
    to: "/workflow/new",
    title: "工作流",
    desc: "节点编排画布：DAG 连线校验与拓扑执行（P3 里程碑）",
    cta: "节点编排",
    icon: Waypoints,
    ready: false,
  },
  {
    to: "/assets",
    title: "作品库",
    desc: "生成产物自动入库，按天分组，支持下载与删除",
    cta: "我的作品",
    icon: FolderOpen,
    ready: true,
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-4xl px-8 py-14">
      <h1 className="text-3xl font-semibold tracking-tight">AI 创作工作台</h1>
      <p className="mt-3 max-w-xl text-sm leading-6 text-zinc-400">
        模型路由 + 异步任务状态机 + 资产入库的最小可用链路。生成过程全部走服务端 provider
        适配器，密钥不出后端。
      </p>

      <div className="mt-10 grid gap-4 md:grid-cols-3">
        {ENTRIES.map(({ to, title, desc, cta, icon: Icon, ready }) => (
          <section
            key={to}
            className="flex flex-col rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5"
          >
            <span className="mb-4 grid h-10 w-10 place-items-center rounded-xl bg-[var(--panel-2)] text-zinc-200">
              <Icon size={18} />
            </span>
            <h2 className="text-base font-semibold text-zinc-100">{title}</h2>
            <p className="mt-2 flex-1 text-xs leading-5 text-zinc-500">{desc}</p>
            <div className="mt-5 flex items-center gap-2">
              <Link
                to={to}
                className="inline-flex w-fit items-center rounded-lg bg-[var(--panel-2)] px-3 py-2 text-sm text-zinc-200 hover:text-white"
              >
                {cta}
              </Link>
              {ready ? null : <span className="text-[10px] text-zinc-500">规划中</span>}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
