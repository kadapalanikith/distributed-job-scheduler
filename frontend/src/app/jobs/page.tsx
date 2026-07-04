'use client';

import React, { useEffect, useState } from 'react';
import { Search, Loader2, Play, AlertCircle, Trash2, Calendar, FileText, ArrowRightLeft } from 'lucide-react';
import { api, getStoredOrg } from '../../utils/api';

interface Project {
  id: string;
  name: string;
}

interface Queue {
  id: string;
  name: string;
}

interface Job {
  id: string;
  queueId: string;
  status: 'QUEUED' | 'CLAIMED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  payload: any;
  metadata: any;
  priority: number;
  runAt: string;
  attemptCount: number;
  maxAttempts: number;
  batchId: string | null;
  createdAt: string;
  queue: {
    name: string;
    project: { name: string };
  };
}

interface LogEntry {
  id: string;
  logLevel: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  timestamp: string;
}

interface Execution {
  id: string;
  workerId: string | null;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
  errorMessage: string | null;
  durationMs: number | null;
  startedAt: string;
  completedAt: string | null;
  logs: LogEntry[];
}

interface JobDetails extends Job {
  executions: Execution[];
}

interface DlqEntry {
  id: string;
  queueId: string;
  originalJobId: string;
  payload: any;
  metadata: any;
  errorMessage: string | null;
  failedAt: string;
  queue: {
    name: string;
    project: { name: string };
  };
}

