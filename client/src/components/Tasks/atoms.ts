import { atom } from 'jotai';
import type { TasksTab } from './types';

export const activeTasksTabAtom = atom<TasksTab>('today');
export const editingTaskIdAtom = atom<string | null>(null);
export const deleteTaskIdAtom = atom<string | null>(null);
