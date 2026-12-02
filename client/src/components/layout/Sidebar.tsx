import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  BarChart3,
  Users,
  FolderGit2,
  Settings,
  History,
  LogOut,
  FolderKanban,
  ClipboardList,
  Timer,
} from 'lucide-react';

interface SidebarProps {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, setIsOpen }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navItems = [
    {
      name: 'Dashboard',
      path: '/dashboard',
      icon: <LayoutDashboard className="w-5 h-5" />,
      roles: ['ADMIN', 'EMPLOYEE'],
    },
    {
      name: 'Reports',
      path: '/reports',
      icon: <BarChart3 className="w-5 h-5" />,
      roles: ['ADMIN', 'EMPLOYEE'],
    },
    {
      name: 'My Dashboard',
      path: '/my-dashboard',
      icon: <Timer className="w-5 h-5" />,
      roles: ['ADMIN'],
    },
    {
      name: 'Employees',
      path: '/employees',
      icon: <Users className="w-5 h-5" />,
      roles: ['ADMIN'],
    },
    {
      name: 'Teams',
      path: '/teams',
      icon: <FolderGit2 className="w-5 h-5" />,
      roles: ['ADMIN'],
    },
    {
      name: 'Projects',
      path: '/projects',
      icon: <FolderKanban className="w-5 h-5" />,
      roles: ['ADMIN'],
    },
    {
      name: 'Audit Logs',
      path: '/audit-logs',
      icon: <History className="w-5 h-5" />,
      roles: ['ADMIN'],
    },
    {
      name: 'Settings',
      path: '/settings',
      icon: <Settings className="w-5 h-5" />,
      roles: ['ADMIN', 'EMPLOYEE'],
    },
  ];

  const visibleItems = navItems.filter((item) => item.roles.includes(user?.role || ''));

  return (
    <aside
      className={`fixed top-0 left-0 z-40 w-64 h-screen pt-16 transition-transform border-r border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 lg:translate-x-0 ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
      aria-label="Sidebar"
    >
      <div className="h-full px-3 py-4 overflow-y-auto flex flex-col justify-between">
        <ul className="space-y-2 font-medium">
          {visibleItems.map((item) => (
            <li key={item.name}>
              <NavLink
                to={item.path}
                className={({ isActive }) =>
                  `flex items-center p-3 text-gray-900 rounded-xl dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-900 group transition-all duration-150 ${
                    isActive
                      ? 'bg-desktime-lightGreen text-desktime-green font-semibold dark:bg-emerald-950/30 dark:text-emerald-400'
                      : ''
                  }`
                }
              >
                {item.icon}
                <span className="ms-3">{item.name}</span>
              </NavLink>
            </li>
          ))}
        </ul>

        {/* User Footer and Logout */}
        <div className="pt-4 border-t border-gray-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900/50">
            <div className="flex-shrink-0">
              <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-sm uppercase">
                {user?.firstName?.[0] || 'U'}
                {user?.lastName?.[0] || ''}
              </div>
            </div>
            <div className="flex-1 min-w-0 ms-3">
              <p className="text-sm font-semibold truncate text-gray-900 dark:text-zinc-200">
                {user?.firstName} {user?.lastName}
              </p>
              <p className="text-xs truncate text-gray-500 dark:text-zinc-500 capitalize">
                {user?.role?.toLowerCase() || ''}
              </p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center p-3 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-xl transition-all duration-150 font-medium"
          >
            <LogOut className="w-5 h-5" />
            <span className="ms-3">Logout</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
