'use client';

import React, { useEffect, useState } from 'react';
import { Layers, Plus, Edit2, Trash2, Pause, Play, Loader2, Save, X } from 'lucide-react';
import { api, getStoredOrg } from '../../utils/api';

interface Project {
  id: string;
  name: string;
}

interface RetryPolicy {
  id: string;
  strategy: 'FIXED' | 'LINEAR' | 'EXPONENTIAL';
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

interface Queue {
  id: string;
  name: string;
  maxConcurrency: number;
  status: 'ACTIVE' | 'PAUSED';
  retryPolicy: RetryPolicy | null;
  _count?: {
    jobs: number;
  };
}

export default function QueuesPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [queues, setQueues] = useState<Queue[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Queue Form State
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [queueName, setQueueName] = useState('');
  const [maxConcurrency, setMaxConcurrency] = useState(5);
  const [retryStrategy, setRetryStrategy] = useState<'FIXED' | 'LINEAR' | 'EXPONENTIAL'>('EXPONENTIAL');
  const [maxRetries, setMaxRetries] = useState(3);
  const [baseDelayMs, setBaseDelayMs] = useState(1000);
  const [maxDelayMs, setMaxDelayMs] = useState(60000);
  const [formError, setFormError] = useState<string | null>(null);

  // Edit State
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const [editConcurrency, setEditConcurrency] = useState(5);
  const [editStrategy, setEditStrategy] = useState<'FIXED' | 'LINEAR' | 'EXPONENTIAL'>('EXPONENTIAL');
  const [editMaxRetries, setEditMaxRetries] = useState(3);
  const [editBaseDelayMs, setEditBaseDelayMs] = useState(1000);
  const [editMaxDelayMs, setEditMaxDelayMs] = useState(60000);

  useEffect(() => {
    fetchProjects();
  }, []);

  useEffect(() => {
    if (selectedProjectId) {
      fetchQueues();
    }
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
    } catch (err) {
      console.error('Failed to load projects', err);
      setIsLoading(false);
    }
  };

  const fetchQueues = async () => {
    setIsLoading(true);
    try {
      const data = await api.get(`/projects/${selectedProjectId}/queues`);
      setQueues(data);
    } catch (err) {
      console.error('Failed to load queues', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!queueName.trim()) {
      setFormError('Queue name is required');
      return;
    }

    try {
      const payload = {
        name: queueName,
        maxConcurrency,
        status: 'ACTIVE',
        retryPolicy: {
          strategy: retryStrategy,
          maxRetries,
          baseDelayMs,
          maxDelayMs,
        },
      };

      await api.post(`/projects/${selectedProjectId}/queues`, payload);
      // Reset Form
      setQueueName('');
      setMaxConcurrency(5);
      setRetryStrategy('EXPONENTIAL');
      setMaxRetries(3);
      setBaseDelayMs(1000);
      setMaxDelayMs(60000);
      setShowCreateForm(false);
      fetchQueues();
    } catch (err: any) {
      setFormError(err.message || 'Failed to create queue');
    }
  };

  const handleTogglePause = async (queue: Queue) => {
    try {
      const newStatus = queue.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
      await api.put(`/projects/queues/${queue.id}`, { status: newStatus });
      fetchQueues();
    } catch (err) {
      console.error('Failed to toggle queue status', err);
    }
  };

  const handleDeleteQueue = async (id: string) => {
    if (!confirm('Are you sure you want to delete this queue? All jobs belonging to it will be permanently deleted.')) return;
    try {
      await api.delete(`/projects/queues/${id}`);
      fetchQueues();
    } catch (err) {
      console.error('Failed to delete queue', err);
    }
  };

  const handleStartEdit = (queue: Queue) => {
    setEditingQueueId(queue.id);
    setEditConcurrency(queue.maxConcurrency);
    if (queue.retryPolicy) {
      setEditStrategy(queue.retryPolicy.strategy);
      setEditMaxRetries(queue.retryPolicy.maxRetries);
      setEditBaseDelayMs(queue.retryPolicy.baseDelayMs);
      setEditMaxDelayMs(queue.retryPolicy.maxDelayMs);
    } else {
      setEditStrategy('EXPONENTIAL');
      setEditMaxRetries(3);
      setEditBaseDelayMs(1000);
      setEditMaxDelayMs(60000);
    }
  };

  const handleSaveEdit = async (id: string) => {
    try {
      await api.put(`/projects/queues/${id}`, {
        maxConcurrency: editConcurrency,
        retryPolicy: {
          strategy: editStrategy,
          maxRetries: editMaxRetries,
          baseDelayMs: editBaseDelayMs,
          maxDelayMs: editMaxDelayMs,
        },
      });
      setEditingQueueId(null);
      fetchQueues();
    } catch (err) {
      console.error('Failed to save queue modifications', err);
    }
  };

  if (isLoading && projects.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 text-violet-500 animate-spin" />
        <span className="text-sm font-semibold tracking-wider text-violet-400">LOADING QUEUES...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-white tracking-tight">Queue Management</h2>
          <p className="text-sm text-slate-400">Define pipeline capacities and failure policies</p>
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

          <button
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="flex items-center gap-2 bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold px-4 py-2.5 rounded-lg transition-all duration-150 border border-violet-500/30"
          >
            <Plus className="w-4 h-4" />
            Create Queue
          </button>
        </div>
      </div>

      {/* Creation form */}
      {showCreateForm && (
        <div className="glass-card p-6 rounded-2xl max-w-2xl">
          <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-900">
            <h3 className="font-bold text-white text-base">New Queue Configuration</h3>
            <button onClick={() => setShowCreateForm(false)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleCreateQueue} className="space-y-4">
            {formError && (
              <div className="px-4 py-2 bg-rose-500/10 border border-rose-500/20 rounded-lg text-xs font-semibold text-rose-400">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Queue Name</label>
                <input
                  type="text"
                  required
                  value={queueName}
                  onChange={(e) => setQueueName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg px-3 py-2 outline-none"
                  placeholder="e.g. email-delivery-queue"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Concurrency Limit</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={maxConcurrency}
                  onChange={(e) => setMaxConcurrency(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg px-3 py-2 outline-none"
                />
              </div>
            </div>

            <div className="border-t border-slate-900/60 pt-3">
              <h4 className="text-xs font-bold text-violet-400 mb-3">Retry Backoff Strategy</h4>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Strategy</label>
                  <select
                    value={retryStrategy}
                    onChange={(e) => setRetryStrategy(e.target.value as any)}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded-lg px-2 py-1.5 outline-none cursor-pointer"
                  >
                    <option value="FIXED">FIXED</option>
                    <option value="LINEAR">LINEAR</option>
                    <option value="EXPONENTIAL">EXPONENTIAL</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Max Retries</label>
                  <input
                    type="number"
                    min="0"
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(Number(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded-lg px-2 py-1 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Base Delay (ms)</label>
                  <input
                    type="number"
                    min="100"
                    value={baseDelayMs}
                    onChange={(e) => setBaseDelayMs(Number(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded-lg px-2 py-1 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Max Delay (ms)</label>
                  <input
                    type="number"
                    min="100"
                    value={maxDelayMs}
                    onChange={(e) => setMaxDelayMs(Number(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded-lg px-2 py-1 outline-none"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="bg-violet-600 hover:bg-violet-500 text-white font-bold py-2 px-5 rounded-lg text-xs transition-all duration-150 border border-violet-500/25"
            >
              Create Queue configuration
            </button>
          </form>
        </div>
      )}

      {/* Queues List */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 text-violet-500 animate-spin" />
        </div>
      ) : queues.length === 0 ? (
        <div className="text-center py-16 glass rounded-2xl border border-dashed border-slate-800">
          <Layers className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <h3 className="text-white font-bold text-base">No active Queues configured</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto leading-relaxed">
            Every project requires at least one queue configured to route and balance execution tasks.
          </p>
          <button
            onClick={() => setShowCreateForm(true)}
            className="mt-4 inline-flex items-center gap-2 bg-violet-600/20 hover:bg-violet-600/30 text-violet-400 hover:text-white text-xs font-bold px-4 py-2 border border-violet-500/20 rounded-lg transition-all"
          >
            Create first Queue
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6">
          {queues.map((q) => {
            const isEditing = editingQueueId === q.id;

            return (
              <div key={q.id} className="glass p-6 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-3 flex-1">
                  <div className="flex items-center gap-3">
                    <h3 className="font-extrabold text-white text-lg tracking-tight">{q.name}</h3>
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${q.status === 'ACTIVE' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' : 'bg-rose-500/10 text-rose-400 border border-rose-500/25'}`}>
                      {q.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2 border-t border-slate-900/60">
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide block">Concurrency Limit</span>
                      {isEditing ? (
                        <input
                          type="number"
                          value={editConcurrency}
                          onChange={(e) => setEditConcurrency(Number(e.target.value))}
                          className="mt-1 bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded px-2 py-0.5 outline-none w-20"
                        />
                      ) : (
                        <span className="text-sm font-bold text-slate-300">{q.maxConcurrency} active workers</span>
                      )}
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide block">Retry strategy</span>
                      {isEditing ? (
                        <select
                          value={editStrategy}
                          onChange={(e) => setEditStrategy(e.target.value as any)}
                          className="mt-1 bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded px-1 py-0.5 outline-none cursor-pointer"
                        >
                          <option value="FIXED">FIXED</option>
                          <option value="LINEAR">LINEAR</option>
                          <option value="EXPONENTIAL">EXPONENTIAL</option>
                        </select>
                      ) : (
                        <span className="text-sm font-bold text-slate-300">{q.retryPolicy?.strategy || 'EXPONENTIAL'}</span>
                      )}
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide block">Max Retries</span>
                      {isEditing ? (
                        <input
                          type="number"
                          value={editMaxRetries}
                          onChange={(e) => setEditMaxRetries(Number(e.target.value))}
                          className="mt-1 bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded px-2 py-0.5 outline-none w-16"
                        />
                      ) : (
                        <span className="text-sm font-bold text-slate-300">{q.retryPolicy?.maxRetries ?? 3} times</span>
                      )}
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide block">Delay Config (Base/Max)</span>
                      {isEditing ? (
                        <div className="flex items-center gap-1 mt-1">
                          <input
                            type="number"
                            value={editBaseDelayMs}
                            onChange={(e) => setEditBaseDelayMs(Number(e.target.value))}
                            className="bg-slate-900 border border-slate-800 text-slate-200 text-[10px] rounded px-1 py-0.5 outline-none w-14"
                          />
                          <span className="text-slate-500">/</span>
                          <input
                            type="number"
                            value={editMaxDelayMs}
                            onChange={(e) => setEditMaxDelayMs(Number(e.target.value))}
                            className="bg-slate-900 border border-slate-800 text-slate-200 text-[10px] rounded px-1 py-0.5 outline-none w-14"
                          />
                        </div>
                      ) : (
                        <span className="text-sm font-bold text-slate-300">
                          {q.retryPolicy ? `${q.retryPolicy.baseDelayMs}ms / ${q.retryPolicy.maxDelayMs}ms` : '1000ms / 60000ms'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Operations buttons */}
                <div className="flex items-center gap-2 border-t md:border-t-0 border-slate-900 pt-4 md:pt-0">
                  {isEditing ? (
                    <>
                      <button
                        onClick={() => handleSaveEdit(q.id)}
                        className="p-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-all"
                        title="Save Changes"
                      >
                        <Save className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setEditingQueueId(null)}
                        className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition-all"
                        title="Cancel Edit"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => handleTogglePause(q)}
                        className={`p-2 rounded-lg border transition-all ${q.status === 'ACTIVE' ? 'bg-amber-600/10 hover:bg-amber-600/25 border-amber-500/20 text-amber-400' : 'bg-emerald-600/10 hover:bg-emerald-600/25 border-emerald-500/20 text-emerald-400'}`}
                        title={q.status === 'ACTIVE' ? 'Pause Queue' : 'Resume Queue'}
                      >
                        {q.status === 'ACTIVE' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                      </button>
                      <button
                        onClick={() => handleStartEdit(q)}
                        className="p-2 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white rounded-lg transition-all"
                        title="Configure Queue"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteQueue(q.id)}
                        className="p-2 bg-rose-600/10 border border-rose-500/20 text-rose-400 hover:bg-rose-600/20 hover:text-rose-300 rounded-lg transition-all"
                        title="Delete Queue"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
