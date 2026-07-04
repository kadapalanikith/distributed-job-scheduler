'use client';

import React, { useEffect, useState } from 'react';
import { Cpu, Trash2, Loader2, Play, Activity } from 'lucide-react';
import { api } from '../../utils/api';

interface Worker {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE' | 'DRAINING';
  lastHeartbeat: string;
  createdAt: string;
  _count: {
    jobs: number;
  };
}

export default function WorkersPage() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    fetchWorkers();

    const interval = setInterval(() => {
      fetchWorkers(true); // Silent polling update
    }, 3000);

    return () => clearInterval(interval);
  }, []);

  const fetchWorkers = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const data = await api.get('/jobs/workers');
      setWorkers(data);
    } catch (err) {
      console.error('Failed to load workers', err);
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  const handleUnregisterWorker = async (id: string) => {
    if (!confirm('Are you sure you want to unregister this worker? If it is currently running, it will be forcefully detached.')) return;

    try {
      await api.delete(`/jobs/workers/${id}`);
      fetchWorkers(true);
    } catch (err) {
      console.error('Failed to unregister worker', err);
    }
  };

  const isWorkerDead = (lastHeartbeatStr: string) => {
    const diffSeconds = (Date.now() - new Date(lastHeartbeatStr).getTime()) / 1000;
    return diffSeconds > 25; // Considered dead if no heartbeat for 25 seconds
  };

  const getRelativeTime = (isoString: string) => {
    const diffMs = Date.now() - new Date(isoString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 5) return 'just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    return `${diffMin}m ago`;
  };

  if (isLoading && workers.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 text-violet-500 animate-spin" />
        <span className="text-sm font-semibold tracking-wider text-violet-400">LOADING REGISTRY...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-black text-white tracking-tight">Active Workers Registry</h2>
        <p className="text-sm text-slate-400">Monitor active threads and CPU execution channels</p>
      </div>

      {workers.length === 0 ? (
        <div className="text-center py-16 glass rounded-2xl border border-dashed border-slate-800">
          <Activity className="w-10 h-10 text-slate-600 mx-auto mb-3 animate-pulse" />
          <h3 className="text-white font-bold text-base">No workers registered</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto leading-relaxed">
            Please run the worker daemon from your terminal using `npm run start` or running `ts-node src/worker.ts` to begin executing background jobs.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {workers.map((worker) => {
            const isDead = isWorkerDead(worker.lastHeartbeat);
            const statusLabel = isDead ? 'DEAD / OFFLINE' : worker.status;

            return (
              <div
                key={worker.id}
                className={`glass-card p-6 rounded-2xl flex flex-col justify-between h-48 border relative ${
                  isDead ? 'border-rose-500/10 hover:border-rose-500/20' : 'border-slate-850'
                }`}
              >
                <div>
                  {/* Title & Status */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <div className={`p-2 rounded-lg ${isDead ? 'bg-rose-500/10 text-rose-400' : 'bg-violet-600/15 text-violet-400'}`}>
                        <Cpu className="w-4.5 h-4.5" />
                      </div>
                      <span className="font-extrabold text-white text-sm truncate max-w-[150px]" title={worker.name}>
                        {worker.name}
                      </span>
                    </div>

                    <span
                      className={`text-[8px] font-extrabold tracking-wider uppercase px-2 py-0.5 rounded-full border ${
                        isDead
                          ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                          : worker.status === 'DRAINING'
                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                          : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </div>

                  {/* Body Metrics */}
                  <div className="mt-4 grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Jobs running</span>
                      <div className="text-sm font-extrabold text-slate-300 mt-0.5">
                        {worker._count?.jobs ?? 0} active
                      </div>
                    </div>
                    <div>
                      <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Heartbeat</span>
                      <div className="text-sm font-extrabold text-slate-300 mt-0.5" title={new Date(worker.lastHeartbeat).toLocaleString()}>
                        {getRelativeTime(worker.lastHeartbeat)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer operations */}
                <div className="flex justify-between items-center mt-4 pt-3 border-t border-slate-900/60 text-[10px] text-slate-500 font-mono">
                  <span className="truncate max-w-[130px]">{worker.id}</span>
                  <button
                    onClick={() => handleUnregisterWorker(worker.id)}
                    className="p-1.5 bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-600/20 hover:text-rose-300 rounded transition-all"
                    title="Unregister worker node"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
