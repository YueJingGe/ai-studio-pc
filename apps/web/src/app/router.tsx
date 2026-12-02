import { Suspense, lazy } from "react";
import { createBrowserRouter } from "react-router";
import { PageSkeleton } from "../components/PageSkeleton";
import { ErrorBoundary } from "./ErrorBoundary";
import { Layout } from "./Layout";

const HomePage = lazy(() => import("../pages/HomePage"));
const GenPage = lazy(() => import("../pages/GenPage"));
const WorkflowPage = lazy(() => import("../pages/WorkflowPage"));
const AssetsPage = lazy(() => import("../pages/AssetsPage"));

const susp = (node: React.ReactNode) => <Suspense fallback={<PageSkeleton />}>{node}</Suspense>;

export const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    errorElement: <ErrorBoundary />,
    children: [
      { index: true, element: susp(<HomePage />) },
      { path: "gen", element: susp(<GenPage />) },
      { path: "assets", element: susp(<AssetsPage />) },
    ],
  },
  // 工作流是独立全屏编辑器：不套主站左导航，顶栏项目名菜单负责返回
  { path: "/workflow", element: susp(<WorkflowPage />), errorElement: <ErrorBoundary /> },
  // 新建草稿：进入空白画布，首次编辑后才创建记录
  { path: "/workflow/new", element: susp(<WorkflowPage />), errorElement: <ErrorBoundary /> },
  { path: "/workflow/:id", element: susp(<WorkflowPage />), errorElement: <ErrorBoundary /> },
]);
