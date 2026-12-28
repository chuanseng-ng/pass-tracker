import { useEffect, useRef } from 'react';
import { Route, Routes, useLocation, useParams } from 'react-router-dom';
import type { DataApi } from './data/api';
import { GymForm } from './screens/GymForm';
import { History } from './screens/History';
import { Home } from './screens/Home';
import { Landing } from './screens/Landing';
import { Overview } from './screens/Overview';
import { Plan } from './screens/Plan';
import { PurchaseForm } from './screens/PurchaseForm';
import { RepaymentForm } from './screens/RepaymentForm';
import { SessionScreen } from './screens/Session';
import { SessionForm } from './screens/SessionForm';
import { Settings } from './screens/Settings';
import { Settle } from './screens/Settle';
import { UseForm } from './screens/UseForm';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GroupProvider } from './state/GroupContext';
import { ToastProvider } from './state/ToastContext';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const prevPath = useRef(pathname);
  useEffect(() => {
    if (prevPath.current !== pathname) {
      prevPath.current = pathname;
      if (!hash) window.scrollTo(0, 0);
    }
  }, [pathname, hash]);
  return null;
}

function GroupRoutes({ api }: { api: DataApi }) {
  const { token = '' } = useParams();
  return (
    <GroupProvider token={token} api={api} key={token}>
      <Routes>
        <Route index element={<Home />} />
        <Route path="overview" element={<Overview />} />
        <Route path="use" element={<UseForm />} />
        <Route path="use/:id" element={<UseForm />} />
        <Route path="purchase" element={<PurchaseForm />} />
        <Route path="purchase/:id" element={<PurchaseForm />} />
        <Route path="plan" element={<Plan />} />
        <Route path="plan/new" element={<SessionForm />} />
        <Route path="plan/session/:id" element={<SessionScreen />} />
        <Route path="plan/session/:id/edit" element={<SessionForm />} />
        <Route path="history" element={<History />} />
        <Route path="settle" element={<Settle />} />
        <Route path="repay" element={<RepaymentForm />} />
        <Route path="repay/:id" element={<RepaymentForm />} />
        <Route path="settings" element={<Settings />} />
        <Route path="settings/gym/new" element={<GymForm />} />
        <Route path="settings/gym/:id" element={<GymForm />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </GroupProvider>
  );
}

/** The whole app. The data backend is passed in so tests can supply their own. */
export function App({ api, localOnly = false }: { api: DataApi; localOnly?: boolean }) {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <ScrollToTop />
        {localOnly && <div className="banner">Development mode: data is stored only in this browser.</div>}
        <Routes>
          <Route path="/" element={<Landing api={api} localOnly={localOnly} />} />
          <Route path="/g/:token/*" element={<GroupRoutes api={api} />} />
          <Route path="*" element={<Landing api={api} localOnly={localOnly} />} />
        </Routes>
      </ToastProvider>
    </ErrorBoundary>
  );
}
