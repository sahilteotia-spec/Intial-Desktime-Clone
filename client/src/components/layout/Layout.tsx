import React, { useState } from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { FirstLoginPasswordModal } from '../FirstLoginPasswordModal';
import { AnnouncementBanner } from '../AnnouncementBanner';

export const Layout: React.FC = () => {
  const { user, isLoading } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50 dark:bg-zinc-950">
        <div className="flex flex-col items-center space-y-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-desktime-green border-t-transparent" />
          <span className="text-gray-500 dark:text-zinc-400 font-semibold text-sm">Loading SR TRACK...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.mustChangePassword) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <FirstLoginPasswordModal />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f4f6f9] dark:bg-zinc-900/20">
      <Navbar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
      <Sidebar isOpen={sidebarOpen} setIsOpen={setSidebarOpen} />
      
      <div className="p-4 lg:ml-64 pt-20 transition-all duration-200">
        <main className="mx-auto max-w-7xl">
          <AnnouncementBanner />
          <Outlet />
        </main>
      </div>

      <FirstLoginPasswordModal />
    </div>
  );
};