export default function JobExplorerPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [queues, setQueues] = useState<Queue[]>([]);
  
  // Navigation Tabs: ACTIVE vs DLQ
  const [activeTab, setActiveTab] = useState<'ACTIVE' | 'DLQ'>('ACTIVE');

  // Active Job Explorer Filters & Pagination
  const [filterQueueId, setFilterQueueId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterBatchId, setFilterBatchId] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [jobs, setJobs] = useState<Job[]>([]);
  
  // DLQ Filters & Pagination
  const [dlqQueueId, setDlqQueueId] = useState('');
  const [dlqPage, setDlqPage] = useState(1);
  const [dlqTotalPages, setDlqTotalPages] = useState(1);
  const [dlqEntries, setDlqEntries] = useState<DlqEntry[]>([]);

  // Detailed view drawer
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [jobDetails, setJobDetails] = useState<JobDetails | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);

  useEffect(() => {
    fetchProjects();
  }, []);

  useEffect(() => {
    if (selectedProjectId) {
      fetchQueues();
      setPage(1);
      setDlqPage(1);
    }
  }, [selectedProjectId]);

  // Refetch items depending on tab and filters
  useEffect(() => {
    if (!selectedProjectId) return;
    
    if (activeTab === 'ACTIVE') {
      fetchJobs();
    } else {
      fetchDlq();
    }
  }, [selectedProjectId, activeTab, filterQueueId, filterStatus, filterBatchId, page, dlqQueueId, dlqPage]);

  // Poll active jobs if some are claimed or running
  useEffect(() => {
    if (activeTab !== 'ACTIVE' || jobs.length === 0) return;
    
    const hasRunningJobs = jobs.some((j) => j.status === 'RUNNING' || j.status === 'CLAIMED');
    if (!hasRunningJobs) return;

    const interval = setInterval(() => {
      fetchJobs(true); // silent fetch
    }, 2000);

    return () => clearInterval(interval);
  }, [jobs, activeTab]);

  // Load details drawer
  useEffect(() => {
    if (selectedJobId) {
      fetchJobDetails(selectedJobId);
    }
  }, [selectedJobId]);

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
    } catch (err) {
      console.error('Failed to load projects', err);
      setIsLoading(false);
    }
  };

  const fetchQueues = async () => {
    try {
      const data = await api.get(`/projects/${selectedProjectId}/queues`);
      setQueues(data);
    } catch (err) {
      console.error('Failed to fetch queues', err);
    }
  };

  const fetchJobs = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      let query = `?page=${page}&limit=15`;
      if (filterQueueId) query += `&queueId=${filterQueueId}`;
      if (filterStatus) query += `&status=${filterStatus}`;
      if (filterBatchId) query += `&batchId=${filterBatchId}`;

      // In real backend, we'd also scope this by project.
      const res = await api.get(`/jobs${query}`);
      setJobs(res.items);
      setTotalPages(res.totalPages || 1);
    } catch (err) {
      console.error('Failed to fetch jobs', err);
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  const fetchDlq = async () => {
    setIsLoading(true);
    try {
      let query = `?page=${dlqPage}&limit=15`;
      if (dlqQueueId) query += `&queueId=${dlqQueueId}`;

      const res = await api.get(`/jobs/dlq${query}`);
      setDlqEntries(res.items);
      setDlqTotalPages(res.totalPages || 1);
    } catch (err) {
      console.error('Failed to load DLQ entries', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchJobDetails = async (id: string) => {
    setIsLoadingDetails(true);
    try {
      const details = await api.get(`/jobs/${id}`);
      setJobDetails(details);
    } catch (err) {
      console.error('Failed to load job details', err);
    } finally {
      setIsLoadingDetails(false);
    }
  };

  const handleCancelJob = async (id: string) => {
    if (!confirm('Are you sure you want to cancel this job?')) return;
    try {
      await api.post(`/jobs/${id}/cancel`, {});
      fetchJobs(true);
      if (selectedJobId === id) fetchJobDetails(id);
    } catch (err) {
      console.error('Failed to cancel job', err);
    }
  };

  const handleRetryJob = async (id: string) => {
    try {
      await api.post(`/jobs/${id}/retry`, {});
      fetchJobs(true);
      if (selectedJobId === id) fetchJobDetails(id);
    } catch (err) {
      console.error('Failed to manually reschedule job', err);
    }
  };

  const handleRedriveDlq = async (entry: DlqEntry) => {
    try {
      await api.post(`/jobs/dlq/${entry.id}/redrive`, {});
      fetchDlq();
    } catch (err) {
      console.error('Failed to redrive job from DLQ', err);
    }
  };

  if (isLoading && projects.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 text-violet-500 animate-spin" />
        <span className="text-sm font-semibold tracking-wider text-violet-400">LOADING EXPLORER...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 relative min-h-screen">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-white tracking-tight">Job Explorer</h2>
          <p className="text-sm text-slate-400">Audit logs, execution states, and payload schemas</p>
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
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-850">
        <button
          onClick={() => {
            setActiveTab('ACTIVE');
            setSelectedJobId(null);
            setJobDetails(null);
          }}
          className={`px-6 py-3 text-sm font-extrabold transition-all duration-150 border-b-2 ${
            activeTab === 'ACTIVE' ? 'border-violet-500 text-violet-400' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Active Job Queue
        </button>
        <button
          onClick={() => {
            setActiveTab('DLQ');
            setSelectedJobId(null);
            setJobDetails(null);
          }}
          className={`px-6 py-3 text-sm font-extrabold transition-all duration-150 border-b-2 ${
            activeTab === 'DLQ' ? 'border-rose-500 text-rose-400' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Dead Letter Queue (DLQ)
        </button>
      </div>

      {/* Filters and Table */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-4">
          
          {/* Active Job Filters */}
          {activeTab === 'ACTIVE' ? (
            <div className="glass p-4 rounded-xl grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Filter Queue</label>
                <select
                  value={filterQueueId}
                  onChange={(e) => setFilterQueueId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-300 text-xs rounded-lg px-2.5 py-1.5 outline-none cursor-pointer"
                >
                  <option value="">All Queues</option>
                  {queues.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Status</label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-300 text-xs rounded-lg px-2.5 py-1.5 outline-none cursor-pointer"
                >
                  <option value="">All States</option>
                  <option value="QUEUED">QUEUED</option>
                  <option value="CLAIMED">CLAIMED</option>
                  <option value="RUNNING">RUNNING</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="FAILED">FAILED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
              </div>

              <div>
                <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Batch ID</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center text-slate-500">
                    <Search className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    value={filterBatchId}
                    onChange={(e) => setFilterBatchId(e.target.value)}
                    placeholder="Search Batch UUID"
                    className="w-full bg-slate-900 border border-slate-800 text-slate-300 text-xs rounded-lg pl-8 pr-2.5 py-1.5 outline-none"
                  />
                </div>
              </div>
            </div>
          ) : (
            /* DLQ Filters */
            <div className="glass p-4 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Filter Queue</label>
                <select
                  value={dlqQueueId}
                  onChange={(e) => setDlqQueueId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-300 text-xs rounded-lg px-2.5 py-1.5 outline-none cursor-pointer"
                >
                  <option value="">All Queues</option>
                  {queues.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Table */}
          {isLoading ? (
            <div className="flex justify-center py-20 glass rounded-2xl">
              <Loader2 className="w-8 h-8 text-violet-500 animate-spin" />
            </div>
          ) : activeTab === 'ACTIVE' ? (
            /* ACTIVE JOBS TABLE */
            <div className="glass rounded-xl overflow-hidden border border-slate-850">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900/60 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                      <th className="p-4">Job ID</th>
                      <th className="p-4">Queue</th>
                      <th className="p-4">Status</th>
                      <th className="p-4">Attempts</th>
                      <th className="p-4">Scheduled Run</th>
                      <th className="p-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-500">No jobs enqueued matching these parameters.</td>
                      </tr>
                    ) : (
                      jobs.map((j) => (
                        <tr
                          key={j.id}
                          onClick={() => setSelectedJobId(j.id)}
                          className={`border-b border-slate-900 hover:bg-slate-900/40 cursor-pointer transition-colors ${
                            selectedJobId === j.id ? 'bg-violet-950/20' : ''
                          }`}
                        >
                          <td className="p-4 font-mono text-slate-400 font-medium truncate max-w-[120px]">{j.id}</td>
                          <td className="p-4 font-semibold text-slate-300">{j.queue.name}</td>
                          <td className="p-4">
                            <span
                              className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full border ${
                                j.status === 'COMPLETED'
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                  : j.status === 'RUNNING'
                                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20 animate-pulse'
                                  : j.status === 'CLAIMED'
                                  ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                                  : j.status === 'FAILED'
                                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                  : j.status === 'CANCELLED'
                                  ? 'bg-slate-800 text-slate-400 border-slate-700'
                                  : 'bg-slate-900 text-slate-300 border-slate-800'
                              }`}
                            >
                              {j.status}
                            </span>
                          </td>
                          <td className="p-4 text-slate-400 font-semibold">{j.attemptCount} / {j.maxAttempts}</td>
                          <td className="p-4 text-slate-400">{new Date(j.runAt).toLocaleTimeString()}</td>
                          <td className="p-4" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              {j.status === 'QUEUED' || j.status === 'CLAIMED' ? (
                                <button
                                  onClick={() => handleCancelJob(j.id)}
                                  className="text-[10px] font-bold text-rose-400 hover:text-rose-300 bg-rose-500/10 border border-rose-500/20 px-2.5 py-1 rounded"
                                >
                                  Cancel
                                </button>
                              ) : j.status === 'FAILED' || j.status === 'CANCELLED' ? (
                                <button
                                  onClick={() => handleRetryJob(j.id)}
                                  className="text-[10px] font-bold text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded"
                                >
                                  Retry
                                </button>
                              ) : (
                                <span className="text-slate-600">-</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="p-4 bg-slate-900/30 border-t border-slate-850 flex items-center justify-between text-xs">
                  <button
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                    className="px-3 py-1 bg-slate-900 border border-slate-800 rounded text-slate-400 disabled:opacity-30 hover:text-white"
                  >
                    Prev
                  </button>
                  <span className="text-slate-400 font-semibold">Page {page} of {totalPages}</span>
                  <button
                    disabled={page === totalPages}
                    onClick={() => setPage(page + 1)}
                    className="px-3 py-1 bg-slate-900 border border-slate-800 rounded text-slate-400 disabled:opacity-30 hover:text-white"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* DEAD LETTER QUEUE TABLE */
            <div className="glass rounded-xl overflow-hidden border border-slate-850">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900/60 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                      <th className="p-4">Original ID</th>
                      <th className="p-4">Queue</th>
                      <th className="p-4">Failure Reason</th>
                      <th className="p-4">Failed At</th>
                      <th className="p-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dlqEntries.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-500">No failures recorded in the Dead Letter Queue.</td>
                      </tr>
                    ) : (
                      dlqEntries.map((entry) => (
                        <tr
                          key={entry.id}
                          className="border-b border-slate-900 hover:bg-slate-900/20"
                        >
                          <td className="p-4 font-mono text-slate-400 font-medium truncate max-w-[120px]">{entry.originalJobId}</td>
                          <td className="p-4 font-semibold text-slate-300">{entry.queue.name}</td>
                          <td className="p-4 text-rose-400 font-medium max-w-[200px] truncate" title={entry.errorMessage || ''}>
                            {entry.errorMessage || 'Unknown execution failure'}
                          </td>
                          <td className="p-4 text-slate-400">{new Date(entry.failedAt).toLocaleTimeString()}</td>
                          <td className="p-4">
                            <button
                              onClick={() => handleRedriveDlq(entry)}
                              className="text-[10px] font-bold text-violet-400 hover:text-violet-300 bg-violet-500/10 border border-violet-500/20 px-2.5 py-1 rounded flex items-center gap-1"
                              title="Restore to original queue"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              Re-drive
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* DLQ Pagination */}
              {dlqTotalPages > 1 && (
                <div className="p-4 bg-slate-900/30 border-t border-slate-850 flex items-center justify-between text-xs">
                  <button
                    disabled={dlqPage === 1}
                    onClick={() => setDlqPage(dlqPage - 1)}
                    className="px-3 py-1 bg-slate-900 border border-slate-800 rounded text-slate-400 disabled:opacity-30 hover:text-white"
                  >
                    Prev
                  </button>
                  <span className="text-slate-400 font-semibold">Page {dlqPage} of {dlqTotalPages}</span>
                  <button
                    disabled={dlqPage === dlqTotalPages}
                    onClick={() => setDlqPage(dlqPage + 1)}
                    className="px-3 py-1 bg-slate-900 border border-slate-800 rounded text-slate-400 disabled:opacity-30 hover:text-white"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Detailed Job Inspector Sidebar */}
        <div className="xl:col-span-1">
          {selectedJobId ? (
            <div className="glass-card p-6 rounded-2xl space-y-6 sticky top-6">
              <div className="flex justify-between items-center pb-3 border-b border-slate-900">
                <h3 className="font-extrabold text-white text-base">Job Inspector</h3>
                <button
                  onClick={() => {
                    setSelectedJobId(null);
                    setJobDetails(null);
                  }}
                  className="text-slate-400 hover:text-white text-xs font-semibold px-2 py-1 bg-slate-900 rounded"
                >
                  Close
                </button>
              </div>

              {isLoadingDetails || !jobDetails ? (
                <div className="flex flex-col items-center py-12 gap-2">
                  <Loader2 className="w-6 h-6 text-violet-500 animate-spin" />
                  <span className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">Fetching details...</span>
                </div>
              ) : (
                <div className="space-y-6 text-xs">
                  {/* Job Identity */}
                  <div>
                    <div className="text-[9px] uppercase tracking-wider font-bold text-slate-500">Job ID</div>
                    <div className="font-mono text-[11px] text-violet-300 font-semibold bg-slate-900/60 p-2 border border-slate-850 rounded-lg mt-1 break-all select-all">
                      {jobDetails.id}
                    </div>
                  </div>

                  {/* Attributes */}
                  <div className="grid grid-cols-2 gap-4 bg-slate-900/20 border border-slate-900 p-4 rounded-xl">
                    <div>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block">Queue</span>
                      <span className="font-semibold text-slate-200">{jobDetails.queue.name}</span>
                    </div>
                    <div>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block">Status</span>
                      <span className="font-bold text-slate-200">{jobDetails.status}</span>
                    </div>
                    <div>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block">Priority</span>
                      <span className="font-semibold text-slate-200">{jobDetails.priority}</span>
                    </div>
                    <div>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block">Attempts</span>
                      <span className="font-semibold text-slate-200">{jobDetails.attemptCount} / {jobDetails.maxAttempts}</span>
                    </div>
                  </div>

                  {/* Payload display */}
                  <div>
                    <div className="flex items-center gap-1.5 text-[9px] uppercase tracking-wider font-bold text-slate-500 mb-1.5">
                      <FileText className="w-3.5 h-3.5" />
                      Job Payload
                    </div>
                    <pre className="bg-slate-900 p-4 border border-slate-850 rounded-xl overflow-x-auto text-[10px] font-mono text-emerald-400 select-all leading-relaxed max-h-[160px]">
                      {JSON.stringify(jobDetails.payload, null, 2)}
                    </pre>
                  </div>

                  {/* Execution history with nested logs */}
                  <div className="space-y-3">
                    <div className="text-[9px] uppercase tracking-wider font-bold text-slate-500 border-b border-slate-900 pb-1.5">
                      Execution Attempts History
                    </div>
                    
                    {jobDetails.executions.length === 0 ? (
                      <div className="text-center py-4 text-slate-500 italic">No executions registered yet.</div>
                    ) : (
                      <div className="space-y-4 max-h-[300px] overflow-y-auto pr-1">
                        {jobDetails.executions.map((exec, idx) => (
                          <div key={exec.id} className="p-3 bg-slate-900/40 border border-slate-850 rounded-lg space-y-2">
                            <div className="flex justify-between items-center text-[10px]">
                              <span className="font-semibold text-slate-300">
                                Attempt #{jobDetails.executions.length - idx}
                              </span>
                              <span className={`font-extrabold text-[8px] uppercase px-1.5 py-0.5 rounded border ${
                                exec.status === 'COMPLETED' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : exec.status === 'FAILED' ? 'bg-rose-500/10 text-rose-400 border-rose-500/20' : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                              }`}>
                                {exec.status}
                              </span>
                            </div>

                            <div className="text-[10px] text-slate-400 space-y-1">
                              <div>Start: {new Date(exec.startedAt).toLocaleString()}</div>
                              {exec.durationMs && <div>Duration: {exec.durationMs}ms</div>}
                              {exec.errorMessage && (
                                <div className="text-rose-400 font-medium border-l border-rose-500/40 pl-2 mt-1">
                                  Error: {exec.errorMessage}
                                </div>
                              )}
                            </div>

                            {/* Execution specific logs */}
                            {exec.logs && exec.logs.length > 0 && (
                              <div className="border-t border-slate-850/60 pt-2 mt-2 space-y-1">
                                <div className="text-[8px] uppercase tracking-widest font-bold text-slate-500 mb-1">Logs:</div>
                                <div className="space-y-1 font-mono text-[9px] max-h-[100px] overflow-y-auto">
                                  {exec.logs.map((log) => (
                                    <div key={log.id} className={`leading-relaxed ${log.logLevel === 'ERROR' ? 'text-rose-400' : 'text-slate-400'}`}>
                                      [{log.logLevel}] {log.message}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="glass p-8 text-center text-xs text-slate-500 rounded-2xl sticky top-6 border border-dashed border-slate-800">
              Select a job row in the explorer table to inspect its runtime payload parameters, execution log outputs, and network attempt retry histories.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
