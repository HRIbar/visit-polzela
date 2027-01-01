import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { AdminApiService } from '../admin/AdminApiService';
import AdminLogin from '../admin/AdminLogin';
import AdminDashboard from '../admin/AdminDashboard';
import '../styles/admin-view-styles.css';

export default function AdminView() {
  const [authState, setAuthState] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking');

  useEffect(() => {
    AdminApiService.checkAuth().then(ok => {
      setAuthState(ok ? 'authenticated' : 'unauthenticated');
    });
  }, []);

  const handleLogout = async () => {
    try {
      await AdminApiService.logout();
    } finally {
      setAuthState('unauthenticated');
    }
  };

  return (
    <div className="admin-page">
      <Helmet>
        <title>Admin Dashboard — Visit Polzela</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <header className="admin-topbar">
        <div className="admin-topbar-inner">
          <div className="admin-topbar-left">
            <span className="admin-brand">Visit Polzela Admin</span>
            <Link to="/" className="admin-topbar-link">
              ← Back to Public Site
            </Link>
          </div>
          {authState === 'authenticated' && (
            <button type="button" className="admin-btn admin-btn-outline-light" onClick={handleLogout}>
              Log Out
            </button>
          )}
        </div>
      </header>

      <div className="admin-container">
        {authState === 'checking' && (
          <div className="admin-loading">Checking session…</div>
        )}
        {authState === 'unauthenticated' && (
          <AdminLogin onSuccess={() => setAuthState('authenticated')} />
        )}
        {authState === 'authenticated' && (
          <AdminDashboard onUnauthorized={() => setAuthState('unauthenticated')} />
        )}
      </div>
    </div>
  );
}
