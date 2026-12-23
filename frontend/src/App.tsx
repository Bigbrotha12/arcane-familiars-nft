import { StrictMode } from 'react';
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import Layout from '@/components/layout/Layout';
import SkyboundLanding from '@/components/landing/skybound/SkyboundLanding';
import PrivacyPolicy from '@/components/legal/PrivacyPolicy';
import TermsOfService from '@/components/legal/TermsOfService';
import Credits from '@/components/legal/Credits';

const router = createBrowserRouter([
  { path: '/', element: <SkyboundLanding /> },
  {
    element: <Layout />,
    children: [
      { path: '/privacy', element: <PrivacyPolicy /> },
      { path: '/terms', element: <TermsOfService /> },
      { path: '/credits', element: <Credits /> },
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
