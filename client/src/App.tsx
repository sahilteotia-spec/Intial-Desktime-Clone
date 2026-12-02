import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import { TimerProvider } from './context/TimerContext';
import { Layout } from './components/layout/Layout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Dashboard } from './pages/Dashboard';
import { Reports } from './pages/Reports';
import { Employees } from './pages/Employees';
import { Teams } from './pages/Teams';
import { Projects } from './pages/Projects';
import { AuditLogs } from './pages/AuditLogs';
import { Settings } from './pages/Settings';
import { Toaster } from 'react-hot-toast';

function RoleHomeRedirect() {
  const { user } = useAuth();
  if (user?.role === 'ADMIN') {
    return <Navigate to="/my-dashboard" replace />;
  }
  return <Navigate to="/dashboard" replace />;
}

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <SocketProvider>
          <TimerProvider>
            <Router>
              <Toaster position="top-right" toastOptions={{ duration: 3000 }} />
              <Routes>
                {/* Public Routes */}
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Navigate to="/login" replace />} />
                
                {/* Protected Routes Wrapper */}
                <Route element={<Layout />}>
                  <Route path="/" element={<RoleHomeRedirect />} />
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/reports" element={<Reports />} />
                  <Route path="/my-dashboard" element={<Dashboard personalView={true} />} />
                  
                  {/* Admin Only Routes */}
                  <Route path="/employees" element={<Employees />} />
                  <Route path="/teams" element={<Teams />} />
                  <Route path="/projects" element={<Projects />} />
                  <Route path="/audit-logs" element={<AuditLogs />} />
                  <Route path="/settings" element={<Settings />} />
                </Route>
                
                {/* Fallback */}
                <Route path="*" element={<RoleHomeRedirect />} />
              </Routes>
            </Router>
          </TimerProvider>
        </SocketProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
