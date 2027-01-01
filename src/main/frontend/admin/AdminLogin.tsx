import React, { useState } from 'react';
import { AdminApiService } from './AdminApiService';

interface AdminLoginProps {
  onSuccess: () => void;
}

export default function AdminLogin({ onSuccess }: AdminLoginProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Please enter the admin password.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await AdminApiService.login(password);
      setPassword('');
      onSuccess();
    } catch (err: any) {
      setError(err?.message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-login-wrapper">
      <form className="admin-login-card" onSubmit={handleSubmit}>
        <h2>Admin Sign In</h2>
        <p className="admin-muted">Enter the administrator password to manage Points of Interest.</p>

        {error && <div className="admin-alert admin-alert-error">{error}</div>}

        <label className="admin-label" htmlFor="admin-password">
          Password
        </label>
        <input
          id="admin-password"
          type="password"
          className="admin-input"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="Enter admin password"
          autoFocus
          disabled={submitting}
        />

        <button type="submit" className="admin-btn admin-btn-primary admin-btn-full" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign In'}
        </button>
      </form>
    </div>
  );
}
