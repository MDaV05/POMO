import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1' },
    profile: { is_admin: false },
  }),
}));

vi.mock('@/contexts/SettingsContext', () => ({
  useSettings: () => ({ t }),
}));

vi.mock('@/lib/supabase', () => ({
  formatSupabaseError: (err: unknown) =>
    err instanceof Error ? err.message : String(err),
  requireSupabase: () => {
    throw new Error('not used');
  },
}));

import { LessonEditorModal } from '@/components/lessons/LessonEditorModal';
import type { LessonRow, SubjectRow } from '@/types/database';

const lessonRow = (overrides: Partial<LessonRow> = {}): LessonRow => ({
  id: 'lesson-a',
  title: 'شبکه‌های کامپیوتری',
  code: '',
  is_default: false,
  is_shared: false,
  created_by: 'user-1',
  exam_at: null,
  sort_order: 100,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const subjectRow = (overrides: Partial<SubjectRow> = {}): SubjectRow => ({
  id: 'subject-a',
  lesson_id: 'lesson-a',
  title: 'لایه انتقال',
  total_pages: 48,
  sort_order: 0,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('LessonEditorModal form stability', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps typed lesson and subject drafts when parent re-renders with a fresh subjects array', () => {
    const { rerender } = render(
      <LessonEditorModal
        open
        lesson={null}
        subjects={[]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );

    const titleInput = screen.getByPlaceholderText(
      'مثلاً: شبکه‌های کامپیوتری'
    ) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: 'شبکه‌های کامپیوتری' } });

    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(t.lessons.addSubject) })
    );
    const subjectInput = screen.getByPlaceholderText(
      t.lessons.subjectTitle
    ) as HTMLInputElement;
    fireEvent.change(subjectInput, { target: { value: 'لایه انتقال' } });

    // Simulate StudyLiveContext refresh creating a new `[]` literal each render.
    rerender(
      <LessonEditorModal
        open
        lesson={null}
        subjects={[]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );

    expect(titleInput.value).toBe('شبکه‌های کامپیوتری');
    expect(
      (screen.getByPlaceholderText(t.lessons.subjectTitle) as HTMLInputElement).value
    ).toBe('لایه انتقال');

    // Re-opening the modal for a new lesson still clears the previous draft.
    rerender(
      <LessonEditorModal
        open={false}
        lesson={null}
        subjects={[]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );
    rerender(
      <LessonEditorModal
        open
        lesson={null}
        subjects={[]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );
    expect(
      (screen.getByPlaceholderText('مثلاً: شبکه‌های کامپیوتری') as HTMLInputElement)
        .value
    ).toBe('');
    expect(screen.queryByPlaceholderText(t.lessons.subjectTitle)).toBeNull();
  });

  it('keeps edits when the same lesson is refreshed, and reseeds only when the lesson id changes', () => {
    const renderModal = (lesson: LessonRow | null, subjects: SubjectRow[]) => (
      <LessonEditorModal
        open
        lesson={lesson}
        subjects={subjects}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );

    const lessonA = lessonRow();
    const subjectA = subjectRow();
    const { rerender } = render(renderModal(lessonA, [subjectA]));

    const titleInput = screen.getByDisplayValue(
      'شبکه‌های کامپیوتری'
    ) as HTMLInputElement;
    const codeInput = screen.getByPlaceholderText('اختیاری') as HTMLInputElement;
    expect(codeInput.value).toBe('');

    fireEvent.change(titleInput, { target: { value: 'شبکه‌های پیشرفته' } });
    fireEvent.change(codeInput, { target: { value: 'ADV' } });

    // Same id with fresh object/array identities (live refresh) must keep drafts.
    rerender(
      renderModal(lessonRow({ title: 'عنوان تازه از سرور' }), [subjectRow()])
    );
    expect(titleInput.value).toBe('شبکه‌های پیشرفته');
    expect(codeInput.value).toBe('ADV');

    // Switching to another lesson reseeds the form.
    rerender(
      renderModal(
        lessonRow({ id: 'lesson-b', title: 'مدارهای منطقی', code: 'LOGIC' }),
        [subjectRow({ id: 'subject-b', lesson_id: 'lesson-b', title: 'گیت‌ها' })]
      )
    );
    expect(
      (screen.getByDisplayValue('مدارهای منطقی') as HTMLInputElement).value
    ).toBe('مدارهای منطقی');
    expect(
      (screen.getByDisplayValue('LOGIC') as HTMLInputElement).value
    ).toBe('LOGIC');
    expect(
      (screen.getByDisplayValue('گیت‌ها') as HTMLInputElement).value
    ).toBe('گیت‌ها');
  });
});
