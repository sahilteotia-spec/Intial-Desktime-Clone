import { useTimerContext } from '../context/TimerContext';
import type { ProjectTask as LocalProjectTask } from '../context/TimerContext';

export type ProjectTask = LocalProjectTask;

export const useTimer = () => {
  return useTimerContext();
};
