import React from 'react';
import { useLocation, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ThemeToggle } from './ThemeToggle';
import { Menu, Clock, ChevronRight } from 'lucide-react';

interface NavbarProps {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ sidebarOpen, setSidebarOpen }) => {
  const { user } = useAuth();
  const location = useLocation();

  // Create simple Breadcrumbs based on the path
  const pathnames = location.pathname.split('/').filter((x) => x);

  return (
    <nav className="fixed top-0 z-50 w-full bg-white border-b border-gray-200 dark:bg-zinc-950 dark:border-zinc-800">
      <div className="px-3 py-3 lg:px-5 lg:pl-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center justify-start rtl:justify-end">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              aria-controls="logo-sidebar"
              type="button"
              className="inline-flex items-center p-2 text-sm text-gray-500 rounded-lg lg:hidden hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-gray-200 dark:text-zinc-400 dark:hover:bg-zinc-900"
            >
              <span className="sr-only">Open sidebar</span>
              <Menu className="w-6 h-6" />
            </button>
            <Link to="/dashboard" className="flex ms-2 md:me-24">
              <Clock className="w-8 h-8 text-desktime-green me-2 animate-pulse" />
              <span className="self-center text-xl font-bold sm:text-2xl whitespace-nowrap text-gray-900 dark:text-white">
                DeskTime<span className="text-desktime-green">Clone</span>
              </span>
            </Link>

            {/* Breadcrumbs */}
            <div className="hidden md:flex items-center space-x-2 text-sm text-gray-500 dark:text-zinc-400 ms-8">
              <Link to="/dashboard" className="hover:text-desktime-green transition-colors">
                App
              </Link>
              {pathnames.map((value, index) => {
                const to = `/${pathnames.slice(0, index + 1).join('/')}`;
                const isLast = index === pathnames.length - 1;
                const formattedName = value.replace('-', ' ');

                return (
                  <React.Fragment key={to}>
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                    {isLast ? (
                      <span className="text-gray-800 dark:text-zinc-200 font-medium capitalize">
                        {formattedName}
                      </span>
                    ) : (
                      <Link to={to} className="hover:text-desktime-green transition-colors capitalize">
                        {formattedName}
                      </Link>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <ThemeToggle />
            
            <div className="flex items-center">
              <div className="flex items-center ms-3">
                <div>
                  <button
                    type="button"
                    className="flex text-sm bg-gray-800 rounded-full focus:ring-4 focus:ring-gray-300 dark:focus:ring-zinc-600"
                    aria-expanded="false"
                  >
                    <span className="sr-only">Open user menu</span>
                    <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-sm uppercase">
                      {user?.firstName[0]}
                      {user?.lastName[0]}
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </nav>
  );
};
