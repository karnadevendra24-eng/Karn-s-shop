import React, { useCallback, useEffect, useState } from 'react';
import { AdminLayout } from '../../components/AdminLayout';
import { apiFetch, ApiError } from '../../lib/api';
import type { StoreClass, StoreSubject } from '../../shared/types';

export function AdminClassesPage() {
  const [classes, setClasses] = useState<StoreClass[]>([]);
  const [subjects, setSubjects] = useState<StoreSubject[]>([]);
  const [className, setClassName] = useState('');
  const [classDesc, setClassDesc] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [subjectClassId, setSubjectClassId] = useState('class-9');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ classes: StoreClass[]; subjects: StoreSubject[] }>('/api/admin/classes');
      setClasses(res.classes);
      setSubjects(res.subjects);
      if (res.classes[0] && !res.classes.some((c) => c.id === subjectClassId)) {
        setSubjectClassId(res.classes[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load classes and subjects.');
    }
  }, [subjectClassId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/classes', {
        method: 'POST',
        body: JSON.stringify({ name: className, description: classDesc, sortOrder: classes.length + 1 }),
      });
      setClassName('');
      setClassDesc('');
      setNotice('Class added.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add class.');
    }
  };

  const toggleClass = async (cls: StoreClass) => {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/classes/${cls.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !cls.enabled }),
      });
      setNotice(`${cls.name} ${!cls.enabled ? 'enabled' : 'disabled'}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update class.');
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/subjects', {
        method: 'POST',
        body: JSON.stringify({ name: subjectName, classId: subjectClassId }),
      });
      setSubjectName('');
      setNotice('Subject added.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add subject.');
    }
  };

  const toggleSubject = async (s: StoreSubject) => {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/subjects/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !s.enabled }),
      });
      setNotice(`${s.name} ${!s.enabled ? 'enabled' : 'disabled'}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update subject.');
    }
  };

  return (
    <AdminLayout
      title="Classes & Subjects"
      subtitle="Add, edit, or disable classes and subjects dynamically without modifying source code."
    >
      {error && <div className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid gap-8 lg:grid-cols-2">
        <section className="space-y-4 border border-[#27272A] bg-[#121214] p-6">
          <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Classes</h2>
          <form onSubmit={handleAddClass} className="space-y-3">
            <input
              required
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              placeholder="e.g., Class 8 or JEE Foundation"
              className="min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
            />
            <input
              value={classDesc}
              onChange={(e) => setClassDesc(e.target.value)}
              placeholder="Short description"
              className="min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
            />
            <button
              type="submit"
              className="min-h-[38px] bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B]"
            >
              Add Class
            </button>
          </form>

          <div className="divide-y divide-[#27272A] border-t border-[#27272A] pt-2">
            {classes.map((cls) => (
              <div key={cls.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-medium text-[#F5F3EE]">{cls.name}</p>
                  <p className="text-xs text-[#A19E95]">{cls.enabled ? 'Enabled' : 'Disabled'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleClass(cls)}
                  className="text-xs text-[#E2C87B] hover:underline"
                >
                  {cls.enabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4 border border-[#27272A] bg-[#121214] p-6">
          <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Subjects</h2>
          <form onSubmit={handleAddSubject} className="space-y-3">
            <select
              value={subjectClassId}
              onChange={(e) => setSubjectClassId(e.target.value)}
              className="min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              required
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="e.g., Physics"
              className="min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
            />
            <button
              type="submit"
              className="min-h-[38px] bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B]"
            >
              Add Subject
            </button>
          </form>

          <div className="divide-y divide-[#27272A] border-t border-[#27272A] pt-2">
            {subjects.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-medium text-[#F5F3EE]">{s.name}</p>
                  <p className="text-xs text-[#A19E95]">
                    {classes.find((c) => c.id === s.classId)?.name || s.classId} ·{' '}
                    {s.enabled ? 'Enabled' : 'Disabled'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleSubject(s)}
                  className="text-xs text-[#E2C87B] hover:underline"
                >
                  {s.enabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}
