import React from 'react';
import { createBrowserRouter, RouteObject } from 'react-router';
import MainView from './views/MainView';
import POIDetailView from './views/POIDetailView';

const AdminView = React.lazy(() => import('./views/AdminView'));

const routes: RouteObject[] = [
  {
    path: '/',
    element: <MainView />
  },
  {
    path: '/poi/:name',
    element: <POIDetailView />
  },
  {
    path: '/admin',
    element: (
      <React.Suspense fallback={<div style={{ padding: 24 }}>Loading admin…</div>}>
        <AdminView />
      </React.Suspense>
    )
  }
];

export const router = createBrowserRouter(routes);
export { routes };
