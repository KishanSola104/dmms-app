import React, { useState, useEffect } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import api from '../services/api';
import { Bell, Check, CheckCheck, RefreshCw, AlertCircle, Info, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';

const NotificationsPage = () => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchNotifications = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/common/notifications?limit=100');
      if (res.success) {
        setNotifications(res.notifications || []);
        setUnreadCount(res.unreadCount || 0);
      }
    } catch (err) {
      setError(err.message || 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const handleMarkRead = async (id) => {
    try {
      const res = await api.put(`/common/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      if (typeof res.unreadCount === 'number') setUnreadCount(res.unreadCount);
      else setUnreadCount((c) => Math.max(0, c - 1));
      window.dispatchEvent(new Event('dmms:notifications-updated'));
    } catch (err) {
      setError(err.message || 'Failed to mark notification as read.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.put('/common/notifications/mark-all-read');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      window.dispatchEvent(new Event('dmms:notifications-updated'));
    } catch (err) {
      setError(err.message || 'Failed to mark notifications as read.');
    }
  };

  const getTypeIcon = (type) => {
    if (type === 'success') return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />;
    if (type === 'warning') return <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />;
    if (type === 'alert') return <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />;
    return <Info className="w-4 h-4 text-blue-600 shrink-0" />;
  };

  const displayed = unreadOnly ? notifications.filter((n) => !n.isRead) : notifications;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 rounded-2xl text-white p-6 shadow-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center space-x-2 px-3 py-1 bg-white/10 rounded-full text-xs font-medium text-blue-200 mb-2">
              <Bell className="w-3.5 h-3.5" />
              <span>Notifications Inbox</span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight">Notifications</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Alerts, role updates, marksheet workflow status updates, and academic announcements.
            </p>
          </div>
          <span className="px-3.5 py-1.5 bg-white/10 rounded-xl text-xs font-bold self-start sm:self-auto">
            Unread: {unreadCount}
          </span>
        </div>

        {error && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setUnreadOnly(false)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${!unreadOnly ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly(true)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${unreadOnly ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          <div className="flex items-center space-x-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg"
              >
                <CheckCheck className="w-3.5 h-3.5 mr-1.5" />
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={fetchNotifications}
              className="inline-flex items-center px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">Loading notifications...</div>
          ) : displayed.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              <Bell className="w-8 h-8 mx-auto mb-2 opacity-30" />
              No notifications found.
            </div>
          ) : (
            displayed.map((item) => (
              <div
                key={item._id}
                className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                  item.isRead ? 'bg-white' : 'bg-blue-50/40'
                }`}
              >
                <div className="flex items-start space-x-3 min-w-0">
                  <div className="mt-0.5">{getTypeIcon(item.type)}</div>
                  <div className="min-w-0">
                    <div className="flex items-center space-x-2">
                      <p className={`text-xs ${item.isRead ? 'font-semibold text-slate-700' : 'font-bold text-slate-900'}`}>
                        {item.title}
                      </p>
                      {!item.isRead && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-blue-100 text-blue-700 rounded">
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.message}</p>
                    <div className="flex items-center space-x-3 mt-1.5 text-[10px] text-slate-400">
                      <span className="inline-flex items-center">
                        <Clock className="w-3 h-3 mr-1" />
                        {new Date(item.createdAt).toLocaleString()}
                      </span>
                      {item.sentByName && <span>From: {item.sentByName}</span>}
                    </div>
                  </div>
                </div>

                {!item.isRead && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(item._id)}
                    className="inline-flex items-center px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg shrink-0"
                  >
                    <Check className="w-3 h-3 mr-1" />
                    Mark read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};

export default NotificationsPage;
