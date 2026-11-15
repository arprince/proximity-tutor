// A skipped goal isn't offered again until the browser tab closes. The server only hears about goals that are set.

const key = (homeworkId: string): string => `proximity-tutor:goal-skipped:${homeworkId}`;

export const skipGoal = (homeworkId: string): void => {
  sessionStorage.setItem(key(homeworkId), "true");
};

export const goalWasSkipped = (homeworkId: string): boolean => sessionStorage.getItem(key(homeworkId)) !== null;
