'use client';

import React, { useEffect, useState } from 'react';
import { Layers, Cpu, AlertTriangle, Play, Loader2, Plus, Calendar, RotateCcw } from 'lucide-react';
import { api, getStoredOrg } from '../utils/api';

interface Stats {
  queuesCount: number;
  activeWorkers: number;
  dlqCount: number;
  jobStates: {
    QUEUED: number;
    CLAIMED: number;
    RUNNING: number;
    COMPLETED: number;
    FAILED: number;
    CANCELLED: number;
  };
  past24hExecutions: {
    COMPLETED: number;
    FAILED: number;
    RUNNING: number;
  };
}

interface Project {
  id: string;
  name: string;
}

interface Queue {
  id: string;
  name: string;
}

export default function DashboardPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [queues, setQueues] = useState<Queue[]>([]);
  
  // Project creation form
  const [newProjectName, setNewProjectName] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);

  // Quick Ingest State
  const [selectedQueueId, setSelectedQueueId] = useState('');
  const [durationMs, setDurationMs] = useState(2000);
  const [failChance, setFailChance] = useState(0);
  const [cronExpression, setCronExpression] = useState('');
  const [delayMs, setDelayMs] = useState(0);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load Projects on mount
  useEffect(() => {
    fetchProjects();
  }, []);

  // Poll stats when selected project changes
  useEffect(() => {
    if (!selectedProjectId) return;

    fetchStats();
    fetchQueues();

    const interval = setInterval(() => {
      fetchStats();
    }, 3000); // Poll metrics every 3 seconds

    return () => clearInterval(interval);
  }, [selectedProjectId]);

  const fetchProjects = async () => {
    try {
      const org = getStoredOrg();
      if (!org) return;
      const data = await api.get(`/projects?organizationId=${org.id}`);
      setProjects(data);
      if (data.length > 0) {
        setSelectedProjectId(data[0].id);
      } else {
        setIsLoading(false);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch projects');
      setIsLoading(false);
    }
  };

  const fetchQueues = async () => {
    if (!selectedProjectId) return;
    try {
      const data = await api.get(`/projects/${selectedProjectId}/queues`);
      setQueues(data);
      if (data.length > 0) {
        setSelectedQueueId(data[0].id);
      }
    } catch (err) {
      console.error('Failed to fetch queues', err);
    }
  };

  const fetchStats = async () => {
    if (!selectedProjectId) return;
    try {
      const data = await api.get(`/jobs/stats?projectId=${selectedProjectId}`);
      setStats(data);
      setIsLoading(false);
    } catch (err: any) {
      console.error('Failed to fetch statistics', err);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    setIsCreatingProject(true);
    setError(null);

    try {
      const org = getStoredOrg();
      const project = await api.post('/projects', {
        name: newProjectName,
        organizationId: org.id,
      });
      setProjects((prev) => [...prev, project]);
      setSelectedProjectId(project.id);
      setNewProjectName('');
      setIsCreatingProject(false);
    } catch (err: any) {
      setError(err.message || 'Failed to create project');
      setIsCreatingProject(false);
    }
  };

  const handleIngestJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQueueId) return;
    setIsIngesting(true);
    setIngestResult(null);

    try {
      const payload = {
        queueId: selectedQueueId,
        payload: {
          durationMs,
          failChance,
          description: `Simulated job enqueued via quick ingestion at ${new Date().toLocaleTimeString()}`,
        },
        cronExpression: cronExpression || undefined,
        delayMs: delayMs > 0 ? delayMs : undefined,
      };

      const res = await api.post('/jobs/ingest', payload);
      setIngestResult(res.message || 'Job ingested successfully!');
      fetchStats();
      // Clear form
      setCronExpression('');
      setDelayMs(0);
    } catch (err: any) {
      setIngestResult(`Error: ${err.message}`);
    } finally {
      setIsIngesting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 text-violet-500 animate-spin" />
        <span className="text-sm font-semibold tracking-wider text-violet-400">LOADING METRICS...</span>
      </div>
    );
  }

  // Onboarding state: No projects defined
  if (projects.length === 0) {
    return (
      <div className="max-w-md mx-auto mt-12">
        <div className="text-center mb-8">
          <Layers className="w-12 h-12 text-violet-500 mx-auto mb-4" />
          <h2 className="text-2xl font-black text-white">Create your first Project</h2>
          <p className="text-sm text-slate-400 mt-1">Projects own your job queues and configurations</p>
        </div>

        <div className="glass-card p-8 rounded-2xl">
          <form onSubmit={handleCreateProject} className="space-y-4">
            {error && (
              <div className="px-4 py-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-xs font-semibold text-rose-400">
                {error}
              </div>
            )}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Project Name</label>
              <input
                type="text"
                required
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 rounded-lg px-4 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-all"
                placeholder="e.g. Production Data Pipeline"
              />
            </div>
            <button
              type="submit"
              disabled={isCreatingProject}
              className="w-full bg-violet-600 hover:bg-violet-500 text-white font-bold py-2.5 rounded-lg text-sm transition-all duration-150 flex items-center justify-center gap-2 border border-violet-500/50 shadow-[0_4px_20px_rgba(139,92,246,0.25)]"
            >
              {isCreatingProject ? 'Creating...' : 'Initialize Project'}
              <Plus className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  const jobStates = stats?.jobStates || { QUEUED: 0, CLAIMED: 0, RUNNING: 0, COMPLETED: 0, FAILED: 0, CANCELLED: 0 };
  const totalJobs = Object.values(jobStates).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-8">
      {/* Header with Project Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-white tracking-tight">System Health & Metrics</h2>
          <p className="text-sm text-slate-400">Real-time status of worker execution and queues</p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="bg-slate-900 border border-slate-850 hover:border-slate-700 text-slate-200 text-sm font-semibold rounded-lg px-4 py-2 outline-none cursor-pointer transition-all"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                Project: {p.name}
              </option>
            ))}
          </select>

          {/* Quick Create Project Toggle */}
          <button
            onClick={() => {
              const name = prompt('Enter name of new project:');
              if (name) {
                const org = getStoredOrg();
                api.post('/projects', { name, organizationId: org.id }).then((p) => {
                  setProjects((prev) => [...prev, p]);
                  setSelectedProjectId(p.id);
                });
              }
            }}
            className="p-2 bg-slate-900 border border-slate-850 hover:border-slate-700 text-slate-300 hover:text-white rounded-lg transition-all"
            title="Create Project"
          >
            <Plus className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

      {/* Stats Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="glass-card p-6 rounded-2xl flex items-center justify-between relative overflow-hidden">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Active Workers</span>
            <div className="text-3xl font-black text-white mt-1.5">{stats?.activeWorkers || 0}</div>
          </div>
          <div className={`p-4 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-xl ${stats?.activeWorkers && stats.activeWorkers > 0 ? 'glow-pulse' : ''}`}>
            <Cpu className="w-6 h-6" />
          </div>
        </div>

        <div className="glass-card p-6 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Queued / Running</span>
            <div className="text-3xl font-black text-white mt-1.5">
              <span className="text-violet-400">{jobStates.QUEUED}</span>
              <span className="text-slate-500 mx-1">/</span>
              <span className="text-amber-400">{jobStates.RUNNING}</span>
            </div>
          </div>
          <div className="p-4 bg-violet-500/10 border border-violet-500/20 text-violet-400 rounded-xl">
            <Layers className="w-6 h-6 animate-pulse" />
          </div>
        </div>

        <div className="glass-card p-6 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Total Completed</span>
            <div className="text-3xl font-black text-emerald-400 mt-1.5">{jobStates.COMPLETED}</div>
          </div>
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-xl">
            <RotateCcw className="w-6 h-6" />
          </div>
        </div>

        <div className="glass-card p-6 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Dead Letter Queue (DLQ)</span>
            <div className="text-3xl font-black text-rose-500 mt-1.5">{stats?.dlqCount || 0}</div>
          </div>
          <div className={`p-4 rounded-xl ${stats?.dlqCount && stats.dlqCount > 0 ? 'bg-rose-500/15 border border-rose-500/30 text-rose-500' : 'bg-slate-900/60 border border-slate-800 text-slate-500'}`}>
            <AlertTriangle className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Main Grid: Job status split + Simulation Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Job Status splits */}
        <div className="lg:col-span-2 space-y-6">
          <div className="glass-card p-6 rounded-2xl">
            <h3 className="font-bold text-white text-base mb-4">Job Execution State Distribution</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-slate-900/40 border border-slate-850 p-4 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Queued</span>
                <div className="text-2xl font-black text-slate-300 mt-1">{jobStates.QUEUED}</div>
              </div>
              <div className="bg-slate-900/40 border border-slate-850 p-4 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Claimed</span>
                <div className="text-2xl font-black text-indigo-400 mt-1">{jobStates.CLAIMED}</div>
              </div>
              <div className="bg-slate-900/40 border border-slate-850 p-4 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Running</span>
                <div className="text-2xl font-black text-amber-400 mt-1">{jobStates.RUNNING}</div>
              </div>
              <div className="bg-slate-900/40 border border-slate-850 p-4 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Completed</span>
                <div className="text-2xl font-black text-emerald-400 mt-1">{jobStates.COMPLETED}</div>
              </div>
              <div className="bg-slate-900/40 border border-slate-850 p-4 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Failed</span>
                <div className="text-2xl font-black text-rose-500 mt-1">{jobStates.FAILED}</div>
              </div>
              <div className="bg-slate-900/40 border border-slate-850 p-4 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Cancelled</span>
                <div className="text-2xl font-black text-slate-500 mt-1">{jobStates.CANCELLED}</div>
              </div>
            </div>

            <div className="mt-6 flex justify-between text-xs text-slate-400 border-t border-slate-900 pt-4">
              <span>Total Jobs Tracked: <strong>{totalJobs}</strong></span>
              <span>Queues Active: <strong>{stats?.queuesCount || 0}</strong></span>
            </div>
          </div>

          <div className="glass-card p-6 rounded-2xl">
            <h3 className="font-bold text-white text-base mb-4">Throughput (Past 24 Hours)</h3>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs font-semibold mb-1">
                  <span className="text-emerald-400">Completed Executions</span>
                  <span>{stats?.past24hExecutions.COMPLETED || 0}</span>
                </div>
                <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${
                        stats?.past24hExecutions.COMPLETED
                          ? Math.min(100, (stats.past24hExecutions.COMPLETED / Math.max(1, stats.past24hExecutions.COMPLETED + stats.past24hExecutions.FAILED)) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold mb-1">
                  <span className="text-rose-500">Failed Executions</span>
                  <span>{stats?.past24hExecutions.FAILED || 0}</span>
                </div>
                <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="bg-rose-500 h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${
                        stats?.past24hExecutions.FAILED
                          ? Math.min(100, (stats.past24hExecutions.FAILED / Math.max(1, stats.past24hExecutions.COMPLETED + stats.past24hExecutions.FAILED)) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Simulation Panel */}
        <div className="glass-card p-6 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <Play className="w-5 h-5 text-violet-400" />
              <h3 className="font-bold text-white text-base">Quick Job Ingestion</h3>
            </div>
            <p className="text-xs text-slate-400 mb-5 leading-relaxed">
              Enqueue test jobs with simulation workloads to visually verify concurrency limits, polling, and retry dynamics.
            </p>

            {queues.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                No active queues found. Create one under the Queues page.
              </div>
            ) : (
              <form onSubmit={handleIngestJob} className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Select Target Queue</label>
                  <select
                    value={selectedQueueId}
                    onChange={(e) => setSelectedQueueId(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg px-3 py-2 outline-none cursor-pointer"
                  >
                    {queues.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Simulated Duration (ms)</label>
                    <input
                      type="number"
                      value={durationMs}
                      onChange={(e) => setDurationMs(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg px-3 py-2 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Fail Chance (0.0 - 1.0)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="1"
                      value={failChance}
                      onChange={(e) => setFailChance(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg px-3 py-2 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Delay Enqueue (ms, optional)</label>
                  <input
                    type="number"
                    value={delayMs}
                    onChange={(e) => setDelayMs(Number(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg px-3 py-2 outline-none"
                    placeholder="e.g. 10000 for 10s delay"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Cron Expression (optional)</label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500">
                      <Calendar className="w-3.5 h-3.5" />
                    </span>
                    <input
                      type="text"
                      value={cronExpression}
                      onChange={(e) => setCronExpression(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg pl-9 pr-3 py-2 outline-none"
                      placeholder="e.g. */10 * * * * *"
                    />
                  </div>
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Use 6 fields (seconds) for sub-minute schedules.</span>
                </div>

                <button
                  type="submit"
                  disabled={isIngesting}
                  className="w-full bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold py-2.5 rounded-lg text-xs transition-all duration-150 flex items-center justify-center gap-2 border border-violet-500/30"
                >
                  {isIngesting ? 'Ingesting...' : 'Enqueue Job'}
                  <Play className="w-3.5 h-3.5 fill-current" />
                </button>
              </form>
            )}
          </div>

          {ingestResult && (
            <div className={`mt-4 px-3 py-2 border rounded-lg text-[11px] font-semibold ${ingestResult.startsWith('Error') ? 'bg-rose-500/10 border-rose-500/20 text-rose-400' : 'bg-violet-500/10 border-violet-500/20 text-violet-300'}`}>
              {ingestResult}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
