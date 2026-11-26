import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import Layout from './Layout';
import { useAuth } from './auth';
import { Loading, LoginGate } from './ui';
import Home from './pages/Home';
import Search from './pages/Search';
import Detail from './pages/Detail';
import Login from './pages/Login';
import Submit from './pages/Submit';
import Me from './pages/Me';
import EditSubmission from './pages/EditSubmission';
import ReviewQueue from './pages/ReviewQueue';
import ReviewDetail from './pages/ReviewDetail';
import Rights from './pages/Rights';
import Quiz from './pages/Quiz';
import Admin from './pages/Admin';
import { Disclaimer, Guide, NotFound } from './pages/Static';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <LoginGate next={location.pathname + location.search} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="m/:id" element={<Detail />} />
        <Route path="login" element={<Login />} />
        <Route path="rights" element={<Rights />} />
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
              <Submit />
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
        <Route path="login/" element={<Navigate to="/login" replace />} />
      </Route>
    </Routes>
  );
}
