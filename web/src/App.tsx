import { Route, Routes, useLocation } from 'react-router-dom';
import { lazy, Suspense, type ReactNode } from 'react';
import Layout from './Layout';
import { useAuth } from './auth';
import { Loading, LoginGate } from './ui';
import Home from './pages/Home';
import Search from './pages/Search';
import Detail from './pages/Detail';
import Login from './pages/Login';
import Upload from './pages/Upload';
import Me from './pages/Me';
import EditSubmission from './pages/EditSubmission';
import Rights from './pages/Rights';
import Rank from './pages/Rank';
import Help from './pages/Help';
import Course from './pages/Course';
import Messages from './pages/Messages';
import { Disclaimer, Guide, NotFound } from './pages/Static';

// 低频/重页面按路由拆包，减小首屏体积
const ReviewQueue = lazy(() => import('./pages/ReviewQueue'));
const ReviewDetail = lazy(() => import('./pages/ReviewDetail'));
const Quiz = lazy(() => import('./pages/Quiz'));
const Admin = lazy(() => import('./pages/Admin'));

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <LoginGate next={location.pathname + location.search} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="rank" element={<Rank />} />
        <Route path="c/:code" element={<Course />} />
        <Route path="m/:id" element={<Detail />} />
        <Route path="login" element={<Login />} />
        <Route path="rights" element={<Rights />} />
        <Route path="help" element={<Help />} />
        <Route path="guide" element={<Guide />} />
        <Route path="disclaimer" element={<Disclaimer />} />
        <Route
          path="quiz"
          element={
            <RequireAuth>
              <Quiz />
            </RequireAuth>
          }
        />
        <Route
          path="submit"
          element={
            <RequireAuth>
              <Upload />
            </RequireAuth>
          }
        />
        <Route
          path="me"
          element={
            <RequireAuth>
              <Me />
            </RequireAuth>
          }
        />
        <Route
          path="messages"
          element={
            <RequireAuth>
              <Messages />
            </RequireAuth>
          }
        />
        <Route
          path="me/:id/edit"
          element={
            <RequireAuth>
              <EditSubmission />
            </RequireAuth>
          }
        />
        <Route
          path="review"
          element={
            <RequireAuth>
              <ReviewQueue />
            </RequireAuth>
          }
        />
        <Route
          path="review/:id"
          element={
            <RequireAuth>
              <ReviewDetail />
            </RequireAuth>
          }
        />
        <Route
          path="admin/*"
          element={
            <RequireAuth>
              <Admin />
            </RequireAuth>
          }
        />
        <Route path="404" element={<NotFound />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      </Routes>
    </Suspense>
  );
}
