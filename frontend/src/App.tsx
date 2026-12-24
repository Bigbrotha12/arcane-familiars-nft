import { StrictMode, Suspense, lazy } from 'react';
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import Layout from '@/components/layout/Layout';
import SkyboundLanding from '@/components/landing/skybound/SkyboundLanding';
import PrivacyPolicy from '@/components/legal/PrivacyPolicy';
import TermsOfService from '@/components/legal/TermsOfService';
import Credits from '@/components/legal/Credits';

const Codex = lazy(() => import('@/components/codex/Codex'));

const codex = (
  <Suspense
    fallback={
      <p role="status" className="min-h-screen p-xl text-center font-body text-text-secondary">
        Opening the codex...
      </p>
    }
  >
    <Codex />
  </Suspense>
);

const router = createBrowserRouter([
  { path: '/', element: <SkyboundLanding /> },
  {
    element: <Layout />,
    children: [
      { path: '/privacy', element: <PrivacyPolicy /> },
      { path: '/terms', element: <TermsOfService /> },
      { path: '/credits', element: <Credits /> },
      { path: '/codex/*', element: codex },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);

export default function App(): JSX.Element {
  return (
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>
  );
}
