import { Navigate, type RouteObject } from 'react-router'
import { AppShell } from './AppShell'
import { DEFAULT_LAB, LABS } from './labs'

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to={`/${DEFAULT_LAB}`} replace /> },
      ...LABS.map(({ id, Page }) => ({ path: id, element: <Page /> })),
      { path: '*', element: <Navigate to={`/${DEFAULT_LAB}`} replace /> },
    ],
  },
]
