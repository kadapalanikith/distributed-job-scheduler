'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, Layers, Search, Cpu, LogOut, Briefcase } from 'lucide-react';
import { getAuthToken, clearAuthToken, getStoredUser, getStoredOrg } from '../utils/api';
import './globals.css';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isMounted, setIsMounted] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);
  const [org, setOrg] = useState<any>(null);

  useEffect(() => {
    setIsMounted(true);
    const jwt = getAuthToken();
    setToken(jwt);
    setUser(getStoredUser());
    setOrg(getStoredOrg());

    // Redirect to login if unauthenticated and not on auth pages
    if (!jwt && pathname !== '/login' && pathname !== '/signup') {
      router.push('/login');
    }
  }, [pathname, router]);

  const handleLogout = () => {
    clearAuthToken();
    router.push('/login');
  };

  const isAuthPage = pathname === '/login' || pathname === '/signup';

  if (!isMounted) {
    return (
      <html lang="en">
        <body className="bg-slate-950 text-slate-100 flex items-center justify-center min-h-screen">
          <div className="text-sm font-semibold tracking-wider text-violet-400 animate-pulse">
            LOADING SCHEDULER SYSTEM...
          </div>
        </body>
      </html>
    );
  }

  return (
    <html lang="en">
      <head>
        <title>Distributed Job Scheduler</title>
        <meta name="description" content="Fault-Tolerant Distributed Background Job Scheduling Dashboard" />
      </head>
      <body className="flex min-h-screen bg-slate-950 text-slate-100 overflow-x-hidden">
        {isAuthPage || !token ? (
          <main className="w-full flex items-center justify-center p-4">
            {children}
          </main>
        ) : (
          <div className="flex w-full min-h-screen">
            {/* Sidebar Navigation */}
            <aside className="w-64 glass border-r border-slate-800 flex flex-col justify-between shrink-0">
              <div className="p-6">
                <div className="flex items-center gap-3 mb-8">
                  <div className="p-2.5 bg-violet-600/20 border border-violet-500/40 rounded-xl text-violet-400 shadow-[0_0_15px_rgba(139,92,246,0.15)]">
                    <Cpu className="w-6 h-6 animate-pulse" />
                  </div>
                  <div>
                    <h1 className="font-extrabold tracking-tight text-white leading-none text-lg">ANTIGRAVITY</h1>
                    <span className="text-[10px] uppercase font-bold tracking-widest text-violet-400">scheduler v1</span>
                  </div>
                </div>

                {org && (
                  <div className="mb-6 px-3 py-2 bg-slate-900/60 border border-slate-800/80 rounded-lg flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-slate-400" />
                    <span className="text-xs font-semibold text-slate-300 truncate">{org.name}</span>
                  </div>
                )}

                <nav className="space-y-1">
                  <button
                    onClick={() => router.push('/')}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-150 ${
                      pathname === '/'
                        ? 'bg-violet-600/20 text-violet-300 border border-violet-500/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
                    }`}
                  >
                    <LayoutDashboard className="w-4.5 h-4.5" />
                    Dashboard
                  </button>

                  <button
                    onClick={() => router.push('/queues')}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-150 ${
                      pathname.startsWith('/queues')
                        ? 'bg-violet-600/20 text-violet-300 border border-violet-500/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
                    }`}
                  >
                    <Layers className="w-4.5 h-4.5" />
                    Queues
                  </button>

                  <button
                    onClick={() => router.push('/jobs')}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-150 ${
                      pathname.startsWith('/jobs')
                        ? 'bg-violet-600/20 text-violet-300 border border-violet-500/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
                    }`}
                  >
                    <Search className="w-4.5 h-4.5" />
                    Job Explorer
                  </button>

                  <button
                    onClick={() => router.push('/workers')}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-150 ${
                      pathname.startsWith('/workers')
                        ? 'bg-violet-600/20 text-violet-300 border border-violet-500/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
                    }`}
                  >
                    <Cpu className="w-4.5 h-4.5" />
                    Active Workers
                  </button>
                </nav>
              </div>

              {/* Sidebar Footer */}
              <div className="p-6 border-t border-slate-900/80">
                {user && (
                  <div className="mb-4">
                    <div className="text-xs font-semibold text-slate-300 truncate">{user.firstName} {user.lastName}</div>
                    <div className="text-[10px] text-slate-500 truncate">{user.email}</div>
                  </div>
                )}
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3 px-4 py-2 rounded-lg text-sm font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-all duration-150"
                >
                  <LogOut className="w-4 h-4" />
                  Logout
                </button>
              </div>
            </aside>

            {/* Main Workspace */}
            <main className="flex-1 overflow-y-auto p-8 max-h-screen">
              {children}
            </main>
          </div>
        )}
      </body>
    </html>
  );
}
